#include <iostream>
#include <fstream>
#include <sstream>
#include <vector>
#include <string>
#include <cstring>
#include <cstdint>
#include <filesystem>
#include <chrono>
#include <unistd.h>
#include <sched.h>
#include <fcntl.h>
#include <sys/wait.h>
#include <sys/mount.h>
#include <sys/stat.h>
#include <sys/syscall.h>

// Stack size allocated for the cloned child process execution frame
constexpr size_t STACK_SIZE = 1024 * 1024; // 1 Megabyte

// Cgroups v2 Resource Limits
struct CgroupLimits {
    uint64_t memory_max_bytes = 256 * 1024 * 1024; // 256 MB default
    uint64_t pids_max = 64;                         // 64 max processes (fork-bomb guard)
    std::string cpu_max = "max 100000";             // 100% of 1 CPU core default
};

// Configuration passed to the container child process
struct ContainerConfig {
    std::string hostname = "trishanku-sandbox";
    std::string rootfs_path;
    int sync_pipe_read = -1;
    std::vector<std::string> command = {"/bin/sh"};
};

/**
 * Direct Linux syscall wrapper for pivot_root(2).
 * Note: glibc does not provide a direct function wrapper in <unistd.h>.
 */
static int sys_pivot_root(const char* new_root, const char* put_old) {
    return syscall(SYS_pivot_root, new_root, put_old);
}

/**
 * Phase 2: Filesystem Jailing via pivot_root.
 * Atomic sequence to switch from host root to the new container rootfs.
 */
static int jail_filesystem(const std::string& rootfs_path) {
    // Step 1: Bind-mount rootfs to itself (new_root must be a mount point)
    if (mount(rootfs_path.c_str(), rootfs_path.c_str(), "bind", MS_BIND | MS_REC, nullptr) != 0) {
        std::cerr << "[trishanku-jail] ERROR: bind-mount rootfs failed: " << std::strerror(errno) << std::endl;
        return -1;
    }

    // Step 2: Create temporary directory inside new rootfs to hold old host root
    std::string old_root = rootfs_path + "/.old_root";
    mkdir(old_root.c_str(), 0700);

    // Step 3: Swap root mounts
    if (sys_pivot_root(rootfs_path.c_str(), old_root.c_str()) != 0) {
        std::cerr << "[trishanku-jail] ERROR: pivot_root failed: " << std::strerror(errno) << std::endl;
        return -1;
    }

    // Step 4: Change working directory to new jailed root
    if (chdir("/") != 0) {
        std::cerr << "[trishanku-jail] ERROR: chdir('/') failed: " << std::strerror(errno) << std::endl;
        return -1;
    }

    // Step 5: Mount fresh isolated /proc filesystem
    if (mount("proc", "/proc", "proc", 0, nullptr) != 0) {
        std::cerr << "[trishanku-jail] ERROR: mount('/proc') failed: " << std::strerror(errno) << std::endl;
        return -1;
    }

    // Step 6: Detach and unmount old host root
    if (umount2("/.old_root", MNT_DETACH) != 0) {
        std::cerr << "[trishanku-jail] ERROR: umount2('/.old_root') failed: " << std::strerror(errno) << std::endl;
        return -1;
    }

    // Step 7: Delete temporary placeholder directory
    rmdir("/.old_root");

    return 0;
}

/**
 * Phase 3: Control Groups v2 Manager.
 * Handles dynamic leaf node creation, subtree controllers, and resource limits.
 */
class CgroupManager {
public:
    std::string cgroup_id;
    std::string cgroup_path;

    explicit CgroupManager(std::string id) : cgroup_id(std::move(id)) {
        cgroup_path = "/sys/fs/cgroup/trishanku/" + cgroup_id;
    }

