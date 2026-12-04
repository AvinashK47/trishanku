# Trishanku C++20 Runtime — Complete Code Walkthrough (3–4 Lines at a Time)

This guide explains **every single part** of [main.cpp](file:///home/avinash/Code/trishanku/packages/runtime/src/main.cpp) (`434` lines) and [exhaust_memory.c](file:///home/avinash/Code/trishanku/packages/runtime/tests/exhaust_memory.c) (`19` lines) in tiny chunks.

If you ever come back to this repo months from now, you can read this top-to-bottom and understand **what each few lines do**, **why that exact C++ or Linux API is used**, and **what breaks if you change it**.

---

## 0. Every Library & Header Included (Lines 1–16 of `main.cpp`)

Before reading logic, here is why each header is pulled in:

### C++ Standard Library Headers (Lines 1–9)

```cpp
// Lines 1–5
#include <iostream>
#include <fstream>
#include <sstream>
#include <vector>
#include <string>
```

* **`<iostream>`**: Gives us `std::cout` and `std::cerr` to print runtime logs so the Bun daemon can stream them to your browser.
* **`<fstream>`**: Gives us `std::ofstream` and `std::ifstream`. Linux **cgroups v2** is controlled completely through normal text files inside `/sys/fs/cgroup/`, so we configure memory and CPU caps simply by reading and writing files.
* **`<sstream>`**: Helper string utilities in the runtime build.
* **`<vector>`**: Dynamic arrays that clean up their own memory (used for the child's 1 MB stack and argument list `argv`).
* **`<string>`**: Safe string handling (`std::string`) instead of brittle raw `char*` pointer math.

```cpp
// Lines 6–9
#include <cstring>
#include <cstdint>
#include <filesystem>
#include <chrono>
```

* **`<cstring>`**: Gives us `std::strerror(errno)` and `strsignal(...)` to translate cryptic kernel error codes/numbers into readable text.
* **`<cstdint>`**: Exact-width integer types (`uint64_t` for byte counts above 4 GB and `uintptr_t` for safe pointer-address math).
* **`<filesystem>`**: Modern C++17/20 directory APIs (`std::filesystem::exists`, `create_directories`, `remove`, `canonical`) so we don't manually chain raw POSIX `opendir`/`mkdir`/`rmdir` edge cases everywhere.
* **`<chrono>`**: High-precision system clock used to generate unique timestamp container IDs (`box-<millis>`).

### Linux System Call Headers (Lines 10–16)

```cpp
// Lines 10–16
#include <unistd.h>
#include <sched.h>
#include <fcntl.h>
#include <sys/wait.h>
#include <sys/mount.h>
#include <sys/stat.h>
#include <sys/syscall.h>
```

* **`<unistd.h>`**: POSIX core calls: `geteuid()`, `getpid()`, `sethostname()`, `chdir()`, `rmdir()`, `read()`, `write()`, `close()`, `execvp()`, `pipe2()`, `syscall()`.
* **`<sched.h>`**: The Linux process scheduling header that gives us `clone()` and namespace flags (`CLONE_NEWPID`, `CLONE_NEWUTS`, `CLONE_NEWNS`).
* **`<fcntl.h>`**: File control flags like `O_CLOEXEC` for our synchronization pipe.
* **`<sys/wait.h>`**: Gives us `waitpid()` and macros `WIFEXITED`, `WEXITSTATUS`, `WIFSIGNALED`, `WTERMSIG` to inspect how the sandbox exited.
* **`<sys/mount.h>`**: Gives us `mount()`, `umount2()`, and mount flags (`MS_BIND`, `MS_REC`, `MS_PRIVATE`, `MNT_DETACH`).
* **`<sys/stat.h>`**: Gives us `mkdir()` with UNIX permission bits like `0700`.
* **`<sys/syscall.h>`**: Gives us syscall numbers like `SYS_pivot_root` because `glibc` intentionally omits a `pivot_root()` wrapper function.

---

## 1. Constants & Blueprint Structs (Lines 18–34)

```cpp
// Lines 18–26
constexpr size_t STACK_SIZE = 1024 * 1024; // 1 Megabyte

struct CgroupLimits {
    uint64_t memory_max_bytes = 256 * 1024 * 1024; // 256 MB default
    uint64_t pids_max = 64;                         // 64 max processes
    std::string cpu_max = "max 100000";             // 100% of 1 CPU core
};
```

* **Plain English**: Sets default safety numbers: 1 MB scratchpad stack for the cloned child, plus default hardware caps (256 MB RAM, max 64 child processes, and 100% CPU share over a `100,000` microsecond window).
* **Why**: Unlike `fork()`, `clone()` demands that **you** hand it a stack buffer. 1 MB gives the C++ setup function (`container_entrypoint`) plenty of room before `execvp()` replaces everything.

```cpp
// Lines 28–34
struct ContainerConfig {
    std::string hostname = "trishanku-sandbox";
    std::string rootfs_path;
    int sync_pipe_read = -1;
    std::vector<std::string> command = {"/bin/sh"};
};
```

* **Plain English**: Bundles everything the newborn sandbox needs into one clean struct so we can pass `&config` as a single `void*` pointer through `clone()`.
* **Why `sync_pipe_read = -1`**: `-1` is the standard sentinel meaning "no valid file descriptor assigned yet".

---

## 2. Swapping the Hard Drive View (`sys_pivot_root` & `jail_filesystem`, Lines 40–87)

```cpp
// Lines 40–42
static int sys_pivot_root(const char* new_root, const char* put_old) {
    return syscall(SYS_pivot_root, new_root, put_old);
}
```

* **Plain English**: Manually invokes Linux system call `SYS_pivot_root`.
* **Why**: GNU `glibc` does not expose a C function called `pivot_root()`, so Linux programmers invoke it directly via `syscall()`.

```cpp
// Lines 48–53
static int jail_filesystem(const std::string& rootfs_path) {
    if (mount(rootfs_path.c_str(), rootfs_path.c_str(), "bind", MS_BIND | MS_REC, nullptr) != 0) {
        std::cerr << "[trishanku-jail] ERROR: bind-mount rootfs failed: " << std::strerror(errno) << std::endl;
        return -1;
    }
```

* **Plain English**: Glues `packages/runtime/rootfs` onto *itself* as a formal Linux mount point.
* **Why (`MS_BIND | MS_REC`)**: The Linux kernel rejects `pivot_root(new_root, put_old)` with `EINVAL` unless `new_root` is an independent **mount point** rather than an ordinary folder. Self bind-mounting satisfies that rule without copying a single byte of Alpine files!

```cpp
// Lines 55–63
    std::string old_root = rootfs_path + "/.old_root";
    mkdir(old_root.c_str(), 0700);

    if (sys_pivot_root(rootfs_path.c_str(), old_root.c_str()) != 0) {
        std::cerr << "[trishanku-jail] ERROR: pivot_root failed: " << std::strerror(errno) << std::endl;
        return -1;
    }
```

* **Plain English**: Creates a temporary attic folder (`.old_root`) inside Alpine, then tells Linux: *"Make Alpine the new `/`, and stash the real host `/` inside `.old_root`."*
* **Why `0700`**: Only root inside the container can read/write `.old_root` during the split-second swap.

```cpp
// Lines 65–75
    if (chdir("/") != 0) {
        std::cerr << "[trishanku-jail] ERROR: chdir('/') failed: " << std::strerror(errno) << std::endl;
        return -1;
    }
    if (mount("proc", "/proc", "proc", 0, nullptr) != 0) {
        std::cerr << "[trishanku-jail] ERROR: mount('/proc') failed: " << std::strerror(errno) << std::endl;
        return -1;
    }
```

* **Plain English**: Walks into the new `/` and mounts a fresh `/proc` process table inside the Alpine container.
* **What breaks without Line 72**: Commands like `ps aux` read text files under `/proc`. Without mounting a fresh `proc` inside the container's new PID namespace, `/proc` would either be empty or still show your host laptop's 200+ running programs!

```cpp
// Lines 77–87
    if (umount2("/.old_root", MNT_DETACH) != 0) {
        std::cerr << "[trishanku-jail] ERROR: umount2('/.old_root') failed: " << std::strerror(errno) << std::endl;
        return -1;
    }
    rmdir("/.old_root");
    return 0;
}
```

* **Plain English**: Unplugs the host computer's disk (`/.old_root`) from this container's mount table and deletes the temporary attic directory.
* **Why `MNT_DETACH`**: Lazy unmount cleanly detaches the entire tree and all host sub-mounts (`/home`, `/etc`, `/usr`) even if anything held an open reference during pivot. After this runs, there is no path back to host files.

---

## 3. Enforcing Hardware Caps via `CgroupManager` (Lines 93–187)

```cpp
// Lines 93–101
class CgroupManager {
public:
    std::string cgroup_id;
    std::string cgroup_path;

    explicit CgroupManager(std::string id) : cgroup_id(std::move(id)) {
        cgroup_path = "/sys/fs/cgroup/trishanku/" + cgroup_id;
    }
```

* **Plain English**: Gives each sandbox its own budget folder path like `/sys/fs/cgroup/trishanku/box-1796...` inside Linux's kernel control-group virtual filesystem.
* **Why**: Using a unique per-container folder ensures containers never share RAM limits and deleting the folder on exit cleans up everything.

```cpp
// Lines 102–114
    bool setup(const CgroupLimits& limits) {
        namespace fs = std::filesystem;
        std::error_code ec;

        fs::create_directories("/sys/fs/cgroup/trishanku", ec);

        std::ofstream subtree("/sys/fs/cgroup/trishanku/cgroup.subtree_control");
        if (subtree.is_open()) {
            subtree << "+memory +cpu +pids";
            subtree.close();
        }
```

* **Plain English**: Creates the parent `/sys/fs/cgroup/trishanku` folder and switches on RAM (`+memory`), CPU (`+cpu`), and process-count (`+pids`) knobs for all child sandboxes created underneath.
* **Why this matters in cgroups v2**: Child directories start with **zero** active controllers unless the parent explicitly unlocks them in `cgroup.subtree_control`!

```cpp
// Lines 116–126
        if (!fs::create_directory(cgroup_path, ec) && ec) {
            std::cerr << "[trishanku-cgroup] ERROR: Failed to create cgroup: " << ec.message() << std::endl;
            return false;
        }

        std::ofstream mem_file(cgroup_path + "/memory.max");
        if (mem_file.is_open()) {
            mem_file << limits.memory_max_bytes;
        }
```

* **Plain English**: Creates the sandbox's folder and writes its strict physical RAM ceiling (for example, `16777216` bytes = `16 MB`) into `memory.max`.

```cpp
// Lines 128–136
        std::ofstream swap_file(cgroup_path + "/memory.swap.max");
        if (swap_file.is_open()) {
            swap_file << "0";
        }

        std::ofstream oom_group(cgroup_path + "/memory.oom.group");
        if (oom_group.is_open()) {
            oom_group << "1";
        }
```

* **Plain English**: Forbids disk swap (`0`) and tells the kernel to terminate the entire container group (`1`) if memory overflows.
* **Why `swap = 0` is mandatory**: By default, when an app hits `memory.max`, Linux silently pushes extra pages onto disk swap! Setting swap to zero forces an immediate, deterministic OOM kill right at your byte cap.

```cpp
// Lines 138–151
        std::ofstream pids_file(cgroup_path + "/pids.max");
        if (pids_file.is_open()) {
            pids_file << limits.pids_max;
        }

        std::ofstream cpu_file(cgroup_path + "/cpu.max");
        if (cpu_file.is_open()) {
            cpu_file << limits.cpu_max;
        }
        return true;
    }
```

* **Plain English**: Locks the maximum fork/thread count (`pids.max`, e.g., `64`) against fork-bombs (`:(){ :|:& };:`) and writes the CPU quota (`max 100000`).

```cpp
// Lines 153–161
    bool add_process(pid_t pid) {
        std::ofstream procs(cgroup_path + "/cgroup.procs");
        if (!procs.is_open()) {
            std::cerr << "[trishanku-cgroup] ERROR: Cannot open " << cgroup_path << "/cgroup.procs" << std::endl;
            return false;
        }
        procs << pid;
        return procs.good();
    }
```

* **Plain English**: Drops the container child's real host PID into `cgroup.procs`. From that microsecond forward, the child **and any child processes it ever spawns** inherit these limits automatically.

```cpp
// Lines 163–186
    bool check_oom_killed() const {
        std::ifstream events(cgroup_path + "/memory.events");
        if (!events.is_open()) {
            events.open(cgroup_path + "/cgroup.events");
        }
        if (!events.is_open()) return false;
        std::string line;
        while (std::getline(events, line)) {
            if (line.rfind("oom_kill ", 0) == 0) {
                int count = std::stoi(line.substr(9));
                if (count > 0) return true;
            } else if (line.rfind("oom ", 0) == 0) {
                int count = std::stoi(line.substr(4));
                if (count > 0) return true;
            }
        }
        return false;
    }

    void cleanup() {
        namespace fs = std::filesystem;
        std::error_code ec;
        fs::remove(cgroup_path, ec);
    }
```

* **Plain English**: After the container finishes, reads kernel counters (`oom_kill > 0`) to detect if Linux killed it for breaking the RAM cap, then deletes the cgroup folder cleanly (`cleanup()`).

---

## 4. What Runs Inside the Newborn Sandbox (`container_entrypoint`, Lines 193–256)

```cpp
// Lines 193–203
int container_entrypoint(void* arg) {
    auto* config = static_cast<ContainerConfig*>(arg);

    char sync_byte = 0;
    if (read(config->sync_pipe_read, &sync_byte, 1) != 1) {
        std::cerr << "[trishanku-child] ERROR: Synchronization pipe failed: " << std::strerror(errno) << std::endl;
        return 1;
    }
    close(config->sync_pipe_read);
```

* **Plain English**: The very first thing the cloned child executes inside the new namespaces is `read(...)` on the walkie-talkie pipe.
* **Why**: `read()` puts the child **to sleep in kernel space** until the parent finishes configuring `/sys/fs/cgroup` and writes `1` byte into the pipe. Zero race condition!

```cpp
// Lines 204–214
    if (sethostname(config->hostname.c_str(), config->hostname.length()) != 0) {
        std::cerr << "[trishanku-child] ERROR: sethostname failed: " << std::strerror(errno) << std::endl;
        return 1;
    }

    if (mount(nullptr, "/", nullptr, MS_REC | MS_PRIVATE, nullptr) != 0) {
        std::cerr << "[trishanku-child] ERROR: mount(MS_PRIVATE) failed: " << std::strerror(errno) << std::endl;
        return 1;
    }
```

* **Plain English**: Names the isolated sandbox `trishanku-sandbox` (`CLONE_NEWUTS`), then cuts mount-event sharing (`MS_PRIVATE`) with the host OS.
* **Why `MS_PRIVATE` is critical**: Modern distros using `systemd` (like Arch Linux) mark `/` as `MS_SHARED`. Without turning `/` private inside our mount namespace first, mounting or unmounting anything inside the container could leak onto your host machine!

```cpp
// Lines 216–231
    if (!config->rootfs_path.empty()) {
        if (jail_filesystem(config->rootfs_path) != 0) {
            std::cerr << "[trishanku-child] ERROR: Failed to jail filesystem via pivot_root" << std::endl;
            return 1;
        }
    }

    setenv("PATH", "/bin:/usr/bin:/sbin:/usr/sbin", 1);
    setenv("HOME", "/root", 1);
    setenv("USER", "root", 1);
    setenv("TERM", "xterm-256color", 1);
```

* **Plain English**: Calls `jail_filesystem` to pivot into Alpine 3.20, then resets `PATH` and user variables for Alpine.
* **Real bug we solved here**: On Arch Linux hosts, `/bin` was merged into `/usr/bin`, so host `$PATH` often lacks `/bin`. Inside Alpine Linux, BusyBox utilities (`ls`, `cat`, `uname`) live in `/bin`. Resetting `PATH` fixes bare commands failing with `exit 127`.

```cpp
// Lines 233–240
    std::cout << "========================================================\n"
              << " 🔱 [TRISHANKU CONTAINER SANDBOX INITIALIZED]\n"
              << " Inside Container PID : " << getpid() << " (Expected: 1)\n"
              << " Hostname             : " << config->hostname << "\n"
              << " Root Filesystem      : Jailed (Alpine Linux)\n"
              << " Command              : " << config->command[0] << "\n"
              << "========================================================" << std::endl;
```

* **Plain English**: Prints the sandbox diagnostic banner showing `getpid() == 1` (proving `CLONE_NEWPID` worked!) right before transferring execution.

```cpp
// Lines 242–256
    std::vector<char*> argv;
    argv.reserve(config->command.size() + 1);
    for (const auto& arg_str : config->command) {
        argv.push_back(const_cast<char*>(arg_str.c_str()));
    }
    argv.push_back(nullptr);

    execvp(argv[0], argv.data());

    std::cerr << "[trishanku-child] ERROR: execvp failed to execute '" << argv[0] 
              << "': " << std::strerror(errno) << std::endl;
    return 1;
}
```

* **Plain English**: Builds a `NULL`-terminated C string array (`char*[]`) and calls `execvp()`, which **replaces the child process's memory** with `/bin/sh` (still PID 1!).
* **Why `return 1` below `execvp`**: On success, `execvp` **never returns**. Lines 253–255 only run if the executable couldn't launch.

---

## 5. Helper Utilities: Finding Alpine & Parsing RAM (Lines 261–304)

```cpp
// Lines 261–277
static std::string discover_rootfs(const std::string& binary_path) {
    namespace fs = std::filesystem;
    std::vector<fs::path> candidates = {
        fs::current_path() / "packages" / "runtime" / "rootfs",
        fs::current_path() / "rootfs",
        fs::path(binary_path).parent_path().parent_path() / "rootfs",
        fs::path(binary_path).parent_path() / "rootfs"
    };

    for (const auto& path : candidates) {
        std::error_code ec;
        if (fs::exists(path / "etc" / "os-release", ec)) {
            return fs::canonical(path, ec).string();
        }
    }
    return "";
}
```

* **Plain English**: Searches common folder locations relative to where you launched Trishanku and returns the canonical full path once it spots `etc/os-release`.
* **Real bug we solved here**: Testing `path / "bin" / "sh"` from the Arch host **fails**! Why? Inside Alpine, `rootfs/bin/sh` is an absolute symlink to `/bin/busybox` — and before `pivot_root`, `/bin/busybox` points at the *Arch host* (which doesn't have BusyBox!). Checking a regular file (`etc/os-release`) avoids the broken pre-pivot symlink trap.

```cpp
// Lines 282–304
static uint64_t parse_memory_string(const std::string& str) {
    if (str.empty()) return 256 * 1024 * 1024;
    char unit = str.back();
    uint64_t multiplier = 1;
    std::string num_part = str;

    if (unit == 'M' || unit == 'm') {
        multiplier = 1024 * 1024;
        num_part = str.substr(0, str.length() - 1);
    } ...
```

* **Plain English**: Converts friendly CLI strings (`"16M"`, `"64M"`, `"1G"`) into exact bytes for cgroup `memory.max`. Defaults safely to `256 MB` if input is empty or malformed.

---

## 6. Parent Coordinator Lifecycle (`main`, Lines 306–434)

```cpp
// Lines 306–321
int main(int argc, char* argv[]) {
    if (geteuid() != 0) {
        std::cerr << "[trishanku] ERROR: Trishanku requires root privileges.\n"
                  << "Please run with: sudo " << argv[0] << std::endl;
        return 1;
    }

    ContainerConfig config;
    CgroupLimits limits;
    config.rootfs_path = discover_rootfs(argv[0]);
    if (config.rootfs_path.empty()) { ... return 1; }
```

* **Plain English**: Verifies root permissions (`geteuid() == 0` because namespaces, mounts, and `/sys/fs/cgroup` require root capabilities) and locates the Alpine folder.

```cpp
// Lines 323–359
    // Parses --memory, --pids, --cpu, and captures trailing command arguments
    auto now = std::chrono::system_clock::now().time_since_epoch();
    std::string container_id = "box-" + std::to_string(std::chrono::duration_cast<std::chrono::milliseconds>(now).count());
    CgroupManager cgroup(container_id);
    // Prints [trishanku-parent] startup summary (Host PID, Container ID, RAM cap, RootFS)
```

* **Plain English**: Parses CLI flags (e.g., `--memory 16M --pids 64 /bin/sh -c "..."`), generates a timestamp ID (`box-...`), and prints parent metadata.

```cpp
// Lines 360–366
    int sync_pipe[2];
    if (pipe2(sync_pipe, O_CLOEXEC) != 0) {
        std::cerr << "[trishanku-parent] ERROR: pipe2 failed: " << std::strerror(errno) << std::endl;
        return 1;
    }
    config.sync_pipe_read = sync_pipe[0];
```

* **Plain English**: Creates a kernel pipe (`sync_pipe[0]` for reading, `sync_pipe[1]` for writing).
* **Why `O_CLOEXEC`**: Automatically closes stray pipe file descriptors when the child calls `execvp()`, so `/bin/sh` inside the sandbox does not inherit open host kernel handles.

```cpp
// Lines 368–375
    std::vector<char> stack(STACK_SIZE);
    void* stack_top = stack.data() + STACK_SIZE;
    uintptr_t stack_aligned = reinterpret_cast<uintptr_t>(stack_top) & ~static_cast<uintptr_t>(0xF);
    void* aligned_stack_top = reinterpret_cast<void*>(stack_aligned);

    int clone_flags = CLONE_NEWPID | CLONE_NEWUTS | CLONE_NEWNS | SIGCHLD;
    pid_t child_pid = clone(container_entrypoint, aligned_stack_top, clone_flags, &config);
```

* **Plain English**: Allocates a 1 MB buffer, points to its **highest address**, rounds down to a 16-byte boundary, and spawns the child inside PID + UTS + Mount namespaces.
* **Why `stack.data() + STACK_SIZE`**: On `x86_64` CPUs, function call stacks grow **downward** in memory (toward `0`). Passing the bottom address instead of the top triggers an instant segfault on the first instruction!
* **Why `& ~0xF`**: Clears the bottom 4 binary bits, rounding the address to a multiple of `16`. Modern CPU SIMD instructions (`SSE`/`AVX`) require 16-byte stack alignment per the System V AMD64 ABI.
* **Why `SIGCHLD`**: Tells Linux to notify the parent (`waitpid`) when this cloned process terminates.

```cpp
// Lines 377–394
    if (child_pid < 0) { ... return 1; }
    close(sync_pipe[0]); // Parent doesn't read from this pipe

    std::cout << "[trishanku-parent] Child spawned with Host PID: " << child_pid << std::endl;

    if (!cgroup.setup(limits) || !cgroup.add_process(child_pid)) {
        std::cerr << "[trishanku-parent] ERROR: Failed to configure cgroup!" << std::endl;
    } else {
        std::cout << "[trishanku-parent] Attached Host PID " << child_pid 
                  << " to Cgroup: " << cgroup.cgroup_path << std::endl;
    }
```

* **Plain English**: Parent drops the read side of the pipe, prints the child's *host* PID (`child_pid`), builds the `/sys/fs/cgroup/trishanku/...` folder with limits, and places `child_pid` inside `cgroup.procs`.

```cpp
// Lines 396–410
    char go_signal = 1;
    if (write(sync_pipe[1], &go_signal, 1) != 1) {
        std::cerr << "[trishanku-parent] ERROR: Failed to write to sync pipe" << std::endl;
    }
    close(sync_pipe[1]);

    int status = 0;
    if (waitpid(child_pid, &status, 0) == -1) {
        cgroup.cleanup();
        return 1;
    }
```

* **Plain English**: Sends 1 byte (`go_signal`) through the pipe to wake the child up now that all cgroup fences are locked, closes the pipe, and waits (`waitpid`) until the container exits or gets killed.

```cpp
// Lines 412–434
    bool was_oom_killed = cgroup.check_oom_killed();
    cgroup.cleanup();

    if (was_oom_killed) {
        std::cerr << "\n🚨 [TRISHANKU OOM KILLER]: Container exceeded memory.max ("
                  << (limits.memory_max_bytes / (1024 * 1024)) << " MB)! Process terminated by Linux kernel." << std::endl;
        return 137;
    }

    if (WIFEXITED(status)) {
        return WEXITSTATUS(status);
    } else if (WIFSIGNALED(status)) {
        return 128 + WTERMSIG(status);
    }
    return 0;
}
```

* **Plain English**: Reads `memory.events` to see if the OOM killer fired, deletes the temporary cgroup folder, returns `137` (`128 + 9` for `SIGKILL`) on RAM breach, or forwards the child's normal shell exit status (`0`, `127`, etc.).

---

## 7. Memory Test Tool (`packages/runtime/tests/exhaust_memory.c`)

Why not just write `malloc(32 * 1024 * 1024)` once? Look at lines 5–18 of [exhaust_memory.c](file:///home/avinash/Code/trishanku/packages/runtime/tests/exhaust_memory.c):

```c
// Lines 5–16
int main(int argc, char* argv[]) {
    int target_mb = (argc > 1) ? atoi(argv[1]) : 64;
    for (int i = 1; i <= target_mb; ++i) {
        void* p = malloc(1024 * 1024);
        if (!p) { return 1; }
        memset(p, 0xAA, 1024 * 1024); // Dirty the page to trigger physical allocation
        printf("[exhaust_memory] Allocated and touched %d MB\n", i);
    }
```

* **Why `memset()` is the magic line**: Linux uses **lazy / optimistic allocation**. Calling `malloc(32 MB)` alone only reserves imaginary *virtual address* numbers without touching real RAM, so cgroups wouldn't stop it! Writing `0xAA` to every byte forces a real hardware **page fault** per 4 KB page, compelling Linux to map physical RAM inside the cgroup until `memory.max` trips `SIGKILL` (`137`).
