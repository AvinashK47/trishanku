export interface BootStage {
  id: string;
  shortLabel: string;
  title: string;
  syscall: string;
  fileRef: string;
  summary: string;
  whyItMatters: string;
  hostState: { label: string; value: string; highlight?: boolean }[];
  childState: { label: string; value: string; highlight?: boolean }[];
  codeSnippet: string;
}

export interface SimulationStep {
  stageIndex: number; // 0..4
  stageName: string;
  note: string;
  allocatedMb: number;
  hostPid: number;
  childHostPid: number;
  sandboxPid: string;
  hostname: string;
  rootState: string;
  logLines: { kind: "parent" | "banner" | "stdout" | "oom"; text: string }[];
  statusAfter: "running" | "exited" | "oom_killed" | "failed";
  exitCode: number | null;
}

export interface ScenarioPreset {
  id: string;
  title: string;
  badge: string;
  command: string;
  memoryLimit: string;
  pidsLimit: number;
  isOomScenario?: boolean;
  takeaway: string;
  simulationSteps: SimulationStep[];
}

export interface ContainerRecord {
  id: string;
  command: string[];
  memoryLimit: string;
  pidsLimit: number;
  status: "running" | "exited" | "oom_killed" | "failed";
  exitCode: number | null;
  startedAt: string;
  finishedAt: string | null;
  logs: string[];
  source?: "daemon" | "simulator";
  allocatedMb?: number;
  activeStageIndex?: number;
  stageNote?: string;
}