    bool setup(const CgroupLimits& limits) {
        namespace fs = std::filesystem;
        std::error_code ec;

        // 1. Ensure parent /sys/fs/cgroup/trishanku exists
        fs::create_directories("/sys/fs/cgroup/trishanku", ec);

        // 2. Enable controllers in subtree_control for child nodes
        std::ofstream subtree("/sys/fs/cgroup/trishanku/cgroup.subtree_control");
        if (subtree.is_open()) {
            subtree << "+memory +cpu +pids";
            subtree.close();
        }

        // 3. Create container leaf cgroup directory
        if (!fs::create_directory(cgroup_path, ec) && ec) {
            std::cerr << "[trishanku-cgroup] ERROR: Failed to create cgroup: " << ec.message() << std::endl;
            return false;
        }

        // 4. Enforce memory.max and disable swap to prevent leak
        std::ofstream mem_file(cgroup_path + "/memory.max");
        if (mem_file.is_open()) {
            mem_file << limits.memory_max_bytes;
        }

        std::ofstream swap_file(cgroup_path + "/memory.swap.max");
        if (swap_file.is_open()) {
            swap_file << "0";
        }

        std::ofstream oom_group(cgroup_path + "/memory.oom.group");
        if (oom_group.is_open()) {
            oom_group << "1";
        }

        // 5. Enforce pids.max (fork-bomb guard)
        std::ofstream pids_file(cgroup_path + "/pids.max");
        if (pids_file.is_open()) {
            pids_file << limits.pids_max;
        }

        // 6. Enforce cpu.max
        std::ofstream cpu_file(cgroup_path + "/cpu.max");
        if (cpu_file.is_open()) {
            cpu_file << limits.cpu_max;
        }

        return true;
    }

    bool add_process(pid_t pid) {
        std::ofstream procs(cgroup_path + "/cgroup.procs");
        if (!procs.is_open()) {
            std::cerr << "[trishanku-cgroup] ERROR: Cannot open " << cgroup_path << "/cgroup.procs" << std::endl;
            return false;
        }
        procs << pid;
        return procs.good();
    }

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
};

/**
 * Child process entrypoint invoked by the Linux kernel via clone().
 * Runs inside the newly created namespaces (PID, UTS, Mount).
 */
int container_entrypoint(void* arg) {
    auto* config = static_cast<ContainerConfig*>(arg);

    // 1. Wait for Parent to configure Cgroups v2 and write PID to cgroup.procs
    char sync_byte = 0;
    if (read(config->sync_pipe_read, &sync_byte, 1) != 1) {
        std::cerr << "[trishanku-child] ERROR: Synchronization pipe failed: " << std::strerror(errno) << std::endl;
        return 1;
    }
    close(config->sync_pipe_read);

    // 2. Hostname Isolation (CLONE_NEWUTS)
    if (sethostname(config->hostname.c_str(), config->hostname.length()) != 0) {
        std::cerr << "[trishanku-child] ERROR: sethostname failed: " << std::strerror(errno) << std::endl;
        return 1;
    }

    // 3. Mount Propagation Isolation (CLONE_NEWNS)
    if (mount(nullptr, "/", nullptr, MS_REC | MS_PRIVATE, nullptr) != 0) {
        std::cerr << "[trishanku-child] ERROR: mount(MS_PRIVATE) failed: " << std::strerror(errno) << std::endl;
        return 1;
    }

    // 4. Filesystem Jailing (pivot_root)
    if (!config->rootfs_path.empty()) {
        if (jail_filesystem(config->rootfs_path) != 0) {
            std::cerr << "[trishanku-child] ERROR: Failed to jail filesystem via pivot_root" << std::endl;
            return 1;
        }
    }

    // 5. Clean Environment Variables for the Jailed Container
    // Crucial: Arch Linux host has PATH=/usr/bin (where /bin is a symlink).
    // In Alpine Linux rootfs, binaries live in /bin and /sbin! We must ensure
    // PATH includes /bin:/usr/bin:/sbin:/usr/sbin so commands like 'ls' or 'uname' resolve!
    setenv("PATH", "/bin:/usr/bin:/sbin:/usr/sbin", 1);
    setenv("HOME", "/root", 1);
    setenv("USER", "root", 1);
    setenv("TERM", "xterm-256color", 1);

    // Diagnostic information from inside the container
    std::cout << "========================================================\n"
              << " 🔱 [TRISHANKU CONTAINER SANDBOX INITIALIZED]\n"
              << " Inside Container PID : " << getpid() << " (Expected: 1)\n"
              << " Hostname             : " << config->hostname << "\n"
              << " Root Filesystem      : Jailed (Alpine Linux)\n"
              << " Command              : " << config->command[0] << "\n"
              << "========================================================" << std::endl;

    // Convert command arguments for execvp
    std::vector<char*> argv;
    argv.reserve(config->command.size() + 1);
    for (const auto& arg_str : config->command) {
        argv.push_back(const_cast<char*>(arg_str.c_str()));
    }
    argv.push_back(nullptr);

    // Replace process image with the isolated binary inside Alpine rootfs
    execvp(argv[0], argv.data());

    std::cerr << "[trishanku-child] ERROR: execvp failed to execute '" << argv[0] 
              << "': " << std::strerror(errno) << std::endl;
    return 1;
}

