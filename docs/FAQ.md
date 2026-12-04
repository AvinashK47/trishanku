# 🔱 Trishanku — Frequently Asked Questions (FAQ) & Conceptual Deep Dive

This document captures real questions, architectural doubts, and the exact "under-the-hood" reality of building a Linux container runtime from scratch.

---

## 📌 Table of Questions
1. [How are commands like `echo` or `sh` even available in Phase 1? Shouldn't a container be completely blank?](#1-how-are-commands-like-echo-or-sh-even-available-in-phase-1-shouldnt-a-container-be-completely-blank)
2. [Is the container's PID 1 also an ordinary process on the host? How does the kernel have two PIDs for one process?](#2-is-the-containers-pid-1-also-an-ordinary-process-on-the-host-how-does-the-kernel-have-two-pids-for-one-process)
3. [Why didn't we build the filesystem jail in Phase 1? Why break it into phases?](#3-why-didnt-we-build-the-filesystem-jail-in-phase-1-why-break-it-into-phases)
4. [What does `execvp()` actually do? Does it spawn a child process?](#4-what-does-execvp-actually-do-does-it-spawn-a-child-process)
5. [What is `CLONE_NEWNS` really doing if we can still see host files in Phase 1?](#5-what-is-clone_newns-really-doing-if-we-can-still-see-host-files-in-phase-1)
6. [Why did `stat()` on `rootfs/bin/sh` fail before `pivot_root`? The Symlink Trap](#6-why-did-stat-on-rootfsbinsh-fail-before-pivot_root-the-symlink-trap)
7. [What is Alpine Linux, and why does the container world use it?](#7-what-is-alpine-linux-and-why-does-the-container-world-use-it)
8. [What are the `bin/` and `rootfs/` folders, and how did they get generated?](#8-what-are-the-bin-and-rootfs-folders-and-how-did-they-get-generated)
9. [Does `pivot_root` copy the `rootfs` into the container?](#9-does-pivot_root-copy-the-rootfs-into-the-container)
10. [Why is a synchronization pipe (`pipe2`) needed before `clone()`?](#10-why-is-a-synchronization-pipe-pipe2-needed-before-clone)
11. [What is the Linux OOM Killer, and why does it return Exit Code 137?](#11-what-is-the-linux-oom-killer-and-why-does-it-return-exit-code-137)
12. [Why must we set `memory.swap.max = 0`?](#12-why-must-we-set-memoryswapmax--0)
13. [How does `Bun.spawn` stream terminal output to the Next.js UI over WebSockets?](#13-how-does-bunspawn-stream-terminal-output-to-the-nextjs-ui-over-websockets)
14. [Why did bare commands like `ls` or `uname` fail with exit 127 before setting `PATH`?](#14-why-did-bare-commands-like-ls-or-uname-fail-with-exit-127-before-setting-path)
15. [Why does `df -h` show the full physical disk (e.g. 467GB on `/dev/nvme0n1p2`) inside the container?](#15-why-does-df--h-show-the-full-physical-disk-eg-467gb-on-devnvme0n1p2-inside-the-container)

---

### 1. How are commands like `echo` or `sh` even available in Phase 1? Shouldn't a container be completely blank?

#### 🎯 Short Answer:
**Yes!** In Phase 1, the host's `/bin` and entire root filesystem (`/`) were still **100% exposed**. You were executing your host Arch Linux's `/bin/sh`.

#### 🔬 The Deep Explanation:
When people think of a "container", they think of Docker images that have their own isolated root filesystem (like Alpine or Ubuntu).

However, in the Linux kernel:
* **PID Namespace (`CLONE_NEWPID`)** only virtualizes **Process IDs**.
* **UTS Namespace (`CLONE_NEWUTS`)** only virtualizes the **Hostname**.
* **Neither of these touches the filesystem!**

In Phase 1, we executed `execvp("/bin/sh", ...)` inside the child process. When the kernel looked for `/bin/sh`, where did it look?
It looked at the current root directory (`/`). Because we haven't jailed the filesystem with `pivot_root` yet, `/` was still your **host Arch Linux root filesystem**!

```text
┌───────────────────────────────────────────────────────────────┐
│ HOST SYSTEM (Arch Linux)                                      │
│                                                               │
│   Host Root Filesystem: /usr/bin, /bin, /etc, /home/avinash   │
│                      ▲                                        │
│                      │  (Still sharing the host filesystem!)  │
│                      │                                        │
│   ┌──────────────────┴────────────────────────────────────┐   │
│   │ TRISHANKU SANDBOX (Phase 1)                           │   │
│   │                                                       │   │
│   │ • PID View: Isolated (sees itself as PID 1)           │   │
│   │ • Hostname: Isolated (trishanku-sandbox)              │   │
│   │ • Filesystem View: UNTOUCHED HOST FILESYSTEM!         │   │
│   │   (Uses host's /bin/sh, host's /bin/ls)               │   │
│   └───────────────────────────────────────────────────────┘   │
└───────────────────────────────────────────────────────────────┘
```

> 💡 **The Lightbulb Realization:** In Phase 1, our container is wearing sunglasses (it has a private view of its PID and hostname), but it is still standing directly inside your host's living room!
>
> That is precisely why **Phase 2 (`pivot_root` + Alpine Linux rootfs)** is mandatory: to cut off host filesystem access completely and replace `/` with a clean, blank Alpine Linux environment.

---

### 2. Is the container's PID 1 also an ordinary process on the host? How does the kernel have two PIDs for one process?

#### 🎯 Short Answer:
**Yes! Absolutely.** That process is simultaneously **PID 1** inside the container and an ordinary process (e.g. **PID 247472**) on your host machine.

#### 🔬 The Deep Explanation:
In your test output, you saw this exact phenomenon:
* Parent logged: `Child spawned with Host PID: 247472`
* Child logged: `Inside Container PID : 1`
* Shell logged: `echo $$` $\rightarrow$ `1`

#### How does the Linux kernel maintain two PIDs for one process?
Every process in the Linux kernel is represented by a C struct called `struct task_struct` (defined in `<linux/sched.h>`).

Inside `task_struct`, the kernel does **not** store a single `int pid`. Instead, it stores a pointer to a `struct pid`, which contains an array of numbers called **`numbers[MAX_PID_NS_LEVEL]`**:

```text
Host PID Namespace (Level 0)
    PID = 247472   <───────────────────┐
                                       │ Same single task_struct
                                       │ in kernel RAM!
Trishanku PID Namespace (Level 1)      │
    PID = 1        <───────────────────┘
```

* When code running on the **host** (like `ps -ef` or `top`) asks the kernel about this process, the kernel inspects Level 0 and returns **`247472`**.
* When code running **inside Trishanku** (like `echo $$` or `getpid()`) asks the kernel, the kernel checks that process's namespace (`task->nsproxy->pid_ns`), sees it is at Level 1, and returns **`1`**!

> 🧠 **Interview Takeaway:** A container process is not an emulation. It is an ordinary Linux process on the host with an entry in a nested PID namespace table.

---

### 3. Why didn't we build the filesystem jail in Phase 1? Why break it into phases?

#### 🎯 Short Answer:
To follow the **Single Responsibility Principle** of systems engineering and prevent overwhelming debugging.

#### 🔬 The Deep Explanation:
If you try to configure `CLONE_NEWPID`, `CLONE_NEWUTS`, `CLONE_NEWNS`, `pivot_root`, bind-mounts, `/proc` remounting, and Alpine Linux extraction all in one 300-line script at once, and it fails with a cryptic `EINVAL` (Invalid argument):
* Did `clone()` fail?
* Did the stack pointer overflow?
* Did `pivot_root` fail because the target wasn't a mount point?
* Did `execvp` fail because Alpine's dynamic loader `/lib/ld-musl-x86_64.so.1` wasn't found?

By splitting into **Phase 1** and **Phase 2**:
* In **Phase 1**, we proved that namespace cloning, stack alignment, signal delivery, and hostname isolation work flawlessly using the host's existing `/bin/sh`.
* In **Phase 2**, we know the runtime foundation is rock-solid, so any failure can only come from filesystem mounting or `pivot_root`.

---

### 4. What does `execvp()` actually do? Does it spawn a child process?

#### 🎯 Short Answer:
**NO.** `execvp()` never creates a new process. It **wipes out and replaces** the memory of the calling process with a new program image.

#### 🔬 The Deep Explanation:
When our child process starts running in `container_entrypoint()`:
1. It is running the compiled machine code from `packages/runtime/src/main.cpp`.
2. It calls `sethostname()`.
3. It calls `mount()`.
4. It calls `execvp("/bin/sh", argv)`.

At step 4, the kernel:
* Releases the heap, stack, and text (code) segments of our C++ binary.
* Loads the ELF binary for `/bin/sh` into the exact same process memory space.
* Starts execution at the entrypoint of `/bin/sh`.
* **The PID does not change!** The process remains PID 1 (and host PID 247472).

If `execvp()` succeeds, it **never returns**. The only way the code *after* `execvp()` runs is if `execvp()` failed (e.g., binary not found, permissions denied).

---

### 5. What is `CLONE_NEWNS` really doing if we can still see host files in Phase 1?

#### 🎯 Short Answer:
It isolated the **mount table**, not the directory contents!

#### 🔬 The Deep Explanation:
When `CLONE_NEWNS` is passed to `clone()`:
1. The kernel creates a private copy of the host's **Mount Table** (the list of active mounts you see when running `mount` or `findmnt`).
2. Because it’s a clone of the host's mount table, it initially contains all the same mount points as the host (`/`, `/sys`, `/proc`, `/home`).
3. But because it is a **private copy** (enforced by `MS_REC | MS_PRIVATE`), if you now mount or unmount anything inside the container:
   ```bash
   mount -t tmpfs none /mnt
   ```
   that mount **only exists in the container's mount table**. The host never sees it!
4. In Phase 2, `CLONE_NEWNS` is what gives us the legal authority to manipulate mounts and call `pivot_root` without destroying the host's root filesystem!


---

### 6. Why did `stat()` on `rootfs/bin/sh` fail before `pivot_root`? The Symlink Trap

#### 🎯 Short Answer:
In Alpine Linux, `/bin/sh` is an **absolute symlink** pointing to `/bin/busybox`. When checked from the host before `pivot_root`, the Linux kernel followed the symlink to the **host's** `/bin/busybox` (which didn't exist)!

#### 🔬 The Deep Explanation:
When building a container runtime, path resolution is tricky:
1. Inside the Alpine rootfs directory:
   ```bash
   ls -l packages/runtime/rootfs/bin/sh
   # Output: bin/sh -> /bin/busybox
   ```
2. When code on the host calls `std::filesystem::exists("packages/runtime/rootfs/bin/sh")`:
   - The kernel sees an absolute symlink target: `"/bin/busybox"`.
   - The kernel resolves leading `/` relative to the **current root (`/`)** of the calling process!
   - On the host, `/` is Arch Linux. Arch Linux did not have `/bin/busybox`.
   - Result: `stat()` fails with `ENOENT` (No such file or directory)!
3. But *after* `pivot_root`:
   - `/` becomes the Alpine rootfs!
   - Now when `/bin/sh` executes, `/bin/busybox` resolves to Alpine's `/bin/busybox`, which exists and runs perfectly!

> 🧠 **Interview Takeaway:** Always be cautious with absolute symlinks in container images. When verifying a rootfs from the host, check regular files (like `/etc/os-release` or `/bin/busybox`) rather than symlinks.


---

### 7. What is Alpine Linux, and why does the container world use it?

#### 🎯 Short Answer:
**Alpine Linux** is an ultra-minimal, security-oriented Linux distribution built on two special components: **musl libc** (instead of GNU glibc) and **BusyBox** (instead of standard GNU coreutils). Its entire mini-rootfs is only **~3.4MB compressed (~8MB extracted)**, compared to 80MB+ for Ubuntu or 500MB+ for Arch Linux!

#### 🔬 The Deep Explanation:
Why is a standard Linux distribution like Ubuntu or Arch so big?
1. **The C Standard Library (`glibc`)**: Standard Linux distros use `glibc` (`libc.so.6`), which alone is several megabytes and brings in dozens of dependencies. Alpine uses **`musl libc`**, which is lightweight, clean, and tiny (~600KB).
2. **The Command Suite (`BusyBox` vs `GNU coreutils`)**:
   - On Arch or Ubuntu, every single command (`ls`, `cat`, `grep`, `cp`, `mv`, `echo`, `sh`, `ps`, `tar`, `kill`, etc.) is an independent compiled ELF binary in `/usr/bin`, each linking against multiple shared libraries.
   - On Alpine Linux, **all ~350 standard UNIX commands are compiled into a single ~800KB binary called `busybox`**!
   - Every command in `/bin` (`/bin/sh`, `/bin/ls`, `/bin/cat`) is simply a **symlink** pointing to `/bin/busybox`. When you execute `/bin/ls`, `busybox` inspects `argv[0]`, sees that it was called as `"ls"`, and executes its internal `ls` routine!

```text
/bin/sh   ───(symlink)───┐
/bin/ls   ───(symlink)───┼───> /bin/busybox (Single 808 KB multi-call binary!)
/bin/cat  ───(symlink)───┤
/bin/ps   ───(symlink)───┘
```

> 🧠 **Interview Takeaway:** Over 90% of production container microservices (Docker Hub `alpine`, `node:alpine`, `golang:alpine`) use Alpine because smaller container sizes mean faster network downloads, near-instant spin-up times, and a drastically smaller security attack surface.

---

### 8. What are the `bin/` and `rootfs/` folders, and how did they get generated?

In the Antigravity IDE sidebar under `packages/runtime`, you noticed two new folders:

#### 1. `packages/runtime/bin/`
* **What it is:** The compiled C++ binary output directory.
* **How it was generated:** When we ran `make build` (or `g++ ...`), the `Makefile` executed:
  ```makefile
  mkdir -p bin
  g++ -std=c++20 src/main.cpp -o bin/trishanku
  ```
  This created `bin/trishanku`—the executable container engine.

#### 2. `packages/runtime/rootfs/`
* **What it is:** The **Root Filesystem** (the target jail containing the entire Alpine Linux OS structure).
* **How it was generated:** In Phase 2, we created `packages/runtime/scripts/fetch-rootfs.sh`. When that script ran:
  1. It used `curl` to download `alpine-minirootfs-3.20.0-x86_64.tar.gz` (3.4 MB) from Alpine's official CDN.
  2. It used `tar -xzf` to unpack the tarball into `packages/runtime/rootfs/`.
  3. This created standard Linux root directories: `/bin`, `/dev`, `/etc`, `/lib`, `/proc`, `/sys`, `/usr`, etc.

---

### 9. Does `pivot_root` copy the `rootfs` into the container?

#### 🎯 Short Answer:
**NO! Zero bytes are copied.** Copying files on every container start would be horribly slow and waste RAM.

#### 🔬 The Deep Explanation:
In Linux, the filesystem is a tree managed by the kernel's **Virtual Filesystem (VFS)** layer.
Every process descriptor (`task_struct`) in kernel memory holds a pointer to its root directory mount:

```text
struct task_struct {
    ...
    struct fs_struct *fs;  ───> fs->root  (Points to a VFS mount structure)
    ...
};
```

* On process startup, `fs->root` points to your host's root mount (`/` of Arch Linux).
* When Trishanku runs:
  1. `mount(rootfs, rootfs, "bind", MS_BIND | MS_REC, NULL)` tells the kernel: *"Create a new VFS mount point referencing the directory `packages/runtime/rootfs`."*
  2. `sys_pivot_root(new_root, old_root)` tells the kernel: *"Change `fs->root` of this process to point to the new mount point, and stash the old mount pointer at `/.old_root`."*
  3. `umount2("/.old_root", MNT_DETACH)` tells the kernel: *"Unlink and detach the old host mount pointer from this process."*

```text
BEFORE pivot_root:
  Container Process -> fs->root -> [Host Arch Linux Root /]
                                        ▲
                                        └── packages/runtime/rootfs (Just a regular subfolder)

DURING pivot_root:
  Container Process -> fs->root -> [packages/runtime/rootfs] (Swapped to become /)
                    -> /.old_root -> [Host Arch Linux Root]

AFTER pivot_root + umount2:
  Container Process -> fs->root -> [packages/runtime/rootfs] (NOW THE ONLY ROOT /)
  (Old host mount is detached and unreachable!)
```

> 💡 **The Lightbulb Moment:** `pivot_root` doesn't move or copy a single file on disk. It simply changes the **pointer** in the kernel that tells the process: *"This is where your world starts."*


---

### 10. Why is a synchronization pipe (`pipe2`) needed before `clone()`?

#### 🎯 Short Answer:
To prevent a critical **race condition**: the child must not execute untrusted code until the parent has locked the child process inside the cgroup and configured its resource limits!

#### 🔬 The Deep Explanation:
When `clone()` is called:
* The kernel spawns the child process immediately.
* Both parent and child run concurrently on modern multi-core CPUs.
* If the child runs faster than the parent, it could execute `execvp()` and run an untrusted fork-bomb or memory-exhaustion attack **before** the parent has even created the `/sys/fs/cgroup/trishanku/<id>` directory!

```text
RACE CONDITION (WITHOUT PIPE):
Parent: clone() ──> [Creating cgroup...] ──> [Writing to cgroup.procs...]
Child:  clone() ──> execvp() ──> [RUNS UNRESTRICTED! Consumes 100% Host RAM!] 💥

SYNCHRONIZED (WITH PIPE):
Parent: pipe2() ──> clone() ──> Sets up cgroup ──> Writes PID ──> Writes 1 to pipe!
Child:  clone() ──> read(pipe) [SUSPENDED/WAITING] ─────────────> Unblocks & execvp() 🔒
```

---

### 11. What is the Linux OOM Killer, and why does it return Exit Code 137?

#### 🎯 Short Answer:
The **Out-Of-Memory (OOM) Killer** is a Linux kernel safety mechanism. When a process exceeds `memory.max`, the kernel immediately sends signal **`SIGKILL` (signal 9)** to the process. In standard Linux shells and runtimes, an exit code for a signal-terminated process is:
$$\text{Exit Code} = 128 + \text{Signal Number} = 128 + 9 = 137$$

#### 🔬 The Deep Explanation:
Unlike regular allocations where `malloc()` might just return `NULL`, modern operating systems use **optimistic memory allocation** (virtual address space mapping). Memory is only physically committed when the process actually touches (writes to) the pages (causing minor page faults).
* When physical allocations push the cgroup over `memory.max`, the kernel's memory subsystem refuses to satisfy the page fault.
* Rather than crashing your entire machine or freezing the kernel, the cgroup OOM killer selects the process in that cgroup and terminates it with uncatchable `SIGKILL`.
* Our parent runtime checks `/sys/fs/cgroup/trishanku/<id>/memory.events`, detects the `oom_kill` increment, and cleanly reports the event.

---

### 12. Why must we set `memory.swap.max = 0`?

#### 🎯 Short Answer:
In cgroups v2, `memory.max` only caps **physical RAM**. By default, if the host has a swap file, excess memory pages spill into swap instead of triggering the OOM killer! Setting `memory.swap.max = 0` guarantees a strict, unbreachable ceiling.


---

### 13. How does `Bun.spawn` stream terminal output to the Next.js UI over WebSockets?

#### 🎯 Short Answer:
`Bun.spawn()` binds directly to the child process's Linux pipes (`stdout: "pipe"`, `stderr: "pipe"`), exposing them as standard Web `ReadableStream` instances. As the C++ runtime writes log messages, Bun asynchronously reads chunks and broadcasts them over native C-level WebSockets to connected browsers.

#### 🔬 The Deep Explanation:
When building a real-time observability engine:
1. Traditional Node.js child processes use event emitters (`proc.stdout.on('data')`).
2. Bun uses native Web Streams (`ReadableStream<Uint8Array>`), offering sub-millisecond throughput.
3. In `apps/daemon/index.ts`, we loop over the stream reader:
   ```ts
   const reader = proc.stdout.getReader();
   while (true) {
     const { done, value } = await reader.read();
     if (done) break;
     broadcast("container:output", { id, chunk: decoder.decode(value) });
   }
   ```
4. In `apps/web/src/components/RuntimeWorkbench.tsx`, the browser's `WebSocket.onmessage` handler receives each chunk and appends it to the active container's log stream (or replays the step-by-step browser simulator when offline).

> 🧠 **Interview Takeaway:** This architecture decouples the low-level execution engine (C++ binary running under `sudo`) from the web presentation layer. The daemon acts as an unprivileged supervisor and WebSocket multiplexer.


---

### 14. Why did bare commands like `ls` or `uname` fail with exit 127 before setting `PATH`?

#### 🎯 Short Answer:
On your host **Arch Linux**, `/bin` was merged into `/usr/bin` years ago (the UsrMerge initiative), so your host's `$PATH` only contained `/usr/bin`. In **Alpine Linux**, BusyBox commands reside in **`/bin`**! When executing `ls` without an absolute path, the shell looked in `/usr/bin`, never found `/bin/ls`, and returned **`exit 127: command not found`**!

#### 🔬 The Deep Explanation:
When a child process is spawned via `clone()`, it inherits environment variables from the parent process unless explicitly sanitized.
* On Arch Linux, running `echo $PATH` returns:
  `/usr/local/sbin:/usr/local/bin:/usr/bin`
  (Notice `/bin` and `/sbin` are completely missing because on Arch, `/bin` is a symlink to `/usr/bin`).
* Inside our Alpine Linux jail, BusyBox installs its symlinks into `/bin` (`/bin/ls`, `/bin/sh`, `/bin/cat`, `/bin/uname`).
* When you ran `/bin/ls -la /` (with full path), it worked instantly!
* But when you typed bare `ls`, the shell searched `/usr/bin/ls` (which didn't exist in Alpine) and failed with `exit 127`.
* We solved this by calling `setenv("PATH", "/bin:/usr/bin:/sbin:/usr/sbin", 1)` inside `container_entrypoint()` right after `pivot_root`.


---

### 15. Why does `df -h` show the full physical disk (e.g. 467GB on `/dev/nvme0n1p2`) inside the container?

#### 🎯 Short Answer:
`df` does **not** measure folder sizes. It queries the kernel system call **`statvfs("/")`**, which reports the total and available capacity of the **underlying storage drive** backing the mount. Because `packages/runtime/rootfs` lives on your host's NVMe drive, `statvfs()` queries that drive's superblock! Even standard **Docker containers** do the exact same thing by default!

#### 🔬 The Deep Explanation:
When you run `df -h`:
1. `df` issues the `statvfs("/")` system call to the Linux kernel.
2. The kernel looks up the **superblock** of the filesystem that contains `/`.
3. In Trishanku, we bind-mounted `packages/runtime/rootfs` to itself and called `pivot_root`.
   - A **bind-mount** does **not** create a virtual hard drive or virtual disk partition.
   - It is simply a directory alias on the **same physical filesystem** where your code lives (`/dev/nvme0n1p2` on your NVMe SSD).
4. Therefore, the kernel tells `df`:
   - *"The block device backing this root is `/dev/nvme0n1p2`."*
   - *"Total size is 467.9 GB, free space is 95.3 GB."*

#### Does this mean the container can read other files on that drive?
**ABSOLUTELY NOT!**
There is a fundamental difference in operating systems between:
* **Storage Geometry Visibility**: Seeing how much total/free capacity exists on the backing hardware drive.
* **VFS Directory Access**: Navigating paths.

If a process inside Trishanku tries:
```bash
cat /home/avinash/.ssh/id_rsa
```
The kernel returns:
```text
No such file or directory
```
Because of `pivot_root` and `umount2(MNT_DETACH)`, the directory tree is completely severed. The process cannot escape or read any file outside the Alpine rootfs.

#### How does Docker or Cloud Platforms isolate `df -h`?
1. **Default Docker (OverlayFS)**:
   If you run `docker run --rm alpine df -h` on your host right now, Docker will **also show 468GB**! Docker's rootfs is backed by your host's root partition under `/var/lib/docker/overlay2`.
2. **Disk Quotas (XFS / ext4 Project Quotas)**: Production container orchestrators (like Kubernetes) set project quotas on the directory, forcing `statvfs()` to report a virtual cap (e.g. `10GB`).
3. **Loopback Block Devices / MicroVMs**: Tools like Firecracker or AWS Lambda create a dedicated virtual disk file (`container_root.img`) of a fixed size (e.g. 500MB) formatted with an independent ext4 filesystem, so `df -h` reports `/dev/vda (500M)`.
