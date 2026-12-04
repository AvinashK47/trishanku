# Beginner's Visual Guide: How Containers Actually Work

Welcome back to **Trishanku**! Whether you haven't opened this project in months or you're explaining Linux containers on a Loom video or technical interview, start here. Zero academic jargon—just plain mental models, the **why vs why-not** behind every tool, and a step-by-step script.

---

## 1. The 30-Second Idea (Hotel Room / Truman Show Analogy)

Most developers assume Docker creates tiny virtual machines. **It doesn't.** Inside Linux, there is no "container" object at all.

A container is just an **ordinary Linux program** placed inside three simple kernel illusions:

1. **Private Room & Blinders (`clone` Namespaces)**: Like *The Truman Show*, the app thinks it is **PID 1** (the very first program on a computer named `trishanku-sandbox`). Meanwhile, 200 host apps run right alongside it on your real Linux kernel.
2. **A Fake Hard Drive Wall (`pivot_root`)**: Instead of seeing your real Arch Linux `/home` or `/etc`, we swap `/` to an **8 MB Alpine Linux folder** and unplug the host drive so there is no escape door.
3. **Hard Hardware Budget (`cgroups v2`)**: Before the app starts running, Linux locks a strict allowance (`memory.max`, `swap=0`, `pids.max=64`). If the app grabs even 1 MB past its RAM ceiling, Linux pulls the plug (`SIGKILL`, exit `137`).

---

## 2. How the 3 Layers Connect

```text
Your Browser (apps/web · localhost:3000)
   ├── No daemon running?  -> Browser Step-by-Step Simulator replays every syscall
   └── Daemon running?     -> Sends HTTP + WebSocket commands to :8080
                                  │
Bun Orchestrator (apps/daemon/index.ts · localhost:8080)
   └── Spawns: sudo ./packages/runtime/bin/trishanku --memory 16M /bin/sh -c "..."
       Streams raw stdout/stderr live back to browser over WebSockets
                                  │
C++20 Runtime Binary (packages/runtime/src/main.cpp)
   └── 1. pipe2() lock -> 2. clone() namespaces -> 3. cgroups v2 -> 4. pivot_root -> 5. execvp
```

---

## 3. Why Every Tool & Library Was Chosen (vs Alternatives)

| Part | What We Used | Why We Chose It | Why NOT the Alternative? |
|---|---|---|---|
| **Runtime Language** | **C++20** (`g++ -std=c++20`) | Zero garbage collector, exact 1 MB stack alignment (`& ~0xF`), clean `<filesystem>` / `<fstream>`, direct Linux C syscalls (`<sched.h>`, `<sys/mount.h>`). | **Python/Node**: Cannot safely configure a pre-`exec` `clone()` child stack without VM interference.<br>**Go**: Its goroutine runtime spawns OS threads behind your back before namespaces lock, making raw `clone()` unreliable without CGO hacks.<br>**Rust**: Great too, but C++20 lets us call `<sys/mount.h>` & `syscall(SYS_pivot_root)` directly with zero external crates. |
| **Root Filesystem** | **Alpine Linux 3.20** (`musl` + `BusyBox`) | Tiny **3.4 MB download / ~8 MB extracted** rootfs packing ~350 POSIX tools (`sh`, `ls`, `ps`, `cat`, `df`) inside one `busybox` binary. | **Ubuntu / Arch rootfs**: 80–500 MB just to unpack `/bin/ls` and `glibc`. |
| **Filesystem Jail** | **`pivot_root(2)` + `umount2`** | Replaces `/` for the mount namespace and **unplugs** the host mount tree completely (`MNT_DETACH`). Zero file copying. | **`chroot(2)`**: Only rewrites folder path strings; any open host file handle lets a root child break straight out via `fchdir()`. |
| **Resource Caps** | **Cgroups v2** (`/sys/fs/cgroup/`) | Single unified hierarchy on modern Linux (`memory.max`, `memory.swap.max=0`, `pids.max`). Controlled cleanly with normal file reads/writes. | **Cgroups v1**: Split CPU, memory, and PIDs across mismatched legacy directory trees, causing sync bugs and memory-vs-swap leaks. |
| **Sync Lock** | **`pipe2(..., O_CLOEXEC)`** | Blocks the cloned child on kernel `read()` until the parent writes child PID into `cgroup.procs`. Auto-closes on `execvp`. | **`sleep(1)`**: Brittle timing guess—slow on loaded hosts, unnecessarily slow on fast hosts, never acceptable in systems code. |
| **Daemon Server** | **Bun + TypeScript** (`apps/daemon`) | Built-in `Bun.serve` HTTP + WebSocket router AND fast native `Bun.spawn()` returning standard `ReadableStream` pipes with zero external packages. | **Express + `ws` + Node `child_process`**: Needs extra packages, boilerplate event gluing, and slower spawn throughput. |
| **Web Frontend** | **Next.js 16 + Motion + React Bits** | Static/SSR App Router (`output: "export"` supported), reactive step-by-step Story UI, React Bits (`SpotlightCard`, `StatusMark`, `ShinyText`, `CountUp`), plus dual live-daemon / browser simulator modes. | **Plain HTML logs**: Cannot explain *why* PID 1, `pipe2`, or `statvfs` behave the way they do for beginners or demos. |

