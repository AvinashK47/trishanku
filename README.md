# 🔱 Trishanku — Bare-Metal Linux Container Runtime & Observability Engine

[![C++20](https://img.shields.io/badge/C%2B%2B-20-00599C?logo=c%2B%2B&logoColor=white)](https://en.cppreference.com/w/cpp/20)
[![Linux Kernel](https://img.shields.io/badge/Linux_Kernel-Namespaces_%7C_Cgroups_v2-FCC624?logo=linux&logoColor=black)](https://man7.org/linux/man-pages/man7/namespaces.7.html)
[![Bun](https://img.shields.io/badge/Bun-1.1+-000000?logo=bun&logoColor=white)](https://bun.sh/)
[![Next.js](https://img.shields.io/badge/Next.js-16_Turbopack-000000?logo=next.js&logoColor=white)](https://nextjs.org/)
[![Turborepo](https://img.shields.io/badge/Turborepo-Monorepo-EF4444?logo=turborepo&logoColor=white)](https://turbo.build/)
[![Alpine Linux](https://img.shields.io/badge/Alpine_Linux-mini--rootfs-0D597F?logo=alpinelinux&logoColor=white)](https://alpinelinux.org/)

**Trishanku** is a bare-metal Linux container runtime engineered from scratch in **C++20**, managed by a high-throughput **Bun TypeScript daemon**, and observed in real-time via a **Next.js 16** telemetry dashboard within a polyglot Turborepo monorepo.

Standard container engines (like Docker, Podman, and containerd) treat the Linux kernel as a black box. Trishanku dismantles that abstraction, constructing isolated execution sandboxes using raw Linux kernel primitives: `clone()` syscall flags, process namespaces, unified cgroups v2 hierarchies, and secure filesystem jailing with `pivot_root`.

---

## 📚 Technical Documentation Hub

* 🌱 **[Beginner's Visual Guide](docs/BEGINNER_GUIDE.md)**: Zero-jargon explanations, Truman Show analogy, architecture rationale, and end-to-end request lifecycle.
* 🏛️ **[Architectural Concepts Manual](docs/ARCHITECTURAL_CONCEPTS.md)**: Deep technical manual covering x86_64 downward stack allocation, memory alignment, `pivot_root` vs `chroot`, cgroups v2, and interview cheat sheets.
* ❓ **[Frequently Asked Questions (FAQ)](docs/FAQ.md)**: 15 deep-dive Q&As answering real-world systems questions (dual PIDs, symlink traps, `pipe2` race conditions, OOM killer mechanics, and disk geometry).

---

## 📐 1. Architecture & System Topology

Trishanku spans three architectural layers: the low-level C++ runtime engine, the Bun asynchronous daemon, and the Next.js observability workbench.

```mermaid
flowchart TB
    subgraph Client ["Observability Layer (apps/web)"]
        UI["Next.js 16 App Router (Port 3000)<br/>Dark Mode Terminal • 1-Click Kernel Tests • Live Gauges"]
    end

    subgraph Orchestrator ["Daemon Orchestrator (apps/daemon)"]
        Daemon["Bun Service (Port 8080)<br/>Bun.serve WebSocket Router<br/>Web Streams • Bun.spawn Process Supervisor"]
    end

    subgraph Runtime ["Low-Level Container Runtime (packages/runtime)"]
        Engine["Trishanku Binary (C++20)<br/>CLI Arguments & OCI Spec Ingestion<br/>Stack Allocation (1MB aligned) • pipe2 Sync"]
        
        subgraph Kernel ["Linux Kernel Primitives"]
            NS["Namespaces<br/>CLONE_NEWPID (PID 1)<br/>CLONE_NEWUTS (hostname)<br/>CLONE_NEWNS (mount private)"]
            CG["Cgroups v2 (/sys/fs/cgroup/trishanku/)<br/>memory.max | memory.swap.max=0<br/>pids.max | cpu.max"]
            FS["RootFS Jailing<br/>pivot_root() | MS_BIND<br/>Fresh /proc Mount | umount2 .old_root"]
            Payload["Isolated Container Payload<br/>(/bin/sh inside Alpine Linux rootfs)"]
        end
    end

    UI <-->|"WebSocket Telemetry (Bidirectional Streams)"| Daemon
    Daemon -->|"Bun.spawn(['sudo', './bin/trishanku', ...])"| Engine
    Engine -->|"1. clone(entrypoint, stack, flags)"| NS
    Engine -->|"2. Write PID to cgroup.procs & apply limits"| CG
    Engine -->|"3. pivot_root(rootfs, old_root)"| FS
    FS --> Payload
    Payload -->|"Raw stdout / stderr"| Engine
    Engine -->|"Stream stdout / stderr"| Daemon
    Daemon -->|"Broadcast Log Chunks & Telemetry"| UI
```

---

## 🧱 2. Core Technical Pillars & Kernel Primitives

### A. Linux Namespaces (Process Isolation)
The Linux kernel uses namespaces to partition global system resources so that processes see only their isolated slice of the system:
* **`CLONE_NEWPID`**: Isolates process IDs. The container entry process becomes `PID 1` inside its namespace, taking responsibility for child process harvesting, while holding an unprivileged host PID.
* **`CLONE_NEWUTS`**: Isolates hostname and NIS domain identities via `sethostname("trishanku-sandbox", ...)`.
* **`CLONE_NEWNS`**: Clones the filesystem mount tree into a private namespace. Mounts are explicitly marked private (`mount(NULL, "/", NULL, MS_REC | MS_PRIVATE, NULL)`) to prevent mount changes from propagating to host namespaces.

### B. Root Filesystem Jailing (`pivot_root`)
Unlike `chroot`—which only changes directory path resolution and is vulnerable to escape via file descriptor retention or `fchdir()`—Trishanku implements the atomic `pivot_root` sequence:
1. Bind-mounts the extracted Alpine Linux mini-rootfs onto itself (`MS_BIND | MS_REC`) to satisfy the kernel mount point prerequisite.
2. Creates a temporary detachment target directory: `<new_root>/.old_root`.
3. Issues `pivot_root(new_root, old_root)` to swap the mount roots.
4. Mounts an isolated pseudo-filesystem at `/proc` to guarantee process introspection commands (`ps`, `top`) only reflect the container namespace.
5. Detaches and unmounts the host root via `umount2("/.old_root", MNT_DETACH)` and removes the placeholder directory.

### C. Control Groups v2 (Resource Enforcement & OOM Killer)
Trishanku enforces strict resource ceilings through the unified cgroups v2 tree (`/sys/fs/cgroup`):
* Activates subtree controllers: `+memory +cpu +pids` in `/sys/fs/cgroup/trishanku/cgroup.subtree_control`.
* Dynamically provisions a container leaf cgroup: `/sys/fs/cgroup/trishanku/<container_id>/`.
* Migrates the target PID by writing to `/sys/fs/cgroup/trishanku/<container_id>/cgroup.procs`.
* Sets physical memory ceiling via `memory.max` and sets `memory.swap.max = 0` to prevent memory leaking into disk swap.
* Protects against fork-bombs using `pids.max` (e.g. 64 processes).
* Synchronizes parent and child execution via a UNIX pipe (`pipe2`), ensuring resource limits are fully locked before the child executes untrusted code.
* Traps kernel Out-Of-Memory events (`oom_kill` in `memory.events`), cleanly harvesting termination code **`137`** ($128 + 9$ `SIGKILL`).

### D. Daemon Orchestrator & Live Streaming (Bun)
* Serves HTTP and WebSocket endpoints using Bun's native C-level networking.
* Translates API container configurations into execution bundles.
* Invokes the compiled C++ binary using `Bun.spawn()` and captures standard input, output, and error streams as standard `ReadableStream` instances.
* Broadcasts log chunks and container lifecycle events over WebSockets to connected browsers.

---

## 📁 3. Monorepo Organization

```text
trishanku/
├── apps/
│   ├── daemon/                    # Bun + TypeScript process orchestrator & telemetry server
│   │   ├── index.ts               # Bun.serve HTTP/WebSocket router & spawn supervisor
│   │   ├── package.json
│   │   └── tsconfig.json
│   └── web/                       # Next.js 16 + Tailwind CSS observability dashboard
│       ├── src/
│       │   └── app/               # Next.js App Router (Workbench, Terminal, Metrics)
│       ├── package.json
│       └── tsconfig.json
├── packages/
│   ├── runtime/                   # Low-level C++20 container runtime engine
│   │   ├── src/
│   │   │   └── main.cpp           # Kernel clone(), namespaces, cgroups v2, pivot_root
│   │   ├── rootfs/                # Target directory for unpacked Alpine mini-rootfs
│   │   ├── scripts/               # Automated Alpine rootfs fetch & extraction
│   │   ├── tests/                 # Static memory exhaustion test tools
│   │   ├── Makefile               # Native g++ build targets (build, run, rootfs, clean)
│   │   └── package.json           # Turborepo npm bridge ("build": "make build")
│   ├── eslint-config/             # Shared ESLint configuration
│   └── typescript-config/         # Shared TypeScript configuration
├── docs/                          # Comprehensive technical and beginner manuals
├── package.json                   # Root workspace manifest
├── pnpm-workspace.yaml            # Monorepo workspace boundaries
└── turbo.json                     # Turborepo task pipeline orchestration
```

---

## 🗺️ 4. Implementation Status

| Phase | Milestone | Scope & Deliverables | Status |
|---|---|---|---|
| **Phase 1** | **Process Namespace Isolation** | `clone()` with `CLONE_NEWPID \| CLONE_NEWUTS \| CLONE_NEWNS`, downward stack alignment, PID 1 shell verification | **Completed** ✅ |
| **Phase 2** | **Filesystem Jailing & RootFS** | Alpine Linux mini-rootfs integration, atomic `pivot_root(2)`, fresh `/proc` mount, host root detachment | **Completed** ✅ |
| **Phase 3** | **Cgroups v2 Resource Enforcement** | Leaf nodes in `/sys/fs/cgroup/trishanku/`, `memory.max`, `memory.swap.max=0`, `pids.max`, `pipe2` sync, OOM Killer (Exit 137) | **Completed** ✅ |
| **Phase 4** | **Bun Daemon Orchestration** | `Bun.serve` WebSocket hub, `Bun.spawn()` process supervisor, web streams multiplexing | **Completed** ✅ |
| **Phase 5** | **Next.js 16 Observability UI** | Precision dark-mode workbench, real-time streaming terminal, 1-click kernel presets, execution registry | **Completed** ✅ |

---

## ⚡ 5. Prerequisites & Quickstart

### Prerequisites

* **Linux OS** with Linux Kernel 5.8+ (Cgroups v2 enabled)
* **GCC / G++ 12+** (supporting `-std=c++20`)
* **Make**, **curl**, and **tar**
* **Bun 1.1+**
* **pnpm 9+** / **Node.js 20+**
* Root privileges (`sudo`) for Linux namespace and cgroup manipulation

### 1. Build the Runtime & Setup RootFS

```bash
# Clone the repository
git clone https://github.com/AvinashK47/trishanku.git
cd trishanku

# Install monorepo dependencies
pnpm install

# Download and unpack Alpine Linux mini-rootfs
make -C packages/runtime rootfs

# Compile the C++20 container runtime
make -C packages/runtime build
```

> [!IMPORTANT]
> Linux container primitives (`clone()` with new namespaces, mounting filesystems, and writing to `/sys/fs/cgroup/`) require `root` capabilities or `sudo`.

---

### 2. Start the Full-Stack System

Run the Bun daemon and the Next.js 16 dashboard concurrently:

```bash
# Terminal 1: Launch the Bun Daemon Orchestrator (Port 8080)
pnpm run dev:daemon

# Terminal 2: Launch the Observability Dashboard (Port 3000)
pnpm run dev:web
```

Open your browser at **`http://localhost:3000`** to access the Trishanku Kernel Workbench.

---

## 🔬 6. Direct CLI Verification & Kernel Tests

You can also run Trishanku directly from the terminal without the web dashboard:

| Test Target | CLI Command | Expected Behavior |
|---|---|---|
| **PID 1 Verification** | `sudo ./packages/runtime/bin/trishanku /bin/sh -c "echo \$\$"` | Outputs `1` (Container is root init process) |
| **Alpine OS Check** | `sudo ./packages/runtime/bin/trishanku cat /etc/os-release` | Outputs `NAME="Alpine Linux"` (Host is Arch) |
| **Process Tree Isolation** | `sudo ./packages/runtime/bin/trishanku ps aux` | Displays only PID 1 (Zero host process leakage) |
| **Jailed RootFS** | `sudo ./packages/runtime/bin/trishanku ls -la /` | Shows only Alpine directories; host `/home` is unmounted |
| **Normal RAM Workload** | `sudo ./packages/runtime/bin/trishanku --memory 32M /bin/exhaust_memory 16` | Allocates 16MB inside 32MB limit; exits cleanly (`0`) |
| **Kernel OOM Killer Trigger** | `sudo ./packages/runtime/bin/trishanku --memory 16M /bin/exhaust_memory 32` | Linux kernel terminates rogue container with **`SIGKILL` (Exit 137)** |

---

## 🔌 7. Daemon REST & WebSocket API

The Bun daemon (`apps/daemon/index.ts`) exposes both REST endpoints and real-time WebSocket channels:

### HTTP Endpoints (`http://localhost:8080`)
* **`GET /health`**: Health check and runtime binary resolution status.
* **`GET /api/containers`**: Returns history of executed containers with metadata and logs.
* **`POST /api/containers/run`**: Dispatches a container payload:
  ```json
  {
    "rawCommand": "ls -la /",
    "memory": "64M",
    "pids": 64
  }
  ```

### WebSocket Protocol (`ws://localhost:8080/ws`)
* **`container:list`**: Initial state payload sent upon client connection.
* **`container:started`**: Broadcast when a container process is spawned.
* **`container:output`**: Real-time chunk stream: `{ id, type: "stdout" | "stderr", chunk }`.
* **`container:finished`**: Broadcast upon process exit with final status and exit code.
