# 🔱 The Beginner's Guide to Container Runtimes: From Zero to Kernel

Welcome to **Trishanku**! If you are a student, beginner, or developer who has only ever used `docker run` and wants to understand how containers *actually* work under the hood without drowning in confusing academic jargon, this guide is written specifically for you.

---

## 📖 The Big Picture: What is a Container? (The Truman Show Analogy)

If you've seen the movie *The Truman Show*, Truman lives in an enormous dome. He thinks he is in a normal town, but everything he sees is an artificial stage set up by the director.

A **Linux Container** is the Truman Show for a computer process:
1. **Namespaces (The Scenery)**: The Linux kernel gives the process artificial "blinders". The process looks around and thinks: *"I am the only process on this entire computer! My PID is 1, and my hostname is `trishanku-sandbox`!"*
2. **`pivot_root` (The Walls)**: The kernel locks the process inside a private folder (Alpine Linux). The process looks at `/` and cannot see the host's actual hard drive or other users' files.
3. **Control Groups (The Budget / Handcuffs)**: The kernel sets an unbreachable resource budget: *"You can only use 32MB of RAM and 1 CPU core. If you try to consume 33MB, the kernel immediately terminates you."*

> 💡 **Core Rule to Remember:** A container is **NOT** a mini virtual machine. It does not run its own kernel. A container is simply an ordinary Linux program wearing **kernel blinders (Namespaces)** and **kernel handcuffs (Cgroups)**!

---

## 🏛️ System Architecture: The 3 Layers

Trishanku is organized as a **monorepo** with three distinct layers:

```mermaid
flowchart TB
    subgraph Layer3 ["Layer 3: Observability Dashboard (apps/web)"]
        UI["Next.js 16 Web UI (Port 3000)<br/>Terminal Viewport • 1-Click Tests • Live Gauges"]
    end

    subgraph Layer2 ["Layer 2: Orchestration Daemon (apps/daemon)"]
        Daemon["Bun TypeScript Daemon (Port 8080)<br/>Bun.serve WebSocket Server • Bun.spawn() Supervisor"]
    end

    subgraph Layer1 ["Layer 1: Low-Level C++ Runtime (packages/runtime)"]
        Runtime["Trishanku Binary (C++20)<br/>1MB Stack Allocation • pipe2 Sync"]
        
        subgraph Kernel ["Linux Kernel Primitives"]
            NS["1. Namespaces<br/>CLONE_NEWPID • UTS • MOUNT"]
            FS["2. Filesystem Jail<br/>pivot_root • Alpine Mini-Rootfs"]
            CG["3. Cgroups v2<br/>memory.max • pids.max • OOM Killer"]
        end
    end

    UI <-->|"WebSockets (ws://localhost:8080/ws)"| Daemon
    Daemon -->|"Bun.spawn(['sudo', './bin/trishanku', ...])"| Runtime
    Runtime --> NS
    Runtime --> FS
    Runtime --> CG
```

---

## 🛠️ Design Decisions & The "Why" Behind Each Choice

### 1. Why C++20 for the Runtime Engine?
* **Direct Syscalls**: Linux kernel primitives (`clone`, `sethostname`, `mount`, `pivot_root`, `umount2`) are low-level C system calls.
* **Predictable Memory**: Unlike Python, Java, or Go, C++ has **no Garbage Collector (GC)**. When allocating a child stack for `clone()`, we need exact byte control and 16-byte memory alignment without a runtime runtime interfering.
* **Modern Expressiveness**: C++20 gives us `<filesystem>`, `std::string_view`, strong type safety, and RAII cleanup while keeping zero runtime overhead.

### 2. Why `pivot_root` Instead of `chroot`?
* **The `chroot` Flaw**: The legacy `chroot` command only changes the lookup path for filenames. The host filesystem remains mounted in the background! A process running as root can easily "break out" of `chroot` using a retained file descriptor and `fchdir()`.
* **The `pivot_root` Solution**: `pivot_root` physically moves the root mount to a temporary folder (`/.old_root`), makes our new Alpine folder `/`, and then calls `umount2(..., MNT_DETACH)` to **completely sever** the host filesystem. The host files no longer exist anywhere in the container's mount table.

### 3. Why Alpine Linux & BusyBox for the Root Filesystem?
* A standard Ubuntu or Arch Linux rootfs is between 80MB and 500MB.
* Alpine Linux uses **musl libc** (a tiny C library) and **BusyBox** (which packs ~350 Linux utilities like `sh`, `ls`, `cat`, `ps` into a single 800KB executable).
* Total download size: **only 3.4 MB**! It extracts in 2 seconds and starts in milliseconds.