export const BOOT_STAGES: BootStage[] = [
  {
    id: "sync-pipe",
    shortLabel: "1. Pause at door",
    title: "Hold the new process before it runs",
    syscall: "pipe2(O_CLOEXEC)",
    fileRef: "main.cpp:361-366",
    summary:
      "First, Trishanku verifies Alpine 3.20 is unpacked on disk and opens a one-way walkie-talkie pipe. The new child process waits here until all fences are locked.",
    whyItMatters:
      "You finish childproofing the room and locking the safety gate before letting someone step inside.",
    hostState: [
      { label: "Real PC OS", value: "Arch Linux 7.2" },
      { label: "Walkie-talkie", value: "pipe2[0..1] open", highlight: true },
      { label: "Alpine check", value: "etc/os-release OK" },
      { label: "Sandbox state", value: "Not started yet" },
    ],
    childState: [
      { label: "PID inside", value: "-" },
      { label: "Machine name", value: "-" },
      { label: "Visible drive", value: "-" },
      { label: "Starting gate", value: "Waits on pipe read" },
    ],
    codeSnippet: `// Open a parent-to-child pause signal before starting
int sync_pipe[2];
pipe2(sync_pipe, O_CLOEXEC);
config.sync_pipe_read = sync_pipe[0];
// Confirm the unpacked Alpine folder is present
if (fs::exists(path / "etc" / "os-release", ec))
  return fs::canonical(path, ec).string();`,
  },
  {
    id: "clone-ns",
    shortLabel: "2. Private bubble",
    title: "Start a child in its own private bubble",
    syscall: "clone(NEWPID|NEWUTS|NEWNS)",
    fileRef: "main.cpp:369-375",
    summary:
      "The parent hands Linux 1 MB of stack memory and calls clone(). Linux drops the child inside private PID, hostname, and mount rooms, then pauses it on the pipe.",
    whyItMatters:
      "Like The Truman Show: the app believes it is PID 1 alone on the PC while 200+ host apps run outside.",
    hostState: [
      { label: "Parent PID", value: "427574" },
      { label: "Child host PID", value: "427575", highlight: true },
      { label: "Blinders on", value: "pid · uts · mount" },
      { label: "Status", value: "Paused at starting line" },
    ],
    childState: [
      { label: "App's own PID", value: "1 (thinks it's alone)", highlight: true },
      { label: "Hostname", value: "trishanku-sandbox" },
      { label: "Mount copies", value: "MS_REC | MS_PRIVATE" },
      { label: "Stack frame", value: "1 MB (16-byte aligned)" },
    ],
    codeSnippet: `// Create private PID, hostname, and mount tables at once
int flags = CLONE_NEWPID | CLONE_NEWUTS | CLONE_NEWNS | SIGCHLD;
pid_t child = clone(container_entrypoint, aligned_stack, flags, &config);
// Child waits right here until limits are locked
read(config->sync_pipe_read, &sync_byte, 1);`,
  },
  {
    id: "cgroups-v2",
    shortLabel: "3. Hardware budget",
    title: "Lock RAM, swap, and process caps first",
    syscall: "cgroup.procs",
    fileRef: "main.cpp:102-161",
    summary:
      "While the child waits, the parent creates a budget folder in Linux cgroups, writes hard caps for RAM, swap=0, and max 64 processes, then signals the pipe to begin.",
    whyItMatters:
      "Turning swap to zero stops greedy apps from overflowing onto your SSD so memory fences bite on time.",
    hostState: [
      { label: "Budget folder", value: "/sys/fs/cgroup/trishanku/box" },
      { label: "RAM ceiling", value: "16 MB - 256 MB", highlight: true },
      { label: "Disk swap cap", value: "0 (Strict RAM only)", highlight: true },
      { label: "Fork limit", value: "64 processes max" },
    ],
    childState: [
      { label: "Gate signal", value: "Unlocked by parent byte" },
      { label: "CPU share", value: "max 100000" },
      { label: "OOM rule", value: "Kill whole group on breach" },
      { label: "Accounting", value: "Active in kernel" },
    ],
    codeSnippet: `// Write hard limits, attach child PID, then release the gate
ofstream(cgroup_path + "/memory.max") << bytes;
ofstream(cgroup_path + "/memory.swap.max") << "0";
ofstream(cgroup_path + "/pids.max") << pids_max;
ofstream(cgroup_path + "/cgroup.procs") << child_pid;
write(sync_pipe[1], &go_signal, 1);`,
  },
  {
    id: "pivot-root",
    shortLabel: "4. Swap the disk",
    title: "Swap your Arch drive for an 8 MB Alpine folder",
    syscall: "SYS_pivot_root",
    fileRef: "main.cpp:48-87",
    summary:
      "The child turns the Alpine folder into its entire `/` drive, mounts a tiny process list (`/proc`), unmounts the real host computer (`umount2`), and fixes `PATH`.",
    whyItMatters:
      "Unlike chroot, umount2 leaves zero secret doors back to your host /home files or SSH keys.",
    hostState: [
      { label: "Host /home", value: "Detached & invisible" },
      { label: "Mount leaks", value: "None (MS_PRIVATE)" },
      { label: "Old root", value: "umount2(MNT_DETACH)", highlight: true },
      { label: "Host apps", value: "210+ untouched" },
    ],
    childState: [
      { label: "Visible `/`", value: "Alpine 3.20 (8.1 MB)", highlight: true },
      { label: "`ps` process list", value: "Fresh /proc (PID 1 only)" },
      { label: "Command PATH", value: "/bin:/usr/bin:/sbin" },
      { label: "Old host dir", value: "Removed (rmdir)" },
    ],
    codeSnippet: `// Swap root folder without copying a single file
mount(rootfs, rootfs, "bind", MS_BIND | MS_REC, nullptr);
syscall(SYS_pivot_root, rootfs, old_root); chdir("/");
mount("proc", "/proc", "proc", 0, nullptr);
umount2("/.old_root", MNT_DETACH); rmdir("/.old_root");
setenv("PATH", "/bin:/usr/bin:/sbin:/usr/sbin", 1);`,
  },
  {
    id: "exec-oom",
    shortLabel: "5. Run or OOM kill",
    title: "Run the payload — or stop it if over budget",
    syscall: "execvp + waitpid",
    fileRef: "main.cpp:250-433",
    summary:
      "execvp replaces the waiting child with your shell command. When it ends, the parent checks kernel events: clean runs exit 0, while RAM breaches terminate with exit 137.",
    whyItMatters:
      "Exit 137 equals 128 + 9 (SIGKILL) — instant proof the Linux kernel enforced the container RAM limit.",
    hostState: [
      { label: "Parent wait", value: "waitpid() collects result" },
      { label: "Breach log", value: "Checks memory.events", highlight: true },
      { label: "Teardown", value: "Deletes cgroup folder" },
      { label: "WebSocket UI", value: "Pushes exit status" },
    ],
    childState: [
      { label: "Running app", value: "/bin/sh -c command" },
      { label: "Under RAM cap", value: "Clean exit (0)" },
      { label: "Over RAM cap", value: "Killed -> Exit 137", highlight: true },
      { label: "Missing PATH", value: "Exit 127 (prevented)" },
    ],
    codeSnippet: `// Transform child into target app, then wait and check for OOM
execvp(argv[0], argv.data());
bool oom = cgroup.check_oom_killed();
cgroup.cleanup();
if (oom) return 137; // 128 + SIGKILL (9)
return WIFEXITED(status) ? WEXITSTATUS(status) : 128 + WTERMSIG(status);`,
  },
];