/**
 * Helper to discover the absolute path of the unpacked Alpine rootfs directory.
 */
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

/**
 * Parse human memory strings like "64M", "256M", "1G" into bytes.
 */
static uint64_t parse_memory_string(const std::string& str) {
    if (str.empty()) return 256 * 1024 * 1024;
    char unit = str.back();
    uint64_t multiplier = 1;
    std::string num_part = str;

    if (unit == 'M' || unit == 'm') {
        multiplier = 1024 * 1024;
        num_part = str.substr(0, str.length() - 1);
    } else if (unit == 'G' || unit == 'g') {
        multiplier = 1024 * 1024 * 1024;
        num_part = str.substr(0, str.length() - 1);
    } else if (unit == 'K' || unit == 'k') {
        multiplier = 1024;
        num_part = str.substr(0, str.length() - 1);
    }

    try {
        return std::stoull(num_part) * multiplier;
    } catch (...) {
        return 256 * 1024 * 1024;
    }
}

int main(int argc, char* argv[]) {
    if (geteuid() != 0) {
        std::cerr << "[trishanku] ERROR: Trishanku requires root privileges.\n"
                  << "Please run with: sudo " << argv[0] << std::endl;
        return 1;
    }

    ContainerConfig config;
    CgroupLimits limits;
    config.rootfs_path = discover_rootfs(argv[0]);

    if (config.rootfs_path.empty()) {
        std::cerr << "[trishanku] ERROR: Alpine rootfs not found!\n"
                  << "Please run: make rootfs (or ./packages/runtime/scripts/fetch-rootfs.sh)" << std::endl;
        return 1;
    }

    // Simple CLI argument parsing
    std::vector<std::string> target_cmd;
    for (int i = 1; i < argc; ++i) {
        std::string arg = argv[i];
        if (arg == "--memory" || arg == "-m") {
            if (i + 1 < argc) {
                limits.memory_max_bytes = parse_memory_string(argv[++i]);
            }
        } else if (arg == "--pids") {
            if (i + 1 < argc) {
                limits.pids_max = std::stoull(argv[++i]);
            }
        } else if (arg == "--cpu") {
            if (i + 1 < argc) {
                limits.cpu_max = argv[++i];
            }
        } else {
            target_cmd.emplace_back(arg);
        }
    }

    if (!target_cmd.empty()) {
        config.command = target_cmd;
    }

    // Generate unique container ID based on timestamp
    auto now = std::chrono::system_clock::now().time_since_epoch();
    std::string container_id = "box-" + std::to_string(std::chrono::duration_cast<std::chrono::milliseconds>(now).count());
    CgroupManager cgroup(container_id);

    std::cout << "[trishanku-parent] Initializing Trishanku Runtime Engine..." << std::endl;
    std::cout << "[trishanku-parent] Host PID          : " << getpid() << std::endl;
    std::cout << "[trishanku-parent] Container ID      : " << container_id << std::endl;
    std::cout << "[trishanku-parent] Memory Limit      : " << (limits.memory_max_bytes / (1024 * 1024)) << " MB" << std::endl;
    std::cout << "[trishanku-parent] Max Processes     : " << limits.pids_max << std::endl;
    std::cout << "[trishanku-parent] Using RootFS      : " << config.rootfs_path << std::endl;

    // Create synchronization pipe so child waits for cgroups assignment
    int sync_pipe[2];
    if (pipe2(sync_pipe, O_CLOEXEC) != 0) {
        std::cerr << "[trishanku-parent] ERROR: pipe2 failed: " << std::strerror(errno) << std::endl;
        return 1;
    }
    config.sync_pipe_read = sync_pipe[0];

    // Allocate 1MB child stack (downward-growing on x86_64)
    std::vector<char> stack(STACK_SIZE);
    void* stack_top = stack.data() + STACK_SIZE;
    uintptr_t stack_aligned = reinterpret_cast<uintptr_t>(stack_top) & ~static_cast<uintptr_t>(0xF);
    void* aligned_stack_top = reinterpret_cast<void*>(stack_aligned);

    int clone_flags = CLONE_NEWPID | CLONE_NEWUTS | CLONE_NEWNS | SIGCHLD;
    pid_t child_pid = clone(container_entrypoint, aligned_stack_top, clone_flags, &config);

    if (child_pid < 0) {
        std::cerr << "[trishanku-parent] ERROR: clone() failed: " << std::strerror(errno) << std::endl;
        close(sync_pipe[0]);
        close(sync_pipe[1]);
        return 1;
    }

    close(sync_pipe[0]); // Parent closes read end

    std::cout << "[trishanku-parent] Child spawned with Host PID: " << child_pid << std::endl;

    // Phase 3: Setup Cgroup and attach child process before it runs execvp
    if (!cgroup.setup(limits) || !cgroup.add_process(child_pid)) {
        std::cerr << "[trishanku-parent] ERROR: Failed to configure cgroup!" << std::endl;
    } else {
        std::cout << "[trishanku-parent] Attached Host PID " << child_pid 
                  << " to Cgroup: " << cgroup.cgroup_path << std::endl;
    }

    // Signal child to proceed
    char go_signal = 1;
    if (write(sync_pipe[1], &go_signal, 1) != 1) {
        std::cerr << "[trishanku-parent] ERROR: Failed to write to sync pipe" << std::endl;
    }
    close(sync_pipe[1]);

    std::cout << "[trishanku-parent] Waiting for container process to finish..." << std::endl;

    int status = 0;
    if (waitpid(child_pid, &status, 0) == -1) {
        std::cerr << "[trishanku-parent] ERROR: waitpid() failed: " << std::strerror(errno) << std::endl;
        cgroup.cleanup();
        return 1;
    }

    // Inspect termination status & check for OOM Kill
    bool was_oom_killed = cgroup.check_oom_killed();
    cgroup.cleanup(); // Clean up /sys/fs/cgroup/trishanku/<id>

    if (was_oom_killed) {
        std::cerr << "\n🚨 [TRISHANKU OOM KILLER]: Container exceeded memory.max ("
                  << (limits.memory_max_bytes / (1024 * 1024)) << " MB)! Process terminated by Linux kernel." << std::endl;
        return 137; // Standard Linux OOM exit status: 128 + 9 (SIGKILL)
    }

    if (WIFEXITED(status)) {
        int exit_code = WEXITSTATUS(status);
        std::cout << "[trishanku-parent] Container exited normally with status code: " << exit_code << std::endl;
        return exit_code;
    } else if (WIFSIGNALED(status)) {
        int term_sig = WTERMSIG(status);
        std::cout << "[trishanku-parent] Container terminated by signal: " << term_sig 
                  << " (" << strsignal(term_sig) << ")" << std::endl;
        return 128 + term_sig;
    }

    return 0;
}