---

## 4. What Happens in 1 Click (5-Step Story)

Follow this exact flow whenever you trace or demo a container spawn:

1. **Hold at the door (`pipe2`)**: Parent checks Alpine is unpacked (`etc/os-release`) and opens a walkie-talkie pipe. Child will wait at the starting gate.
2. **Create a bubble (`clone`)**: Parent allocates 1 MB stack memory and calls `clone()` with `NEWPID | NEWUTS | NEWNS`. The child enters its own bubble (thinks it's `PID 1`, hostname `trishanku-sandbox`) and immediately pauses on `read(pipe)`.
3. **Lock the budget (`cgroups v2`)**: Parent creates `/sys/fs/cgroup/trishanku/box-.../`, writes `memory.max`, sets `memory.swap.max = 0`, sets `pids.max = 64`, drops the child's host PID into `cgroup.procs`, and sends `1` byte through the pipe.
4. **Swap the disk (`pivot_root`)**: Child wakes up, bind-mounts Alpine onto itself, swaps `/` via `pivot_root`, mounts fresh `/proc` (so `ps` only sees sandbox processes), detaches your real hard drive (`umount2`), and fixes `PATH` for BusyBox (`/bin`).
5. **Run or OOM kill (`execvp` + `waitpid`)**: Child morphs into `/bin/sh -c "<cmd>"`. If it behaves, it exits cleanly (`0`). If it tries allocating past `memory.max`, Linux sends `SIGKILL` (`128 + 9 = 137`), parent reads `oom_kill` in `memory.events`, cleans up the cgroup folder, and streams exit `137` over WebSockets.

---

## 5. 3-Minute Loom Demo & Interview Script

Open **`https://trishanku.avinashk47.me`** (static browser simulator) or **`http://localhost:3000`** with `pnpm run dev` running on Linux:

1. **Hook (15s)**: Start at the Hero -> explain *"Containers aren't mini VMs; they're one C++ process wearing kernel blinders and resource fences."*
2. **Walk the 5 Steps (45s)**: Scroll to **Story** and click steps `1` -> `5`, highlighting the two columns (**Real PC Sees vs Sandbox Sees**) so viewers see *PID 427575 on host = PID 1 inside*.
3. **Prove Isolation Live (60s)** in **Workbench**:
   * Click **Alpine RootFS Proof** (`cat /etc/os-release`) -> prove host Arch Linux reports Alpine Linux 3.20.
   * Click **Process Namespace** (`ps aux`) -> prove remounted `/proc` hides 200+ host apps.
   * Click **Superblock & df -h** -> drop an interview-winning insight: *"Notice `df -h` still sees our host NVMe size because `df` calls `statvfs('/')` on the shared disk superblock — even while `ls -la /home` confirms host files are completely unreachable!"*
4. **Live Hardware Kill (30s)**:
   * Click **Trigger OOM Killer** (`/bin/exhaust_memory 32` inside `16M` cap) -> watch `memory.max` hit `16 MB`, `5. exec` flash crimson `137`, and `[TRISHANKU OOM KILLER]` fire live!

---

## 6. Next Reading

* 🔍 Read every 3–4 lines of C++ explained in plain English: **[docs/CPP_CODE_WALKTHROUGH.md](CPP_CODE_WALKTHROUGH.md)**
* 🏛️ Deep dive into stack alignment, `task_struct`, VFS mounts, and cgroup files: **[docs/ARCHITECTURAL_CONCEPTS.md](ARCHITECTURAL_CONCEPTS.md)**
* ❓ Stuck on *why `PATH` failed on Arch*, *dual PIDs*, or *why `/bin/sh` check failed pre-pivot*? Read **[docs/FAQ.md](FAQ.md)**