function makeBaseSteps(
  command: string,
  memoryLimit: string,
  capMb: number
): SimulationStep[] {
  const cgroupDir = `/sys/fs/cgroup/trishanku/box-sim`;
  return [
    {
      stageIndex: 0,
      stageName: "1. pipe2 sync",
      note: "Step 1: Parent finds Alpine 3.20 and opens the pause gate (sync pipe).",
      allocatedMb: 1,
      hostPid: 444401,
      childHostPid: 0,
      sandboxPid: "-",
      hostname: "arch-host",
      rootState: "Host Arch /",
      statusAfter: "running",
      exitCode: null,
      logLines: [
        { kind: "parent", text: "[trishanku-parent] Initializing Trishanku Runtime Engine..." },
        { kind: "parent", text: "[trishanku-parent] Host PID          : 444401" },
        { kind: "parent", text: `[trishanku-parent] Memory Limit      : ${capMb} MB` },
        { kind: "parent", text: "[trishanku-parent] Using RootFS      : packages/runtime/rootfs" },
      ],
    },
    {
      stageIndex: 1,
      stageName: "2. clone() namespaces",
      note: "Step 2: Linux clones child inside private ID & hostname rooms; child waits on pipe.",
      allocatedMb: 2,
      hostPid: 444401,
      childHostPid: 444402,
      sandboxPid: "1",
      hostname: "trishanku-sandbox",
      rootState: "Host Arch / (paused)",
      statusAfter: "running",
      exitCode: null,
      logLines: [
        { kind: "parent", text: "[trishanku-parent] Child spawned with Host PID: 444402" },
      ],
    },
    {
      stageIndex: 2,
      stageName: "3. cgroups v2",
      note: `Step 3: Parent locks memory=${memoryLimit}, swap=0, pids=64, attaches child PID, and opens the gate.`,
      allocatedMb: 2,
      hostPid: 444401,
      childHostPid: 444402,
      sandboxPid: "1",
      hostname: "trishanku-sandbox",
      rootState: "Sync pipe unblocked",
      statusAfter: "running",
      exitCode: null,
      logLines: [
        { kind: "parent", text: `[trishanku-parent] Attached Host PID 444402 to Cgroup: ${cgroupDir}` },
        { kind: "parent", text: "[trishanku-parent] Waiting for container process to finish..." },
      ],
    },
    {
      stageIndex: 3,
      stageName: "4. pivot_root(2)",
      note: "Step 4: Child swaps / to Alpine 3.20, mounts fresh /proc, and cuts off host disk.",
      allocatedMb: 3,
      hostPid: 444401,
      childHostPid: 444402,
      sandboxPid: "1",
      hostname: "trishanku-sandbox",
      rootState: "Jailed Alpine 3.20 /",
      statusAfter: "running",
      exitCode: null,
      logLines: [
        {
          kind: "banner",
          text:
            "========================================================\n" +
            " 🔱 [TRISHANKU CONTAINER SANDBOX INITIALIZED]\n" +
            " Inside Container PID : 1 (Expected: 1)\n" +
            " Hostname             : trishanku-sandbox\n" +
            " Root Filesystem      : Jailed (Alpine Linux)\n" +
            ` Command              : ${command}\n` +
            "========================================================",
        },
      ],
    },
  ];
}

