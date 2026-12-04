# 🔱 Trishanku — Bare-Metal Linux Container Runtime & Visual Lab

[![Live Demo](https://img.shields.io/badge/Live_Demo-trishanku.avinashk47.me-5ab9fc?style=flat)](https://trishanku.avinashk47.me)
[![C++20](https://img.shields.io/badge/C%2B%2B-20-00599C?logo=c%2B%2B&logoColor=white)](https://en.cppreference.com/w/cpp/20)
[![Linux Kernel](https://img.shields.io/badge/Linux_Kernel-Namespaces_%7C_Cgroups_v2-FCC624?logo=linux&logoColor=black)](https://man7.org/linux/man-pages/man7/namespaces.7.html)
[![Bun](https://img.shields.io/badge/Bun-1.1+-000000?logo=bun&logoColor=white)](https://bun.sh/)
[![Next.js](https://img.shields.io/badge/Next.js-16_Turbopack-000000?logo=next.js&logoColor=white)](https://nextjs.org/)
[![Turborepo](https://img.shields.io/badge/Turborepo-Monorepo-EF4444?logo=turborepo&logoColor=white)](https://turbo.build/)
[![Alpine Linux](https://img.shields.io/badge/Alpine_Linux-mini--rootfs-0D597F?logo=alpinelinux&logoColor=white)](https://alpinelinux.org/)

**Live Interactive Explorer & Kernel Simulator:** **[https://trishanku.avinashk47.me](https://trishanku.avinashk47.me)**

**Trishanku** builds a Linux container engine from scratch in **C++20**, manages live runs via a **Bun TypeScript daemon**, and visualizes every kernel syscall inside a **Next.js 16** interactive story and workbench.

No Docker daemon, no containerd black box—every sandbox is built directly from raw Linux calls: `pipe2(O_CLOEXEC)`, `clone()`, `cgroups v2`, `pivot_root(2)`, `umount2()`, and `execvp()`. For public visitors, **[trishanku.avinashk47.me](https://trishanku.avinashk47.me)** serves a zero-compute **static browser simulator**; clone and run `pnpm run dev` on Linux to execute the real C++20 binary on your own machine.

---

## Documentation Hub (Start Here)

* **Simple Intuition & Demo Guide**: [docs/BEGINNER_GUIDE.md](docs/BEGINNER_GUIDE.md) — Plain-English analogy, **why vs why-not** tech comparisons, and a 3-minute Loom demo script.
* **Complete Line-by-Line C++ Walkthrough**: [docs/CPP_CODE_WALKTHROUGH.md](docs/CPP_CODE_WALKTHROUGH.md) — Every header and every **3–4 line chunk** of [main.cpp](packages/runtime/src/main.cpp) & [exhaust_memory.c](packages/runtime/tests/exhaust_memory.c) explained from zero.
* **Systems Internals & Memory Layouts**: [docs/ARCHITECTURAL_CONCEPTS.md](docs/ARCHITECTURAL_CONCEPTS.md) — `x86_64` downward stacks, 16-byte System V ABI alignment, VFS mounts, `cgroups v2`, and interview prep.
* **Real Bugs & Technical FAQ**: [docs/FAQ.md](docs/FAQ.md) — 15 Q&As covering dual PIDs, Alpine symlink traps, `PATH` UsrMerge fixes, exit `137`, and `df -h` `statvfs` behavior.

---

## How the 3 Layers Work Together

```mermaid
flowchart TB
    subgraph Client ["Observability & Story UI (apps/web · :3000)"]
        UI["Next.js 16 + Motion + React Bits<br/>5-Step Narrative • Live Daemon Runner • Browser Step Simulator"]
    end

    subgraph Orchestrator ["Bun Daemon Orchestrator (apps/daemon · :8080)"]
        Daemon["Bun.serve HTTP + WebSocket Hub<br/>Bun.spawn() Supervisor • Web ReadableStream Multiplexer"]
    end

    subgraph Runtime ["Bare-Metal Runtime Binary (packages/runtime · C++20)"]
        Engine["bin/trishanku<br/>pipe2() Gate • 1 MB Aligned Stack • clone()"]

        subgraph Kernel ["Linux Kernel Primitives"]
            NS["Namespaces<br/>CLONE_NEWPID | NEWUTS | NEWNS"]
            CG["Cgroups v2 (/sys/fs/cgroup/trishanku/)<br/>memory.max | swap=0 | pids.max | cpu.max"]
            FS["Filesystem Jail<br/>pivot_root(2) | fresh /proc | umount2"]
            Payload["Jailed Alpine Payload<br/>(/bin/sh inside 8.1 MB rootfs)"]
        end
    end

    UI <-->|"HTTP / WebSockets (Live Mode) or Local Sim"| Daemon
    Daemon -->|"Bun.spawn(['sudo', 'bin/trishanku', ...])"| Engine
    Engine -->|"1. Hold child & clone"| NS
    Engine -->|"2. Lock RAM & PID caps"| CG
    Engine -->|"3. Pivot / & drop host"| FS
    FS --> Payload
    Payload -->|"stdout / stderr / OOM 137"| Daemon
    Daemon -->|"Live stream events"| UI
```

---

## Tech Stack & Why Each Library Exists

| Layer | Technologies Used | Purpose & Relevance |
|---|---|---|
| **Runtime Engine** | C++20 (`g++ -O2`), `<filesystem>`, POSIX/Linux headers (`<sched.h>`, `<sys/mount.h>`, `<sys/syscall.h>`, `<fcntl.h>`) | Direct control of `clone()` 1 MB downward stack + 16-byte alignment without a garbage collector or Go scheduler spawning stray threads beforehand. |
| **Container RootFS** | Alpine Linux 3.20.0 (`musl libc` + `BusyBox`) | Tiny ~3.4 MB download (~8 MB unpacked) packing `sh`, `ps`, `ls`, `cat`, `df` into one executable instead of 80–500 MB Debian/Arch trees. |
| **Test Tooling** | Pure C ([exhaust_memory.c](packages/runtime/tests/exhaust_memory.c)) | Touches physical RAM pages with `memset(..., 0xAA, ...)` inside the sandbox to prove Linux cgroups v2 OOM Killer fires deterministically (`exit 137`). |
| **Daemon Server** | Bun 1.1+, TypeScript | Native HTTP/WebSocket server (`Bun.serve`) + fast `Bun.spawn()` reading process `ReadableStream`s with zero third-party Express/WS overhead. |
| **Web Frontend** | Next.js 16, React 19, TypeScript, Motion (`motion/react`), React Bits (`@react-bits`: `SpotlightCard`, `StatusMark`, `ShinyText`, `CountUp`) | Explains container creation like an interactive visual story, connects live to `:8080`, and steps through authentic kernel state in static browser mode. |
| **Monorepo Build** | pnpm workspaces + Turborepo + Make | Coordinates native C++ builds (`packages/runtime`), Bun daemon (`apps/daemon`), and Next.js (`apps/web`) from a single `pnpm run dev`. |

---

## Quickstart & Running Locally

### Prerequisites

* **Linux OS** with Kernel 5.8+ and unified **Cgroups v2** (`/sys/fs/cgroup`)
* **G++ 12+** (`-std=c++20`), **Make**, **curl**, **tar**
* **Bun 1.1+**, **pnpm 9+** (Node.js 20+)
* `sudo` access (Linux requires root privileges to create namespaces, mount filesystems, and manage cgroups)

### 1. Install, Download Alpine RootFS & Compile C++ Binary

```bash
git clone https://github.com/AvinashK47/trishanku.git
cd trishanku

pnpm install

# Download and extract Alpine 3.20 mini-rootfs (~3.4 MB) into packages/runtime/rootfs/
make -C packages/runtime rootfs

# Compile packages/runtime/src/main.cpp -> packages/runtime/bin/trishanku
make -C packages/runtime build
```

### 2. Run Full-Stack Live Mode (Daemon + Web UI)

```bash
# Runs Bun Daemon (:8080) and Next.js Web UI (:3000) via Turborepo
pnpm run dev
```

Open **`http://localhost:3000`**.
*(No Linux daemon running? Switch the workbench toggle to **Simulator** + **Step mode: ON** — everything also works standalone from a static build via `pnpm --filter web build`.)*

---

## Direct CLI Verification & Kernel Proof Tests

You can test every Linux kernel invariant directly from your shell:

| Test | CLI Command | What It Proves |
|---|---|---|
| **PID 1 Check** | `sudo ./packages/runtime/bin/trishanku /bin/sh -c "echo \$\$"` | Prints `1` (`CLONE_NEWPID` assigns sandbox init PID) |
| **Alpine OS Check** | `sudo ./packages/runtime/bin/trishanku cat /etc/os-release` | Prints `Alpine Linux v3.20` while running on host Arch/Ubuntu |
| **Process Isolation** | `sudo ./packages/runtime/bin/trishanku ps aux` | Shows only PID 1 (`/proc` remount hides host apps) |
| **Directory Jail** | `sudo ./packages/runtime/bin/trishanku ls -la /` | Host `/home` and `/etc` are detached via `pivot_root` + `umount2` |
| **Under RAM Cap** | `sudo ./packages/runtime/bin/trishanku --memory 32M /bin/exhaust_memory 16` | Touches 16 MB inside 32 MB limit -> `exited (0)` |
| **OOM Killer Trigger** | `sudo ./packages/runtime/bin/trishanku --memory 16M /bin/exhaust_memory 32` | Exceeds 16 MB with `swap=0` -> Linux sends **`SIGKILL` (Exit `137`)** |

---

## Monorepo Layout

```text
trishanku/
├── .github/workflows/          # deploy.yml (builds static apps/web/out -> Oracle VM PM2/Nginx)
├── apps/
│   ├── daemon/                 # Bun HTTP + WebSocket supervisor (:8080)
│   └── web/                    # Next.js 16 story + live/sim workbench (:3000)
│       ├── components.json     # Configured @react-bits shadcn registry
│       └── src/
│           ├── app/            # layout.tsx, globals.css, page.tsx
│           ├── components/     # BootStory, RuntimeWorkbench, ArchitectureDiagrams, React Bits UI
│           └── data/           # runtimeStory.ts (5 stages + simulation presets)
├── packages/
│   └── runtime/                # Bare-metal C++20 engine
│       ├── src/main.cpp        # 434-line runtime (namespaces, cgroups v2, pivot_root)
│       ├── tests/              # exhaust_memory.c physical RAM fault tester
│       ├── scripts/            # fetch-rootfs.sh Alpine 3.20 setup
│       ├── Makefile            # g++ -std=c++20 build rules
│       └── rootfs/             # Unpacked Alpine filesystem jail (gitignored)
└── docs/
    ├── BEGINNER_GUIDE.md       # Plain-English mental model, why-vs-why-not & Loom script
    ├── CPP_CODE_WALKTHROUGH.md # Every 3–4 lines of C++ explained cleanly
    ├── ARCHITECTURAL_CONCEPTS.md # Stacks, VFS mounts, task_struct & cgroups v2 internals
    └── FAQ.md                  # 15 deep Q&As & kernel bugs solved
```

---

## Static Production Hosting & CI/CD

* **Hosted Demo (`https://trishanku.avinashk47.me`)**: Serves the static export (`apps/web/out/`) behind Nginx (HTTPS via Let's Encrypt) and PM2 (`trishanku-web` on port `3100`). Public visitors run the in-browser step simulator safely without triggering server-side `sudo` execution.
* **CI Workflow ([.github/workflows/deploy.yml](.github/workflows/deploy.yml))**: On push to `main`, builds `apps/web/out/` with `pnpm --filter web build` and atomically syncs the static bundle to the VM (`VM_HOST`, `VM_USER`, `VM_SSH_KEY` GitHub Secrets) before reloading `trishanku-web`.

---

## Daemon HTTP & WebSocket API (`http://localhost:8080`)

* `GET /health` — Daemon uptime & binary path check
* `GET /api/containers` — Recent container execution history
* `POST /api/containers/run` — Runs container with `{ rawCommand, memory, pids }`
* `WS /ws` — Streams `container:list`, `container:started`, `container:output` (`stdout`/`stderr` chunks), and `container:finished`
