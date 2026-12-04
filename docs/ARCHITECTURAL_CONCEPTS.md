# 🔱 Trishanku — Architectural Concepts & Kernel Primitives Deep Dive

This document explains the Linux kernel data structures, CPU stack mechanics, Virtual Filesystem pointers, and cgroups v2 internals behind **Trishanku**.

> Want plain-English analogies first? Start with [BEGINNER_GUIDE.md](BEGINNER_GUIDE.md). Want every 3–4 lines of C++ explained? Open [CPP_CODE_WALKTHROUGH.md](CPP_CODE_WALKTHROUGH.md).

---

## Table of Contents
1. [The Core Philosophy: What is a Container?](#1-the-core-philosophy-what-is-a-container)
2. [Process Creation: `fork()` vs `clone()`](#2-process-creation-fork-vs-clone)
3. [Memory Layout & Stack Mechanics on x86_64](#3-memory-layout--stack-mechanics-on-x86_64)
4. [Linux Namespaces: Masking Global Kernel State](#4-linux-namespaces-masking-global-kernel-state)
5. [Filesystem Isolation: `chroot` vs `pivot_root`](#5-filesystem-isolation-chroot-vs-pivot_root)
6. [Control Groups v2 (cgroups v2): Resource Enforcement](#6-control-groups-v2-cgroups-v2-resource-enforcement)
7. [Phase 1: Process Identity Isolation](#7-phase-1-process-identity-isolation)
8. [Phase 2: Filesystem Jailing & Alpine Rootfs](#8-phase-2-filesystem-jailing--alpine-rootfs)
9. [Phase 3: Cgroups v2 Resource Throttling](#9-phase-3-cgroups-v2-resource-throttling)
10. [Phase 4: Bun Daemon Orchestration](#10-phase-4-bun-daemon-orchestration)
11. [Phase 5: Next.js 16 Story & Live Workbench](#11-phase-5-nextjs-16-story--live-workbench)
12. [Viva & Technical Interview Cheat Sheet](#12-viva--technical-interview-cheat-sheet)

---

## 1. The Core Philosophy: What is a Container?

> **Fundamental Principle:** There is no single "container" object in the Linux kernel source code.

In a Virtual Machine (e.g., QEMU/KVM, VMware), a hypervisor emulates physical hardware (CPU registers, virtual NICs, virtual disks, BIOS), running a completely independent kernel inside the guest.

In a Container, the application runs **directly on the host Linux kernel**. A container is simply an ordinary Linux process running with:
1. **Namespaces** (Blinders): Restricts what the process can **see** (PIDs, network devices, hostnames, mount points).
2. **Cgroups v2** (Handcuffs): Restricts what the process can **consume** (RAM, CPU cycles, process counts).
3. **`pivot_root`** (Jail): Restricts which **files** the process can access.

```mermaid
flowchart TD
    subgraph VM ["Virtual Machine (Heavyweight)"]
        App1["App"]
        Bins1["Bins / Libs"]
        GuestOS["Guest Kernel"]
        Hypervisor["Hypervisor (KVM/Type 2)"]
        HostOS1["Host OS Kernel"]
        Hardware1["Hardware"]

        App1 --> Bins1 --> GuestOS --> Hypervisor --> HostOS1 --> Hardware1
    end

    subgraph Container ["Trishanku Container (Bare-Metal)"]
        App2["Isolated App (PID 1)"]
        Rootfs["Alpine Rootfs"]
        KernelPrims["Kernel Primitives<br/>(Namespaces + Cgroups v2)"]
        HostKernel["Host Linux Kernel"]
        Hardware2["Hardware"]

        App2 --> Rootfs --> KernelPrims --> HostKernel --> Hardware2
    end
```

---

## 2. Process Creation: `fork()` vs `clone()`

In UNIX, standard process creation uses `fork()`:
* `fork()` clones the calling process, duplicating file descriptors and virtual memory (via Copy-On-Write).
* Crucially, `fork()` **shares all namespace contexts** with the parent.

Trishanku uses the low-level Linux system call:
```cpp
int clone(int (*fn)(void *), void *stack, int flags, void *arg, ...);
```

### Key Differences

| Feature | `fork()` | `clone()` |
|---|---|---|
| **Namespace Isolation** | None (inherits parent's) | Granular control via `CLONE_NEW*` flags |
| **Stack Allocation** | Copies parent's stack | Caller must allocate a dedicated stack |
| **Execution Entrypoint**| Continues from the callsite | Runs a specified function (`fn`) |
| **Use Cases** | Standard process spawning | Containers, Threads (`pthread_create`) |

---

## 3. Memory Layout & Stack Mechanics on x86_64

In `packages/runtime/src/main.cpp`, we allocate memory for the child stack:
```cpp
constexpr size_t STACK_SIZE = 1024 * 1024; // 1 MB
std::vector<char> stack(STACK_SIZE);
void* stack_top = stack.data() + STACK_SIZE;

// 16-byte alignment
uintptr_t stack_aligned = reinterpret_cast<uintptr_t>(stack_top) & ~static_cast<uintptr_t>(0xF);
```

### Why does the stack pointer start at the TOP?
On x86_64 architecture, the stack grows **downwards** (from high memory addresses toward low memory addresses).

```text
High Address: stack.data() + STACK_SIZE  <=== STACK POINTER (%rsp) STARTS HERE!
              │
              │  When child pushes stack frames (local variables, function calls),
              │  the stack grows DOWNWARDS toward 0x0.
              ▼
Low Address:  stack.data()
```

If we mistakenly passed `stack.data()` (the base), the first instruction pushing to the stack would write to memory **below** our allocation, causing an instant **Segmentation Fault (`SIGSEGV`)**.

### Why 16-Byte Alignment?
The System V AMD64 ABI requires the stack pointer (`%rsp`) to be a multiple of 16 bytes before any `call` instruction. This is required because modern CPU SIMD vector instructions (SSE/AVX) require 128-bit aligned memory boundaries. Misaligned stack access causes hardware-level faults.

---

## 4. Linux Namespaces: Masking Global Kernel State

Namespaces wrap global system resources into isolated abstractions:

```mermaid
flowchart LR
    HostKernel["Host Linux Kernel"]
    
    subgraph Namespaces ["Active Namespaces in Trishanku"]
        PID["CLONE_NEWPID<br/>Container sees itself as PID 1"]
        UTS["CLONE_NEWUTS<br/>Isolated Hostname: trishanku-sandbox"]
        MNT["CLONE_NEWNS<br/>Private Mount Table (MS_PRIVATE)"]
    end

    HostKernel --> PID
    HostKernel --> UTS
    HostKernel --> MNT
```

### A. PID Namespace (`CLONE_NEWPID`)
* **What it does:** Creates a new process tree where the child is assigned **PID 1**.
* **Why PID 1 matters:** In UNIX, PID 1 is the `init` process. It has special responsibilities:
  1. Reaping orphan child processes (preventing zombies).
  2. Signal handling: Default signal actions are ignored unless explicit handlers exist.
* **Two PIDs for One Process:**
  * Inside container: `echo $$` $\rightarrow$ `1`
  * Outside on host: `ps -ef` $\rightarrow$ `158793`

### B. UTS Namespace (`CLONE_NEWUTS`)
* **What it stands for:** UNIX Timesharing System.
* **What it isolates:** Hostname (`nodename`) and NIS domain name.
* **Syscall used:** `sethostname("trishanku-sandbox", len)`. Changing this inside the container has zero effect on the host OS.

### C. Mount Namespace (`CLONE_NEWNS`)
* **Why `NEWNS` instead of `NEWMNT`?** It was the very first namespace added to the Linux kernel (Linux 2.4.19 in 2002), so it was simply called "New Namespace".
* **Mount Propagation (`MS_REC | MS_PRIVATE`):**
  Modern distributions (like Arch Linux with systemd) default to `shared` mounts. If mount propagation is shared, mounting a disk inside the container would also mount it on the host!
  By executing:
  ```cpp
  mount(nullptr, "/", nullptr, MS_REC | MS_PRIVATE, nullptr);
  ```
  we convert all existing and future mounts to private, ensuring complete filesystem decoupling.

### D. Signal Reaping (`SIGCHLD`)
When `clone()` is invoked with `SIGCHLD`, the kernel guarantees that when the child process terminates, a `SIGCHLD` signal is delivered to the parent process. This unblocks `waitpid()`, enabling the parent to collect the exit status and remove the process descriptor from the kernel process table, preventing **zombie processes**.

---

## 5. Filesystem Isolation: `chroot` vs `pivot_root`

### Why NOT `chroot`?
The legacy `chroot` ("change root") command is fundamentally vulnerable:
1. `chroot` only changes the root directory pointer for path resolution; it does **not** unmount or detach the host filesystem.
2. A privileged process can escape `chroot` using `fchdir()` with a file descriptor pointing outside the jail, or by creating a nested directory and calling `chroot` again.

### Why `pivot_root` is the Industry Standard (OCI / `runc`)
`pivot_root(new_root, put_old)` moves the root mount of the current process to `put_old` and makes `new_root` the new root mount.

The secure 5-step sequence:
```mermaid
sequenceDiagram
    autonumber
    participant Runtime as Trishanku Child
    participant VFS as Virtual Filesystem (VFS)
    
    Runtime->>VFS: 1. mount(rootfs, rootfs, "bind", MS_BIND | MS_REC, NULL)
    Note over VFS: rootfs becomes its own mount point (pivot_root requirement)
    Runtime->>VFS: 2. mkdir(rootfs/.old_root)
    Runtime->>VFS: 3. pivot_root(rootfs, rootfs/.old_root)
    Note over VFS: Host root swapped to /.old_root, Alpine rootfs is now /
    Runtime->>VFS: 4. mount("proc", "/proc", "proc", 0, NULL)
    Note over VFS: Fresh /proc reflecting isolated PID namespace
    Runtime->>VFS: 5. umount2("/.old_root", MNT_DETACH) & rmdir("/.old_root")
    Note over VFS: Host root completely unreachable!
```

---

## 6. Control Groups v2 (cgroups v2): Resource Enforcement

While namespaces isolate **what a process sees**, cgroups control **what a process can use**.

### cgroups v1 vs v2
* **cgroups v1:** Fragmented multi-hierarchy model (separate trees for `cpu/`, `memory/`, `blkio/`). Lead to deadlock bugs and resource controller mismatches.
* **cgroups v2 (Unified Hierarchy):** A single unified directory tree at `/sys/fs/cgroup`. Every process belongs to exactly one cgroup node.

### How Trishanku Interacts with Cgroups v2
Cgroups v2 is managed purely through standard file I/O:
1. **Create Group:** Create a directory:
   `mkdir("/sys/fs/cgroup/trishanku/<container_id>/", 0755);`
2. **Assign Process:** Write the process ID into `cgroup.procs`:
   `echo <PID> > /sys/fs/cgroup/trishanku/<container_id>/cgroup.procs`
3. **Cap Memory:** Write max bytes to `memory.max`:
   `echo 268435456 > .../memory.max` (Enforces 256 MB limit)
4. **Throttle CPU:** Write quota to `cpu.max`:
   `echo "50000 100000" > .../cpu.max` (Enforces 50% of 1 CPU core)

When a container exceeds `memory.max`, the Linux kernel's **Out-Of-Memory (OOM) Killer** terminates the process cleanly inside the container without affecting host system stability.

---

## 7. Phase 1: Process Identity Isolation

In **Phase 1**, we established identity isolation before adding storage locks:
- [x] **Process namespace creation** via `clone()` with `CLONE_NEWPID | CLONE_NEWUTS | CLONE_NEWNS`.
- [x] **Downward stack allocation (1MB)** with 16-byte boundary alignment.
- [x] **Hostname isolation** via `sethostname("trishanku-sandbox")`.
- [x] **Mount propagation** converted to `MS_REC | MS_PRIVATE`.
- [x] **Parent process tracking child exit code** using `waitpid()`.
- [x] **Successful interactive proof**: `echo $$` returned `1`, and `uname -n` isolated `trishanku-sandbox` from host `amnesia`.

### The "Why" and "How" Behind Phase 1:
1. **Isolation of Identity Before Storage**: Before we lock a process inside a filesystem jail, we must decouple its identity from the host kernel tables (Process ID, Hostname, and private Mount Tree).
2. **Dual PID Mapping**:
   The spawned shell is simultaneously:
   - **Host PID (e.g., `247472`)**: The host kernel tracks this process like any other host process.
   - **Container PID (`1`)**: Inside the sandbox, the process is the root init process.
   This proves that Linux containers are not virtual machines; they are ordinary host processes aliased inside private namespace tables.
3. **Why Host Commands Were Still Visible**:
   Because Phase 1 only isolated process tables and hostname. It did **not** change the root filesystem pointer (`/`). When `/bin/sh` executed, it was reading the host's `/usr/bin` and `/bin` directories!
   This deliberate milestone set the stage for Phase 2: jailing the filesystem.

---

## 8. Phase 2: Filesystem Jailing & Alpine Rootfs

In **Phase 2**, we achieved complete filesystem isolation:
- [x] **Alpine Linux mini-rootfs integration**: Official Alpine 3.20.0 x86_64 rootfs unpacked in `packages/runtime/rootfs/` via `scripts/fetch-rootfs.sh` (`make rootfs`).
- [x] **Self-bind-mounting**: `mount(rootfs, rootfs, "bind", MS_BIND | MS_REC, nullptr)` to satisfy `pivot_root(2)` requirements.
- [x] **Atomic mount swap**: `pivot_root(rootfs, old_root)` moved the container to `/` and host root to `/.old_root`.
- [x] **Clean `/proc` mount**: `mount("proc", "/proc", "proc", 0, nullptr)` mounted the container's isolated procfs.
- [x] **Host root detachment**: `umount2("/.old_root", MNT_DETACH)` and `rmdir("/.old_root")` eliminated all host access.
- [x] **Live Verification**:
  - `cat /etc/os-release` returned `Alpine Linux v3.20` inside the container while host remains Arch Linux.
  - `ps` returned exactly 1 process (PID 1).
  - `ls /` showed only the isolated 19 Alpine directories.

### What is Alpine Linux and Why Use It?
Alpine Linux is an ultra-minimal distribution designed for containers:
1. **`musl libc`**: Replaces the bulky GNU `glibc` with a lean, ~600KB C standard library.
2. **`BusyBox`**: Instead of having separate binary files for `ls`, `cat`, `grep`, `sh`, etc., Alpine bundles all ~350 POSIX utilities into a single ~800KB binary called `busybox`. Commands like `/bin/sh` or `/bin/ls` are simply symlinks to `busybox`.
3. **Tiny Footprint**: The entire mini-rootfs is ~3.4MB compressed and ~8MB extracted (compared to 80MB+ for Ubuntu or 500MB+ for Arch).

### How Filesystem Jailing Works (VFS Pointers vs File Copying)
> **Crucial Concept:** The runtime **NEVER copies files**. Copying 8MB on every container spin-up would be slow and wasteful.
> Instead, the Linux Virtual Filesystem (VFS) swaps **pointers** in kernel memory:

```mermaid
flowchart TD
    subgraph Step1 ["Step 1: Before pivot_root"]
        P1["Container Process"] -->|fs->root pointer| HostRoot["Host Root (/)<br/>Arch Linux"]
        HostRoot -.-> SubDir["packages/runtime/rootfs<br/>(Regular Directory)"]
    end

    subgraph Step2 ["Step 2: Self Bind-Mount & pivot_root"]
        P2["Container Process"] -->|pivot_root() swaps mounts| AlpineRoot["New Root (/)<br/>Alpine rootfs Mount Point"]
        AlpineRoot --> OldHost["/.old_root<br/>(Temporary Host Anchor)"]
    end

    subgraph Step3 ["Step 3: umount2(/.old_root, MNT_DETACH)"]
        P3["Container Process"] -->|fs->root pointer| FinalRoot["Isolated Root (/)<br/>Alpine rootfs"]
        DetachedHost["Host Root Detached & Gone!"]
    end

    Step1 --> Step2 --> Step3
```

---

## 9. Phase 3: Cgroups v2 Resource Throttling

In **Phase 3**, we implemented kernel-level resource enforcement using the unified cgroups v2 tree:
- [x] **Subtree Controllers**: Enabled `+memory +cpu +pids` in `/sys/fs/cgroup/trishanku/cgroup.subtree_control`.
- [x] **Dynamic Leaf Cgroup Creation**: Created unique `/sys/fs/cgroup/trishanku/<container_id>/` per container.
- [x] **Parent-Child Pipe Synchronization**: Used `pipe2(sync_pipe, O_CLOEXEC)` to suspend the child until the parent has written its host PID into `cgroup.procs` and applied limits.
- [x] **Hard Memory Ceilings (`memory.max` & `memory.swap.max = 0`)**: Clamped physical RAM and prevented anonymous memory spilling into swap.
- [x] **Process Fork-Bomb Protection (`pids.max`)**: Limited max simultaneous threads/processes.
- [x] **Kernel OOM Killer Verification**:
  - Allocated memory chunks using static test tool `exhaust_memory`.
  - Proved that allocating 32MB inside a 16MB container instantly triggers the Linux kernel Out-Of-Memory (OOM) killer.
  - Runtime detected `oom_kill` in `memory.events`, reported the breach, and cleanly harvested exit code `137` (128 + 9 / SIGKILL).
- [x] **Automatic Cgroup Teardown**: Guaranteed clean `rmdir()` of the cgroup leaf node on container exit.

```mermaid
sequenceDiagram
    autonumber
    participant Parent as Trishanku Parent
    participant Pipe as Sync Pipe
    participant CG as Cgroups v2 (/sys/fs/cgroup)
    participant Child as Cloned Child (PID 1)

    Parent->>Pipe: 1. pipe2(sync_pipe)
    Parent->>Child: 2. clone(container_entrypoint, ...)
    Note over Child: 3. Child blocks on read(sync_pipe)
    Parent->>CG: 4. mkdir(/sys/fs/cgroup/trishanku/box-id)
    Parent->>CG: 5. echo PID > cgroup.procs
    Parent->>CG: 6. echo 16M > memory.max && echo 0 > memory.swap.max
    Parent->>Pipe: 7. write(1) [Unblock Child]
    Note over Child: 8. Child unblocks, runs pivot_root & execvp()
    alt Memory Exceeded
        Note over Child: Allocates beyond 16MB
        CG->>Child: Kernel fires SIGKILL (OOM Killer)
    end
    Parent->>CG: 9. Read memory.events (detect oom_kill)
    Parent->>CG: 10. rmdir(cgroup_path) [Clean Teardown]
```

---

## 10. Phase 4: Bun Daemon Orchestration

In **Phase 4**, we bridged low-level C++ systems programming with asynchronous TypeScript orchestration:
- [x] **`Bun.serve` Dual Protocol Engine**: High-performance HTTP server + C-level WebSockets running concurrently on port `8080`.
- [x] **Sub-Millisecond Process Spawning via `Bun.spawn()`**: Spawns `sudo ./packages/runtime/bin/trishanku` with resource flags and command arrays.
- [x] **Web Standard Stream Multiplexing**: Hooks into `proc.stdout` and `proc.stderr` as standard `ReadableStream`s, broadcasting log chunks to WebSocket subscribers in real-time.
- [x] **Lifecycle & Exit Telemetry**: Captures exit codes (e.g., normal exit 0, OOM-kill 137) and broadcasts structured JSON events (`container:started`, `container:output`, `container:finished`).

---

## 11. Phase 5: Next.js 16 Story & Live Workbench

In **Phase 5**, we constructed the interactive explainer and telemetry dashboard in `apps/web`:
- [x] **Interactive 5-Step Story (`BootStory.tsx`)**: Plain-English analogies alongside Host OS vs Container state diffs and C++20 snippets.
- [x] **Dual Live + Browser Simulator Workbench (`RuntimeWorkbench.tsx`)**: Connects live via `ws://localhost:8080/ws` when the Bun daemon is running, or replays every syscall step-by-step locally in static browser mode.
- [x] **Animated Architecture & Reality Checks (`ArchitectureDiagrams.tsx`, `RuntimeReality.tsx`)**: Visualizes `pivot_root` + Bun WebSocket dataflow and answers real behavior questions like `df -h` (`statvfs`).
- [x] **Motion & React Bits UI**: Smooth card spotlights, animated status glyphs (`StatusMark`), and live memory counter transitions (`CountUp`).

---

## 12. Viva & Technical Interview Cheat Sheet

### Q1: What happens if you run `ps aux` in a new PID namespace without remounting `/proc`?
> **Answer:** You will still see all host processes! This is because `ps` does not query the kernel via system calls directly; it reads files in the pseudo-filesystem mounted at `/proc`. If `/proc` is still mounted from the host, `ps` reads the host's `/proc`. To fix this, you must mount a fresh `proc` filesystem (`mount("proc", "/proc", "proc", 0, NULL)`) inside the new PID and Mount namespace.

### Q2: Why is the stack pointer set to `stack + size` in `clone()`?
> **Answer:** On x86_64, the call stack grows downward from high to low memory addresses. Passing the base address would cause immediate stack overflow and memory corruption on the first push or function call.

### Q3: Why is `pivot_root` safer than `chroot`?
> **Answer:** `chroot` only modifies the root directory pointer in path lookups, leaving the underlying mount table intact. A process with root capabilities can escape `chroot` by opening a directory outside the jail prior to chrooting or by using `fchdir()`. In contrast, `pivot_root` changes the actual mount root and allows completely detaching (`umount2`) the old host filesystem.

### Q4: How does cgroups v2 differ from cgroups v1?
> **Answer:** cgroups v1 used multiple disjoint hierarchies (one for each resource controller like memory, cpu, pids), leading to conflicting process paths and controller synchronization bugs. cgroups v2 uses a single unified hierarchy where every process belongs to exactly one node, and resource controllers are enabled via `cgroup.subtree_control`.