export const SCENARIO_PRESETS: ScenarioPreset[] = [
  {
    id: "os-release",
    title: "Alpine RootFS Proof",
    badge: "pivot_root",
    command: "cat /etc/os-release",
    memoryLimit: "64M",
    pidsLimit: 64,
    takeaway:
      "Host OS is Arch Linux, yet reading /etc/os-release inside the sandbox prints Alpine Linux v3.20 because pivot_root swapped the mount tree.",
    simulationSteps: [
      ...makeBaseSteps("/bin/sh", "64M", 64),
      {
        stageIndex: 4,
        stageName: "5. execvp -> exit 0",
        note: "Container prints Alpine /etc/os-release and exits cleanly.",
        allocatedMb: 3,
        hostPid: 444401,
        childHostPid: 444402,
        sandboxPid: "1",
        hostname: "trishanku-sandbox",
        rootState: "Jailed Alpine 3.20 /",
        statusAfter: "exited",
        exitCode: 0,
        logLines: [
          {
            kind: "stdout",
            text:
              'NAME="Alpine Linux"\n' +
              'ID=alpine\n' +
              'VERSION_ID=3.20.0\n' +
              'PRETTY_NAME="Alpine Linux v3.20"\n' +
              'HOME_URL="https://alpinelinux.org/"',
          },
          { kind: "parent", text: "[trishanku-parent] Container exited normally with status code: 0" },
        ],
      },
    ],
  },
  {
    id: "ps-pid1",
    title: "Process Namespace",
    badge: "CLONE_NEWPID",
    command: "ps aux",
    memoryLimit: "64M",
    pidsLimit: 64,
    takeaway:
      "Remounting /proc inside CLONE_NEWPID hides all 200+ host processes. Inside the sandbox, /bin/sh runs as PID 1.",
    simulationSteps: [
      ...makeBaseSteps("/bin/sh", "64M", 64),
      {
        stageIndex: 4,
        stageName: "5. execvp -> exit 0",
        note: "BusyBox ps queries isolated /proc showing only PID 1 and ps itself.",
        allocatedMb: 4,
        hostPid: 444401,
        childHostPid: 444402,
        sandboxPid: "1",
        hostname: "trishanku-sandbox",
        rootState: "Jailed Alpine 3.20 /",
        statusAfter: "exited",
        exitCode: 0,
        logLines: [
          {
            kind: "stdout",
            text:
              "PID   USER     TIME  COMMAND\n" +
              "    1 root      0:00 /bin/sh -c ps aux\n" +
              "    2 root      0:00 ps aux",
          },
          { kind: "parent", text: "[trishanku-parent] Container exited normally with status code: 0" },
        ],
      },
    ],
  },
  {
    id: "ls-root",
    title: "Root Directory Jail",
    badge: "umount2",
    command: "ls -la /",
    memoryLimit: "64M",
    pidsLimit: 64,
    takeaway:
      "After umount2('/.old_root', MNT_DETACH) and rmdir('/.old_root'), zero host files or /home directories exist inside the sandbox.",
    simulationSteps: [
      ...makeBaseSteps("/bin/sh", "64M", 64),
      {
        stageIndex: 4,
        stageName: "5. execvp -> exit 0",
        note: "Directory listing contains only the unpacked 8.1 MB Alpine rootfs tree.",
        allocatedMb: 3,
        hostPid: 444401,
        childHostPid: 444402,
        sandboxPid: "1",
        hostname: "trishanku-sandbox",
        rootState: "Jailed Alpine 3.20 /",
        statusAfter: "exited",
        exitCode: 0,
        logLines: [
          {
            kind: "stdout",
            text:
              "total 68\n" +
              "drwxr-xr-x    1 root     root          4096 bin\n" +
              "drwxr-xr-x    1 root     root          4096 dev\n" +
              "drwxr-xr-x    1 root     root          4096 etc\n" +
              "drwxr-xr-x    1 root     root          4096 home\n" +
              "dr-xr-xr-x  412 root     root             0 proc\n" +
              "drwxr-xr-x    1 root     root          4096 root\n" +
              "drwxr-xr-x    1 root     root          4096 sbin\n" +
              "drwxr-xr-x    1 root     root          4096 usr\n" +
              "drwxr-xr-x    1 root     root          4096 var",
          },
          { kind: "parent", text: "[trishanku-parent] Container exited normally with status code: 0" },
        ],
      },
    ],
  },
  {
    id: "mem-safe",
    title: "Compliant Workload",
    badge: "32M cap",
    command: "/bin/exhaust_memory 16",
    memoryLimit: "32M",
    pidsLimit: 64,
    takeaway:
      "exhaust_memory faults 16 MB of dirty physical pages via memset(). Because 16 MB stays under memory.max=32M, the workload finishes with exit 0.",
    simulationSteps: [
      ...makeBaseSteps("/bin/sh", "32M", 32),
      {
        stageIndex: 4,
        stageName: "5. execvp -> exit 0",
        note: "16 MB touched inside 32 MB cgroup ceiling; parent exits 0.",
        allocatedMb: 18,
        hostPid: 444401,
        childHostPid: 444402,
        sandboxPid: "1",
        hostname: "trishanku-sandbox",
        rootState: "Jailed Alpine 3.20 /",
        statusAfter: "exited",
        exitCode: 0,
        logLines: [
          {
            kind: "stdout",
            text:
              "[exhaust_memory] Allocating 16 MB (touching each page)...\n" +
              "[exhaust_memory] Allocated and touched 4 MB\n" +
              "[exhaust_memory] Allocated and touched 8 MB\n" +
              "[exhaust_memory] Allocated and touched 12 MB\n" +
              "[exhaust_memory] Allocated and touched 16 MB\n" +
              "[exhaust_memory] Successfully allocated all 16 MB!",
          },
          { kind: "parent", text: "[trishanku-parent] Container exited normally with status code: 0" },
        ],
      },
    ],
  },
  {
    id: "oom-kill",
    title: "Trigger OOM Killer",
    badge: "SIGKILL 137",
    command: "/bin/exhaust_memory 32",
    memoryLimit: "16M",
    pidsLimit: 64,
    isOomScenario: true,
    takeaway:
      "With memory.swap.max=0, crossing 16 MB causes a page fault that triggers the Linux kernel OOM killer, reaping the container with exit 137.",
    simulationSteps: [
      ...makeBaseSteps("/bin/sh", "16M", 16),
      {
        stageIndex: 4,
        stageName: "5. OOM SIGKILL 137",
        note: "Child exceeds 16 MB; kernel increments oom_kill in memory.events and sends SIGKILL.",
        allocatedMb: 16,
        hostPid: 444401,
        childHostPid: 444402,
        sandboxPid: "1",
        hostname: "trishanku-sandbox",
        rootState: "Jailed Alpine 3.20 /",
        statusAfter: "oom_killed",
        exitCode: 137,
        logLines: [
          {
            kind: "stdout",
            text:
              "[exhaust_memory] Allocating 32 MB (touching each page)...\n" +
              "[exhaust_memory] Allocated and touched 1 MB\n" +
              "[exhaust_memory] Allocated and touched 8 MB\n" +
              "[exhaust_memory] Allocated and touched 14 MB\n" +
              "[exhaust_memory] Allocated and touched 15 MB",
          },
          {
            kind: "oom",
            text: "🚨 [TRISHANKU OOM KILLER]: Container exceeded memory.max (16 MB)! Process terminated by Linux kernel. (exit 137)",
          },
        ],
      },
    ],
  },
  {
    id: "df-disk",
    title: "Superblock & df -h",
    badge: "statvfs()",
    command: "df -h",
    memoryLimit: "64M",
    pidsLimit: 64,
    takeaway:
      "df -h calls statvfs('/'), reporting the underlying host NVMe capacity because bind-mounts share the partition superblock even when host files are blocked.",
    simulationSteps: [
      ...makeBaseSteps("/bin/sh", "64M", 64),
      {
        stageIndex: 4,
        stageName: "5. execvp -> exit 0",
        note: "statvfs('/') returns block counts from the underlying ext4/btrfs filesystem.",
        allocatedMb: 3,
        hostPid: 444401,
        childHostPid: 444402,
        sandboxPid: "1",
        hostname: "trishanku-sandbox",
        rootState: "Jailed Alpine 3.20 /",
        statusAfter: "exited",
        exitCode: 0,
        logLines: [
          {
            kind: "stdout",
            text:
              "Filesystem                Size      Used Available Use% Mounted on\n" +
              "/dev/nvme0n1p2          467.8G    348.8G     95.3G  78% /",
          },
          { kind: "parent", text: "[trishanku-parent] Container exited normally with status code: 0" },
        ],
      },
    ],
  },
];

