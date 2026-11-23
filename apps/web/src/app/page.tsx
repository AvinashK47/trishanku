"use client";

import { useState, useEffect, useRef, useMemo } from "react";

interface ContainerRecord {
  id: string;
  command: string[];
  memoryLimit: string;
  pidsLimit: number;
  status: "running" | "exited" | "oom_killed" | "failed";
  exitCode: number | null;
  startedAt: string;
  finishedAt: string | null;
  logs: string[];
}

export default function TrishankuWorkbench() {
  const [containers, setContainers] = useState<ContainerRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [customCommand, setCustomCommand] = useState("ls -la /");
  const [memoryLimit, setMemoryLimit] = useState("64M");
  const [pidsLimit, setPidsLimit] = useState(64);
  const [isLaunching, setIsLaunching] = useState(false);
  const [activeTab, setActiveTab] = useState<"presets" | "custom">("presets");
  const [statusFilter, setStatusFilter] = useState<"all" | "running" | "exited" | "oom_killed">("all");
  const [logSearch, setLogSearch] = useState("");
  const [copyFeedback, setCopyFeedback] = useState(false);

  const socketRef = useRef<WebSocket | null>(null);
  const terminalEndRef = useRef<HTMLDivElement | null>(null);

  // Auto-scroll terminal on new log lines
  useEffect(() => {
    terminalEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [containers, selectedId]);

  // Connect to Bun WebSocket Daemon
  useEffect(() => {
    let ws: WebSocket;
    let reconnectTimer: ReturnType<typeof setTimeout>;

    function connect() {
      ws = new WebSocket("ws://localhost:8080/ws");
      socketRef.current = ws;

      ws.onopen = () => {
        setIsConnected(true);
      };

      ws.onmessage = (event) => {
        try {
          const { event: evt, data } = JSON.parse(event.data);
          if (evt === "container:list") {
            setContainers(data);
            if (data.length > 0 && !selectedId) {
              setSelectedId(data[0].id);
            }
          } else if (evt === "container:started") {
            setContainers((prev) => [data, ...prev.filter((c) => c.id !== data.id)]);
            setSelectedId(data.id);
            setIsLaunching(false);
          } else if (evt === "container:output") {
            const { id, chunk } = data;
            setContainers((prev) =>
              prev.map((c) =>
                c.id === id ? { ...c, logs: [...c.logs, chunk] } : c
              )
            );
          } else if (evt === "container:finished") {
            setContainers((prev) =>
              prev.map((c) => (c.id === data.id ? data : c))
            );
            setIsLaunching(false);
          }
        } catch (e) {
          console.error("[workbench-ws] Parse error", e);
        }
      };

      ws.onclose = () => {
        setIsConnected(false);
        reconnectTimer = setTimeout(connect, 2000);
      };

      ws.onerror = () => {
        setIsConnected(false);
      };
    }

    connect();

    return () => {
      clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, []);

  const handleLaunch = async (cmdString: string, mem?: string) => {
    const memToUse = mem || memoryLimit;
    setIsLaunching(true);
    try {
      const res = await fetch("http://localhost:8080/api/containers/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rawCommand: cmdString,
          memory: memToUse,
          pids: pidsLimit,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setSelectedId(data.id);
      }
    } catch (err) {
      console.error("[workbench] Launch error:", err);
      setIsLaunching(false);
    }
  };

  const selectedContainer = containers.find((c) => c.id === selectedId) || containers[0];

  const filteredContainers = useMemo(() => {
    if (statusFilter === "all") return containers;
    return containers.filter((c) => c.status === statusFilter);
  }, [containers, statusFilter]);

  const activeLogs = useMemo(() => {
    if (!selectedContainer) return [];
    if (!logSearch.trim()) return selectedContainer.logs;
    return selectedContainer.logs.filter((line) =>
      line.toLowerCase().includes(logSearch.toLowerCase())
    );
  }, [selectedContainer, logSearch]);

  const handleCopyLogs = () => {
    if (!selectedContainer) return;
    const fullText = selectedContainer.logs.join("");
    navigator.clipboard.writeText(fullText);
    setCopyFeedback(true);
    setTimeout(() => setCopyFeedback(false), 1800);
  };

  // Compute runtime duration in ms
  const getDuration = (c: ContainerRecord) => {
    if (!c.finishedAt) return "running...";
    const start = new Date(c.startedAt).getTime();
    const end = new Date(c.finishedAt).getTime();
    const diff = end - start;
    return diff < 1000 ? `${diff}ms` : `${(diff / 1000).toFixed(2)}s`;
  };

  return (
    <div className="flex flex-col min-h-screen bg-[#08090c] text-zinc-100 selection:bg-amber-500/20 selection:text-amber-300 font-sans">
      {/* Precision Instrument Top Rail */}
      <header className="border-b border-zinc-800/80 bg-[#0c0e14]/90 backdrop-blur-md px-6 py-3.5 flex items-center justify-between sticky top-0 z-40">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded border border-amber-500/30 bg-amber-500/10 flex items-center justify-center text-amber-400 font-bold text-sm shadow-[0_0_12px_rgba(245,158,11,0.15)]">
              🔱
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold tracking-tight text-white font-mono uppercase">
                  Trishanku
                </span>
                <span className="text-[10px] tracking-wider px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 font-mono border border-zinc-700/60">
                  KERNEL WORKBENCH
                </span>
              </div>
              <p className="text-[11px] text-zinc-500 font-mono">
                Bare-Metal Linux Runtime • C++20 • Namespaces • Cgroups v2
              </p>
            </div>
          </div>
        </div>

        {/* Machine Telemetry Gauges */}
        <div className="flex items-center gap-4">
          <div className="hidden md:flex items-center gap-3 text-[11px] font-mono text-zinc-400 border border-zinc-800/80 bg-zinc-900/60 px-3 py-1.5 rounded-md">
            <span className="flex items-center gap-1.5">
              <span className="text-zinc-500">HOST:</span>
              <span className="text-zinc-200">Linux 7.2 (Arch)</span>
            </span>
            <span className="text-zinc-700">|</span>
            <span className="flex items-center gap-1.5">
              <span className="text-zinc-500">JAIL:</span>
              <span className="text-zinc-200">Alpine 3.20 (pivot_root)</span>
            </span>
            <span className="text-zinc-700">|</span>
            <span className="flex items-center gap-1.5">
              <span className="text-zinc-500">CGROUP:</span>
              <span className="text-emerald-400">v2 unified</span>
            </span>
          </div>

          {/* Daemon Status Pill */}
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-md border text-xs font-mono bg-zinc-900/80 border-zinc-800">
            <span
              className={`h-2 w-2 rounded-full ${
                isConnected
                  ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)] animate-pulse"
                  : "bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.6)]"
              }`}
            />
            <span className={isConnected ? "text-emerald-400 font-medium" : "text-rose-400"}>
              {isConnected ? "DAEMON ACTIVE :8080" : "DAEMON OFFLINE"}
            </span>
          </div>
        </div>
      </header>

      {/* Main Workbench Grid */}
      <div className="flex-1 grid grid-cols-1 xl:grid-cols-12 gap-5 p-6 max-w-[1700px] w-full mx-auto">
        {/* Left Column (Cockpit): Scenarios & Dispatcher */}
        <div className="xl:col-span-4 flex flex-col gap-5">
          {/* Dispatcher Box */}
          <div className="rounded-lg border border-zinc-800/90 bg-[#0d0f15] p-5 shadow-lg flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3">
              <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 font-semibold flex items-center gap-2">
                <svg className="w-3.5 h-3.5 text-amber-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                </svg>
                Execution Dispatcher
              </span>

              {/* Mode Switcher */}
              <div className="flex items-center rounded-md bg-zinc-900 p-0.5 border border-zinc-800">
                <button
                  type="button"
                  onClick={() => setActiveTab("presets")}
                  className={`text-[11px] font-mono px-2.5 py-1 rounded transition ${
                    activeTab === "presets"
                      ? "bg-zinc-800 text-amber-400 font-medium shadow-sm"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  Scenarios
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("custom")}
                  className={`text-[11px] font-mono px-2.5 py-1 rounded transition ${
                    activeTab === "custom"
                      ? "bg-zinc-800 text-amber-400 font-medium shadow-sm"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  Custom
                </button>
              </div>
            </div>

            {/* TAB 1: CURATED KERNEL SCENARIOS */}
            {activeTab === "presets" ? (
              <div className="flex flex-col gap-2.5">
                {/* Scenario 1 */}
                <button
                  onClick={() => handleLaunch("cat /etc/os-release", "64M")}
                  className="group relative p-3 rounded-md border border-zinc-800/80 bg-zinc-900/40 hover:bg-zinc-900 hover:border-zinc-700 transition text-left"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-zinc-200 group-hover:text-amber-400 transition font-mono">
                      1. Rootfs Integrity
                    </span>
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-zinc-800/80 text-zinc-400 border border-zinc-700/60">
                      pivot_root
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-zinc-500 mt-1">
                    cat /etc/os-release
                  </div>
                  <div className="text-[10px] text-zinc-400 mt-0.5">
                    Proves process is jailed inside Alpine Linux instead of host Arch.
                  </div>
                </button>

                {/* Scenario 2 */}
                <button
                  onClick={() => handleLaunch("ps aux", "64M")}
                  className="group relative p-3 rounded-md border border-zinc-800/80 bg-zinc-900/40 hover:bg-zinc-900 hover:border-zinc-700 transition text-left"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-zinc-200 group-hover:text-amber-400 transition font-mono">
                      2. Process Namespace (PID 1)
                    </span>
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-indigo-950/60 text-indigo-400 border border-indigo-800/60">
                      CLONE_NEWPID
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-zinc-500 mt-1">
                    ps aux
                  </div>
                  <div className="text-[10px] text-zinc-400 mt-0.5">
                    Queries freshly mounted procfs; proves zero host process leakage.
                  </div>
                </button>

                {/* Scenario 3 */}
                <button
                  onClick={() => handleLaunch("ls -la /", "64M")}
                  className="group relative p-3 rounded-md border border-zinc-800/80 bg-zinc-900/40 hover:bg-zinc-900 hover:border-zinc-700 transition text-left"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-zinc-200 group-hover:text-amber-400 transition font-mono">
                      3. Mount Decoupling
                    </span>
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-emerald-950/60 text-emerald-400 border border-emerald-800/60">
                      MS_PRIVATE
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-zinc-500 mt-1">
                    ls -la /
                  </div>
                  <div className="text-[10px] text-zinc-400 mt-0.5">
                    Inspects root directory; proves host /home and paths are unmounted.
                  </div>
                </button>

                {/* Scenario 4: Normal */}
                <button
                  onClick={() => handleLaunch("/bin/exhaust_memory 16", "32M")}
                  className="group relative p-3 rounded-md border border-emerald-900/30 bg-emerald-950/10 hover:bg-emerald-950/20 hover:border-emerald-700/50 transition text-left"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-emerald-400 font-mono">
                      4. Compliant Workload
                    </span>
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-emerald-900/40 text-emerald-300 border border-emerald-700/40">
                      memory.max: 32M
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-emerald-500/70 mt-1">
                    /bin/exhaust_memory 16
                  </div>
                  <div className="text-[10px] text-zinc-400 mt-0.5">
                    Allocates 16MB inside 32MB cap; terminates cleanly with exit code 0.
                  </div>
                </button>

                {/* Scenario 5: OOM Trigger */}
                <button
                  onClick={() => handleLaunch("/bin/exhaust_memory 32", "16M")}
                  className="group relative p-3 rounded-md border border-rose-900/40 bg-rose-950/15 hover:bg-rose-950/30 hover:border-rose-700/60 transition text-left shadow-[0_0_15px_rgba(244,63,94,0.05)]"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-rose-400 font-mono flex items-center gap-1.5">
                      <span className="inline-block w-1.5 h-1.5 rounded-full bg-rose-500 animate-ping" />
                      5. Trigger Kernel OOM Killer
                    </span>
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-rose-900/40 text-rose-300 border border-rose-700/40">
                      SIGKILL 137
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-rose-400/80 mt-1">
                    /bin/exhaust_memory 32 (Cap: 16M)
                  </div>
                  <div className="text-[10px] text-zinc-400 mt-0.5">
                    Breaches memory.max ceiling; kernel intercepts page fault and fires SIGKILL.
                  </div>
                </button>
              </div>
            ) : (
              /* TAB 2: CUSTOM DISPATCH FORM */
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (customCommand.trim()) handleLaunch(customCommand);
                }}
                className="flex flex-col gap-4"
              >
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-[11px] font-mono uppercase text-zinc-400 font-medium">
                      Command Payload
                    </label>
                    <span className="text-[10px] font-mono text-zinc-500">runs inside /bin/sh -c</span>
                  </div>
                  <div className="relative">
                    <input
                      type="text"
                      value={customCommand}
                      onChange={(e) => setCustomCommand(e.target.value)}
                      placeholder="e.g. uname -a, ps aux, ls -la /"
                      className="w-full rounded bg-[#090b0f] border border-zinc-800 px-3 py-2 text-xs font-mono text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-500/80 focus:ring-1 focus:ring-amber-500/30"
                    />
                  </div>

                  {/* Fast Shortcut Chips */}
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {[
                      { label: "ls", cmd: "ls -la /" },
                      { label: "uname", cmd: "uname -n" },
                      { label: "ps", cmd: "ps aux" },
                      { label: "memory", cmd: "free -m" },
                      { label: "whoami", cmd: "id" },
                    ].map((chip) => (
                      <button
                        key={chip.label}
                        type="button"
                        onClick={() => setCustomCommand(chip.cmd)}
                        className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-900 text-zinc-400 border border-zinc-800 hover:text-zinc-200 hover:border-zinc-700 transition"
                      >
                        +{chip.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Resource Limits: Memory */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-[11px] font-mono uppercase text-zinc-400 font-medium">
                      Memory Max (cgroups v2)
                    </label>
                    <span className="text-[11px] font-mono text-amber-400 font-semibold">{memoryLimit}</span>
                  </div>
                  <div className="grid grid-cols-6 gap-1">
                    {["8M", "16M", "32M", "64M", "128M", "256M"].map((mem) => (
                      <button
                        key={mem}
                        type="button"
                        onClick={() => setMemoryLimit(mem)}
                        className={`text-[10px] font-mono py-1 rounded border transition text-center ${
                          memoryLimit === mem
                            ? "bg-amber-500/20 border-amber-500/80 text-amber-300 font-semibold"
                            : "bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {mem}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Process Ceiling */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-[11px] font-mono uppercase text-zinc-400 font-medium">
                      Process Ceiling (pids.max)
                    </label>
                    <span className="text-[11px] font-mono text-zinc-300">{pidsLimit} procs</span>
                  </div>
                  <input
                    type="range"
                    min="16"
                    max="128"
                    step="16"
                    value={pidsLimit}
                    onChange={(e) => setPidsLimit(Number(e.target.value))}
                    className="w-full accent-amber-500 cursor-pointer"
                  />
                  <div className="flex justify-between text-[9px] font-mono text-zinc-600 mt-0.5">
                    <span>16</span>
                    <span>64 (Default)</span>
                    <span>128</span>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isLaunching || !isConnected}
                  className="mt-2 w-full py-2.5 rounded border border-amber-500/50 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 disabled:opacity-40 text-xs font-mono font-medium tracking-wide transition flex items-center justify-center gap-2 shadow-[0_0_15px_rgba(245,158,11,0.1)] cursor-pointer"
                >
                  {isLaunching ? (
                    <>
                      <span className="animate-spin text-sm">⟳</span>
                      <span>INJECTING WORKLOAD...</span>
                    </>
                  ) : (
                    <>
                      <span>▶</span>
                      <span>EXECUTE IN CONTAINER JAIL</span>
                    </>
                  )}
                </button>
              </form>
            )}
          </div>

          {/* Kernel Primitives Architecture Card */}
          <div className="rounded-lg border border-zinc-800/80 bg-[#0d0f15]/80 p-4">
            <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 font-semibold mb-3 flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-zinc-600" />
              Direct Kernel Primitives Engaged
            </div>
            <div className="space-y-2 text-[11px] font-mono">
              <div className="flex items-start justify-between p-2 rounded bg-zinc-900/40 border border-zinc-800/60">
                <span className="text-zinc-400">1. Isolation</span>
                <span className="text-zinc-200 text-right">CLONE_NEWPID • UTS • MOUNT</span>
              </div>
              <div className="flex items-start justify-between p-2 rounded bg-zinc-900/40 border border-zinc-800/60">
                <span className="text-zinc-400">2. Storage Jail</span>
                <span className="text-zinc-200 text-right">pivot_root(2) • Alpine RootFS</span>
              </div>
              <div className="flex items-start justify-between p-2 rounded bg-zinc-900/40 border border-zinc-800/60">
                <span className="text-zinc-400">3. Enforcement</span>
                <span className="text-zinc-200 text-right">memory.max • swap=0 • pids.max</span>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Live Telemetry Terminal & Audit Registry */}
        <div className="xl:col-span-8 flex flex-col gap-5">
          {/* Real-Time Terminal Viewport */}
          <div className="rounded-lg border border-zinc-800 bg-[#07080b] flex flex-col h-[520px] shadow-2xl overflow-hidden relative">
            {/* Terminal Title Bar */}
            <div className="border-b border-zinc-800/90 bg-[#0f1118] px-4 py-2.5 flex items-center justify-between select-none">
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-zinc-700/80" />
                  <span className="h-2.5 w-2.5 rounded-full bg-zinc-700/80" />
                  <span className="h-2.5 w-2.5 rounded-full bg-zinc-700/80" />
                </div>
                <div className="text-[11px] font-mono text-zinc-400 flex items-center gap-2">
                  <span className="text-zinc-600">SANDBOX:</span>
                  <span className="text-zinc-200 font-medium">
                    {selectedContainer ? selectedContainer.id : "NO ACTIVE CONTAINER"}
                  </span>
                  {selectedContainer && (
                    <span className="text-zinc-500 font-normal">
                      ({selectedContainer.command.join(" ")})
                    </span>
                  )}
                </div>
              </div>

              {/* Status and Actions */}
              <div className="flex items-center gap-2.5">
                {selectedContainer && (
                  <span
                    className={`text-[10px] font-mono px-2 py-0.5 rounded font-semibold border ${
                      selectedContainer.status === "running"
                        ? "bg-amber-500/10 text-amber-400 border-amber-500/30 animate-pulse"
                        : selectedContainer.status === "oom_killed"
                        ? "bg-rose-500/20 text-rose-400 border-rose-500/40"
                        : selectedContainer.status === "exited"
                        ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                        : "bg-zinc-800 text-zinc-400 border-zinc-700"
                    }`}
                  >
                    {selectedContainer.status.toUpperCase()}
                    {selectedContainer.exitCode !== null && ` (${selectedContainer.exitCode})`}
                  </span>
                )}

                <button
                  type="button"
                  onClick={handleCopyLogs}
                  className="text-[10px] font-mono px-2.5 py-1 rounded border border-zinc-700/70 bg-zinc-800 text-zinc-300 hover:text-white hover:border-zinc-600 transition"
                >
                  {copyFeedback ? "COPIED ✓" : "COPY OUTPUT"}
                </button>
              </div>
            </div>

            {/* Filter Bar */}
            <div className="border-b border-zinc-800/60 bg-[#0a0c10] px-4 py-1.5 flex items-center justify-between text-xs font-mono">
              <div className="flex items-center gap-2 w-full max-w-xs">
                <span className="text-zinc-500 text-[10px]">FILTER:</span>
                <input
                  type="text"
                  placeholder="search log stream..."
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  className="bg-transparent text-[11px] text-zinc-300 placeholder-zinc-600 focus:outline-none w-full"
                />
              </div>
              <div className="text-[10px] text-zinc-500">
                {selectedContainer ? `${selectedContainer.logs.length} CHUNKS` : "IDLE"}
              </div>
            </div>

            {/* Log Stream Output */}
            <div className="flex-1 p-4 font-mono text-[12px] overflow-y-auto leading-relaxed select-text space-y-1">
              {!selectedContainer || selectedContainer.logs.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-center text-zinc-600 space-y-2">
                  <div className="text-2xl opacity-40">🔱</div>
                  <div className="text-xs">Container stdout / stderr stream will broadcast here live.</div>
                  <div className="text-[10px] text-zinc-700">Trigger a scenario on the left panel to observe.</div>
                </div>
              ) : (
                activeLogs.map((chunk, idx) => {
                  const isOOM = chunk.includes("OOM KILLER") || chunk.includes("exceeded memory.max");
                  const isBanner = chunk.includes("TRISHANKU CONTAINER SANDBOX");
                  const isParent = chunk.startsWith("[trishanku-parent]");

                  if (isOOM) {
                    return (
                      <div
                        key={idx}
                        className="my-2 p-2.5 rounded border border-rose-500/40 bg-rose-950/30 text-rose-300 font-bold text-xs"
                      >
                        {chunk}
                      </div>
                    );
                  }

                  if (isBanner) {
                    return (
                      <div key={idx} className="text-amber-400 font-semibold my-1 border-l-2 border-amber-500/60 pl-2">
                        {chunk}
                      </div>
                    );
                  }

                  if (isParent) {
                    return (
                      <div key={idx} className="text-zinc-500 text-[11px]">
                        {chunk}
                      </div>
                    );
                  }

                  return (
                    <div key={idx} className="text-zinc-100 whitespace-pre-wrap">
                      {chunk}
                    </div>
                  );
                })
              )}
              <div ref={terminalEndRef} />
            </div>

            {/* Terminal Footer Info */}
            {selectedContainer && (
              <div className="border-t border-zinc-800/80 bg-[#0c0e14] px-4 py-2 flex items-center justify-between text-[11px] font-mono text-zinc-400">
                <div className="flex items-center gap-3">
                  <span>RAM CAP: <strong className="text-zinc-200">{selectedContainer.memoryLimit}</strong></span>
                  <span>•</span>
                  <span>DURATION: <strong className="text-zinc-200">{getDuration(selectedContainer)}</strong></span>
                </div>
                <div className="text-[10px] text-zinc-500">
                  STARTED: {new Date(selectedContainer.startedAt).toLocaleTimeString()}
                </div>
              </div>
            )}
          </div>

          {/* Audit Registry & Container Execution History */}
          <div className="rounded-lg border border-zinc-800/90 bg-[#0d0f15] p-5 shadow-lg flex flex-col gap-3">
            <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 font-semibold">
                  Execution History Registry
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300">
                  {containers.length}
                </span>
              </div>

              {/* Status Filters */}
              <div className="flex items-center gap-1">
                {(["all", "running", "exited", "oom_killed"] as const).map((filter) => (
                  <button
                    key={filter}
                    type="button"
                    onClick={() => setStatusFilter(filter)}
                    className={`text-[10px] font-mono px-2 py-1 rounded uppercase transition ${
                      statusFilter === filter
                        ? "bg-zinc-800 text-amber-400 font-semibold"
                        : "text-zinc-500 hover:text-zinc-300"
                    }`}
                  >
                    {filter.replace("_", " ")}
                  </button>
                ))}
              </div>
            </div>

            {/* List */}
            <div className="space-y-1.5 max-h-[220px] overflow-y-auto pr-1">
              {filteredContainers.length === 0 ? (
                <div className="text-center py-6 text-zinc-600 text-xs font-mono">
                  No matching executions recorded.
                </div>
              ) : (
                filteredContainers.map((c) => {
                  const isSelected = selectedId === c.id;
                  let pillStyle = "bg-zinc-800 text-zinc-400 border-zinc-700";
                  if (c.status === "running") {
                    pillStyle = "bg-amber-500/10 text-amber-400 border-amber-500/30 animate-pulse";
                  } else if (c.status === "exited") {
                    pillStyle = "bg-emerald-500/10 text-emerald-400 border-emerald-500/30";
                  } else if (c.status === "oom_killed") {
                    pillStyle = "bg-rose-500/20 text-rose-400 border-rose-500/40";
                  }

                  return (
                    <div
                      key={c.id}
                      onClick={() => setSelectedId(c.id)}
                      className={`w-full p-2.5 rounded border text-left transition flex items-center justify-between cursor-pointer ${
                        isSelected
                          ? "bg-[#141722] border-amber-500/50 shadow-sm"
                          : "bg-zinc-900/30 border-zinc-800/80 hover:bg-zinc-900/70"
                      }`}
                    >
                      <div className="min-w-0 pr-4 flex items-center gap-3">
                        <span className={`text-[10px] font-mono px-2 py-0.5 rounded font-semibold border ${pillStyle}`}>
                          {c.status.toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <span className="text-xs font-mono font-medium text-zinc-200">
                            {c.id}
                          </span>
                          <span className="text-xs font-mono text-zinc-500 ml-2 truncate">
                            {c.command.join(" ")}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 text-right text-[11px] font-mono text-zinc-400 whitespace-nowrap">
                        <span className="text-zinc-500">{c.memoryLimit}</span>
                        <span className="text-zinc-600">|</span>
                        <span className="text-zinc-300 font-medium">{getDuration(c)}</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleLaunch(c.command.slice(2).join(" ") || c.command.join(" "), c.memoryLimit);
                          }}
                          title="Re-run container"
                          className="px-2 py-0.5 rounded border border-zinc-700/60 bg-zinc-800 text-[10px] text-zinc-300 hover:text-amber-400 hover:border-zinc-600 transition"
                        >
                          ↻
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