### 4. Why Cgroups v2 Instead of Cgroups v1?
* **Cgroups v1 (Legacy)** had separate, disjointed directory trees for each resource (`/sys/fs/cgroup/cpu`, `/sys/fs/cgroup/memory`). This led to deadlocks and sync issues between controllers.
* **Cgroups v2 (Modern Standard)** uses a single unified hierarchy (`/sys/fs/cgroup/`). A process belongs to exactly one node, making it deterministic and leak-proof.

### 5. Why the `pipe2()` Synchronization Trick?
* When `clone()` is called, the child process starts running immediately.
* If the child runs faster than the parent, it could execute an untrusted fork-bomb **before** the parent has had time to apply memory and CPU limits in `/sys/fs/cgroup`!
* By creating a pipe, the child blocks on `read()` (pausing in kernel space). Only after the parent writes the child's PID into `cgroup.procs` and sets `memory.max` does the parent write `1` to the pipe, releasing the child to run safely.

### 6. Why the Bun Runtime for the Daemon?
* **Sub-Millisecond Process Spawning**: `Bun.spawn()` is built in native Zig/C, significantly outperforming Node.js `child_process`.
* **Native WebSockets**: `Bun.serve` provides native C-level WebSocket performance without needing heavy third-party packages.
* **Web Standard Streams**: Hooks directly into process `stdout` and `stderr` as `ReadableStream`s to pipe text to the browser in real time.

### 7. Why Next.js 16 with Turbopack for Observability?
* Fast App Router client rendering with real-time DOM updates.
* Instant auto-scrolling terminal logs over WebSockets without third-party heavy dependencies.
* Turbopack enables instant hot-reloads during development.

---

## ⚡ What Happens When You Click "Spawn Container" (End-to-End Walkthrough)

Here is the exact journey of a single request through the entire system:

1. **Browser**: You click **"Spawn Container"** on `http://localhost:3000`.
2. **WebSocket / HTTP**: The browser sends `{ rawCommand: "ls -la /", memory: "64M" }` to `http://localhost:8080`.
3. **Bun Daemon**: Receives the request and invokes:
   ```bash
   sudo ./packages/runtime/bin/trishanku --memory 64M /bin/sh -c "ls -la /"
   ```
4. **C++ Parent Process (`main`)**:
   - Creates a synchronization pipe (`pipe2`).
   - Allocates a 1MB downward-growing stack aligned to 16 bytes.
   - Calls `clone(container_entrypoint, stack_top, CLONE_NEWPID | CLONE_NEWUTS | CLONE_NEWNS | SIGCHLD)`.
   - Creates `/sys/fs/cgroup/trishanku/box-<id>/`.
   - Writes child host PID to `cgroup.procs` and `67108864` (64MB) to `memory.max`.
   - Writes `1` to the pipe to unblock the child.
5. **C++ Child Process (`container_entrypoint`)**:
   - Unblocks from the pipe.
   - Sets container hostname to `trishanku-sandbox` (`CLONE_NEWUTS`).
   - Marks mounts private (`MS_REC | MS_PRIVATE`).
   - Bind-mounts Alpine rootfs to itself, creates `/.old_root`, and calls `pivot_root()`.
   - Mounts fresh isolated `/proc` filesystem.
   - Detaches and unmounts host root via `umount2(MNT_DETACH)`.
   - Sets sanitized `PATH=/bin:/usr/bin:/sbin:/usr/sbin`.
   - Calls `execvp()` to run `/bin/sh -c "ls -la /"`.
6. **Linux Kernel Enforcement**:
   - If the process stays within 64MB: runs and exits normally (Exit 0).
   - If the process allocates 65MB: the kernel memory controller triggers `SIGKILL` (Exit 137 / OOM Killer).
7. **Parent Harvesting**: `waitpid()` harvests exit code, parent reads `cgroup.events`, and removes the cgroup directory (`rmdir`).
8. **Daemon & Web Stream**: Bun captures stdout/stderr chunks and broadcasts them over WebSocket `container:output` to your browser, updating the live terminal!

---

## 🎯 Viva & Interview Q&A (Quick Reference)

### Q: Does a container have its own operating system kernel?
**A:** No. A container shares the host Linux kernel directly. It uses kernel namespaces to isolate visibility and cgroups to isolate resource consumption.

### Q: Why does `echo $$` print `1` inside Trishanku?
**A:** Because of `CLONE_NEWPID`. The kernel creates a new PID hierarchy where the container entrypoint process is assigned PID 1 (init), while simultaneously holding an unprivileged PID on the host.

### Q: What is exit code 137?
**A:** In UNIX, an exit code for a signal-killed process is $128 + \text{Signal Number}$. When a container breaches its memory limit, the Linux kernel sends `SIGKILL` (signal 9). $128 + 9 = 137$.

### Q: Why did we need `pivot_root` instead of `chroot`?
**A:** `chroot` only changes path resolution; a root process can easily escape with `fchdir()`. `pivot_root` swaps the actual VFS mount table and allows completely detaching the host filesystem via `umount2`.