export function parseMemoryMb(mem: string): number {
  const num = parseInt(mem, 10);
  if (Number.isNaN(num)) return 64;
  if (mem.toUpperCase().endsWith("G")) return num * 1024;
  return num;
}

export function buildCustomSimulation(
  rawCommand: string,
  memoryLimit: string
): SimulationStep[] {
  const cmd = rawCommand.trim();
  const matched = SCENARIO_PRESETS.find((p) => p.command === cmd);
  if (matched) {
    const cap = parseMemoryMb(memoryLimit);
    if (matched.id === "mem-safe" || matched.id === "oom-kill") {
      const targetMb = matched.id === "mem-safe" ? 16 : 32;
      if (targetMb >= cap) {
        return [
          ...makeBaseSteps("/bin/sh", memoryLimit, cap),
          {
            stageIndex: 4,
            stageName: "5. OOM SIGKILL 137",
            note: `Requested ${targetMb} MB exceeds ${memoryLimit} ceiling; kernel fires SIGKILL.`,
            allocatedMb: cap,
            hostPid: 444401,
            childHostPid: 444402,
            sandboxPid: "1",
            hostname: "trishanku-sandbox",
            rootState: "Jailed Alpine 3.20 /",
            statusAfter: "oom_killed",
            exitCode: 137,
            logLines: [
              {
                kind: "stdout",
                text: `[exhaust_memory] Allocating ${targetMb} MB...\n[exhaust_memory] Allocated and touched ${Math.max(1, cap - 1)} MB`,
              },
              {
                kind: "oom",
                text: `🚨 [TRISHANKU OOM KILLER]: Container exceeded memory.max (${cap} MB)! Process terminated by Linux kernel. (exit 137)`,
              },
            ],
          },
        ];
      }
    }
    return matched.simulationSteps;
  }

  const cap = parseMemoryMb(memoryLimit);
  const exhaustMatch = cmd.match(/exhaust_memory\s+(\d+)/);
  if (exhaustMatch) {
    const target = Number(exhaustMatch[1]);
    const isOom = target >= cap;
    return [
      ...makeBaseSteps("/bin/sh", memoryLimit, cap),
      {
        stageIndex: 4,
        stageName: isOom ? "5. OOM SIGKILL 137" : "5. execvp -> exit 0",
        note: isOom
          ? `Allocated pages hit ${cap} MB memory.max; OOM killer terminated process.`
          : `Allocated ${target} MB cleanly inside ${cap} MB cgroup cap.`,
        allocatedMb: isOom ? cap : target + 2,
        hostPid: 444401,
        childHostPid: 444402,
        sandboxPid: "1",
        hostname: "trishanku-sandbox",
        rootState: "Jailed Alpine 3.20 /",
        statusAfter: isOom ? "oom_killed" : "exited",
        exitCode: isOom ? 137 : 0,
        logLines: [
          {
            kind: "stdout",
            text: `[exhaust_memory] Allocating ${target} MB (touching each page)...`,
          },
          isOom
            ? {
                kind: "oom",
                text: `🚨 [TRISHANKU OOM KILLER]: Container exceeded memory.max (${cap} MB)! Process terminated by Linux kernel. (exit 137)`,
              }
            : {
                kind: "stdout",
                text: `[exhaust_memory] Successfully allocated all ${target} MB!`,
              },
          ...(!isOom
            ? [
                {
                  kind: "parent" as const,
                  text: "[trishanku-parent] Container exited normally with status code: 0",
                },
              ]
            : []),
        ],
      },
    ];
  }

  let outputText = `trishanku-sandbox:/# ${cmd}\n(simulated Alpine ash output for "${cmd}")`;
  let exitCode = 0;

  if (cmd === "uname -n" || cmd === "hostname") {
    outputText = "trishanku-sandbox";
  } else if (cmd === "uname -a" || cmd === "uname") {
    outputText = "Linux trishanku-sandbox 7.2.9-arch1-1 #1 SMP x86_64 Linux";
  } else if (cmd === "id" || cmd === "whoami") {
    outputText = cmd === "whoami" ? "root" : "uid=0(root) gid=0(root) groups=0(root)";
  } else if (cmd === "echo $$") {
    outputText = "1";
  } else if (cmd === "pwd") {
    outputText = "/";
  } else if (cmd.startsWith("lsblk")) {
    outputText = `/bin/sh: ${cmd.split(" ")[0]}: not found`;
    exitCode = 127;
  }

  return [
    ...makeBaseSteps("/bin/sh", memoryLimit, cap),
    {
      stageIndex: 4,
      stageName: exitCode === 0 ? "5. execvp -> exit 0" : `5. exit ${exitCode}`,
      note:
        exitCode === 0
          ? `Command "${cmd}" finished cleanly inside jailed Alpine shell.`
          : `BusyBox ash reported exit ${exitCode} for unknown utility.`,
      allocatedMb: 3,
      hostPid: 444401,
      childHostPid: 444402,
      sandboxPid: "1",
      hostname: "trishanku-sandbox",
      rootState: "Jailed Alpine 3.20 /",
      statusAfter: exitCode === 0 ? "exited" : "failed",
      exitCode,
      logLines: [
        { kind: "stdout", text: outputText },
        {
          kind: "parent",
          text: `[trishanku-parent] Container exited normally with status code: ${exitCode}`,
        },
      ],
    },
  ];
}
