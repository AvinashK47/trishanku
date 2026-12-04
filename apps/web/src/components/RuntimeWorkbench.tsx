"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import {
  SCENARIO_PRESETS,
  ContainerRecord,
  SimulationStep,
  buildCustomSimulation,
  parseMemoryMb,
  ScenarioPreset,
} from "../data/runtimeStory";
import { BracketSafeText } from "./BracketSafeText";
import CountUp from "./CountUp";
import StatusMark from "./StatusMark";

const TRACE_LABELS = [
  "1. pipe2",
  "2. clone",
  "3. cgroup",
  "4. pivot",
  "5. exec",
];

function inferDaemonStage(logs: string[], status: ContainerRecord["status"]): number {
  const joined = logs.join("\n");
  if (status === "exited" || status === "oom_killed" || status === "failed") return 4;
  if (joined.includes("TRISHANKU CONTAINER SANDBOX")) return 4;
  if (joined.includes("Waiting for container")) return 3;
  if (joined.includes("Attached Host PID")) return 2;
  if (joined.includes("Child spawned")) return 1;
  return 0;
}

export function RuntimeWorkbench() {
  const [daemonOnline, setDaemonOnline] = useState(false);
  const [runMode, setRunMode] = useState<"auto" | "simulator">("auto");
  const [stepByStep, setStepByStep] = useState(false);

  const [containers, setContainers] = useState<ContainerRecord[]>(() => {
    const initial = SCENARIO_PRESETS[0];
    const allLogs = initial.simulationSteps.flatMap((s) =>
      s.logLines.map((l) => l.text)
    );
    return [
      {
        id: "sim-os-release",
        command: ["/bin/sh", "-c", initial.command],
        memoryLimit: initial.memoryLimit,
        pidsLimit: initial.pidsLimit,
        status: "exited",
        exitCode: 0,
        startedAt: "2026-12-03T12:00:00.000Z",
        finishedAt: "2026-12-03T12:00:00.038Z",
        logs: allLogs,
        source: "simulator",
        allocatedMb: 3,
        activeStageIndex: 4,
        stageNote: initial.takeaway,
      },
    ];
  });

  const [selectedId, setSelectedId] = useState<string>("sim-os-release");
  const [customCommand, setCustomCommand] = useState("ls -la /");
  const [memoryLimit, setMemoryLimit] = useState("64M");
  const [pidsLimit, setPidsLimit] = useState(64);
  const [logSearch, setLogSearch] = useState("");
  const [copyFeedback, setCopyFeedback] = useState(false);
  const [copiedRunCmd, setCopiedRunCmd] = useState(false);

  const LOCAL_RUN_CMD =
    "git clone https://github.com/AvinashK47/trishanku && cd trishanku && pnpm install && make -C packages/runtime rootfs build && pnpm run dev";

  // Active step-by-step simulation state
  const [pendingSim, setPendingSim] = useState<{
    recordId: string;
    steps: SimulationStep[];
    currentStep: number;
    takeaway: string;
  } | null>(null);

  const autoTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const terminalRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (terminalRef.current) {
      terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
    }
  }, [containers, selectedId]);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout>;
    let closedByUnmount = false;

    function connect() {
      try {
        ws = new WebSocket("ws://localhost:8080/ws");
      } catch {
        setDaemonOnline(false);
        return;
      }

      ws.onopen = () => {
        setDaemonOnline(true);
      };

      ws.onmessage = (event) => {
        try {
          const { event: evt, data } = JSON.parse(event.data);
          if (evt === "container:list" && Array.isArray(data) && data.length > 0) {
            const daemonItems: ContainerRecord[] = data.map((c: ContainerRecord) => ({
              ...c,
              source: "daemon",
            }));
            setContainers((prev) => {
              const simOnly = prev.filter((p) => p.source === "simulator");
              return [...daemonItems, ...simOnly];
            });
            setSelectedId(data[0].id);
          } else if (evt === "container:started") {
            const rec: ContainerRecord = { ...data, source: "daemon" };
            setContainers((prev) => [rec, ...prev.filter((c) => c.id !== rec.id)]);
            setSelectedId(rec.id);
          } else if (evt === "container:output") {
            const { id, chunk } = data;
            setContainers((prev) =>
              prev.map((c) =>
                c.id === id ? { ...c, logs: [...c.logs, chunk] } : c
              )
            );
          } else if (evt === "container:finished") {
            const rec: ContainerRecord = { ...data, source: "daemon" };
            setContainers((prev) =>
              prev.map((c) => (c.id === rec.id ? rec : c))
            );
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        setDaemonOnline(false);
        if (!closedByUnmount) {
          reconnectTimer = setTimeout(connect, 4000);
        }
      };

      ws.onerror = () => {
        setDaemonOnline(false);
      };
    }

    connect();
    return () => {
      closedByUnmount = true;
      clearTimeout(reconnectTimer);
      if (ws) ws.close();
      autoTimersRef.current.forEach(clearTimeout);
    };
  }, []);

  const usingLiveDaemon =
    daemonOnline && (runMode === "auto") && !stepByStep;

  const clearAutoTimers = () => {
    autoTimersRef.current.forEach(clearTimeout);
    autoTimersRef.current = [];
  };

  const applySimStep = (
    recordId: string,
    steps: SimulationStep[],
    stepIdx: number,
    takeaway: string
  ) => {
    const slice = steps.slice(0, stepIdx + 1);
    const active = steps[stepIdx];
    const logs = slice.flatMap((s) => s.logLines.map((l) => l.text));
    const isFinished = stepIdx === steps.length - 1;

    setContainers((prev) =>
      prev.map((c) =>
        c.id === recordId
          ? {
              ...c,
              logs,
              status: active.statusAfter,
              exitCode: active.exitCode,
              finishedAt: isFinished ? new Date().toISOString() : null,
              allocatedMb: active.allocatedMb,
              activeStageIndex: active.stageIndex,
              stageNote: isFinished ? takeaway : active.note,
            }
          : c
      )
    );
  };

  const runSimulation = (
    cmdString: string,
    memLimit: string,
    preset?: ScenarioPreset
  ) => {
    clearAutoTimers();
    const simId = `sim-${Date.now().toString(36).slice(-5)}`;
    const steps = preset
      ? preset.simulationSteps
      : buildCustomSimulation(cmdString, memLimit);
    const takeaway =
      preset?.takeaway ||
      `Executed "${cmdString}" inside jailed Alpine rootfs with ${memLimit} cgroup memory limit.`;

    const newRecord: ContainerRecord = {
      id: simId,
      command: ["/bin/sh", "-c", cmdString],
      memoryLimit: memLimit,
      pidsLimit,
      status: "running",
      exitCode: null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      logs: steps[0].logLines.map((l) => l.text),
      source: "simulator",
      allocatedMb: steps[0].allocatedMb,
      activeStageIndex: steps[0].stageIndex,
      stageNote: steps[0].note,
    };

    setContainers((prev) => [newRecord, ...prev.slice(0, 14)]);
    setSelectedId(simId);

    if (stepByStep) {
      setPendingSim({
        recordId: simId,
        steps,
        currentStep: 0,
        takeaway,
      });
      return;
    }

    setPendingSim(null);
    steps.forEach((_, idx) => {
      if (idx === 0) return;
      const timer = setTimeout(() => {
        applySimStep(simId, steps, idx, takeaway);
      }, idx * 280);
      autoTimersRef.current.push(timer);
    });
  };

  const handleAdvanceStep = () => {
    if (!pendingSim) return;
    const nextIdx = pendingSim.currentStep + 1;
    if (nextIdx >= pendingSim.steps.length) {
      setPendingSim(null);
      return;
    }
    applySimStep(
      pendingSim.recordId,
      pendingSim.steps,
      nextIdx,
      pendingSim.takeaway
    );
    if (nextIdx >= pendingSim.steps.length - 1) {
      setPendingSim(null);
    } else {
      setPendingSim({ ...pendingSim, currentStep: nextIdx });
    }
  };

  const handleLaunch = async (
    cmdString: string,
    mem?: string,
    preset?: ScenarioPreset
  ) => {
    const memToUse = mem || memoryLimit;
    if (!usingLiveDaemon) {
      runSimulation(cmdString, memToUse, preset);
      return;
    }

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
      } else {
        runSimulation(cmdString, memToUse, preset);
      }
    } catch {
      runSimulation(cmdString, memToUse, preset);
    }
  };

  const selected =
    containers.find((c) => c.id === selectedId) || containers[0];

  const activeStage = selected
    ? selected.source === "simulator" && selected.activeStageIndex !== undefined
      ? selected.activeStageIndex
      : inferDaemonStage(selected.logs, selected.status)
    : 0;

  const capMb = selected ? parseMemoryMb(selected.memoryLimit) : 64;
  const usedMb =
    selected?.allocatedMb ??
    (selected?.status === "oom_killed" ? capMb : Math.min(4, capMb));
  const ramPct = Math.min(100, Math.round((usedMb / Math.max(1, capMb)) * 100));

  const visibleLogs = useMemo(() => {
    if (!selected) return [];
    const lines = selected.logs.flatMap((chunk) =>
      chunk.split("\n").filter((l) => l.length > 0)
    );
    if (!logSearch.trim()) return lines;
    const q = logSearch.toLowerCase();
    return lines.filter((line) => line.toLowerCase().includes(q));
  }, [selected, logSearch]);

  const handleCopy = () => {
    if (!selected) return;
    navigator.clipboard?.writeText(selected.logs.join("\n"));
    setCopyFeedback(true);
    setTimeout(() => setCopyFeedback(false), 1600);
  };

  const handleCopyRunCmd = () => {
    navigator.clipboard?.writeText(LOCAL_RUN_CMD);
    setCopiedRunCmd(true);
    setTimeout(() => setCopiedRunCmd(false), 1800);
  };

  return (
    <section
      className="section bg-dots"
      id="workbench"
      style={{ "--hm": 2 } as React.CSSProperties}
      aria-labelledby="workbench-h"
    >
      <div className="wrap">
        <div className="grid grid--top">
          <h2 id="workbench-h" className="span-5">
            Run it live or replay every step.
          </h2>
          <p className="span-6 start-7 t-lead muted">
            Connects to your local C++ engine on port 8080 when running, or lets
            you test every container lock right in the browser.
          </p>
        </div>

        <div className="tk-app ui app fill" role="region" aria-label="Trishanku container runner and simulator">
          {/* Left Pane: Scenarios, Custom Payload & Execution History */}
          <div className="tk-pane">
            <div className="tk-pane-bar">
              <div className="tk-mode-switch" role="group" aria-label="Execution mode">
                <button
                  type="button"
                  className="tk-mode-btn"
                  aria-pressed={runMode === "auto"}
                  onClick={() => setRunMode("auto")}
                >
                  {daemonOnline ? "Live Daemon" : "Auto Sim"}
                </button>
                <button
                  type="button"
                  className="tk-mode-btn"
                  aria-pressed={runMode === "simulator"}
                  onClick={() => setRunMode("simulator")}
                >
                  Simulator
                </button>
              </div>

              <button
                type="button"
                className="tk-mode-btn"
                style={{
                  border: "1px solid var(--line)",
                  borderRadius: "var(--r-sm)",
                  background: stepByStep ? "rgb(90 185 252 / 0.16)" : "transparent",
                  color: stepByStep ? "#5ab9fc" : "var(--muted)",
                }}
                aria-pressed={stepByStep}
                onClick={() => setStepByStep((v) => !v)}
              >
                {stepByStep ? "Step mode: ON" : "Step mode: OFF"}
              </button>

              <span className={`tk-status-dot ${daemonOnline ? "is-live" : ""}`}>
                {daemonOnline ? ":8080 live" : "Browser sim"}
              </span>
            </div>

            <div className="tk-dispatcher">
              <div className="tk-preset-grid">
                {SCENARIO_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      handleLaunch(preset.command, preset.memoryLimit, preset)
                    }
                    className={`tk-preset-btn ${
                      preset.isOomScenario ? "is-oom" : ""
                    }`}
                  >
                    <span className="tk-preset-btn__top">
                      <span>{preset.title}</span>
                      <span
                        className="mono"
                        style={{
                          fontSize: "13px",
                          color: preset.isOomScenario ? "#fda4af" : "#5ab9fc",
                        }}
                      >
                        {preset.badge}
                      </span>
                    </span>
                    <span className="tk-preset-btn__cmd">{preset.command}</span>
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (customCommand.trim()) {
                    handleLaunch(customCommand.trim(), memoryLimit);
                  }
                }}
                style={{ display: "grid", gap: "8px" }}
              >
                <label
                  htmlFor="tk-cmd-input"
                  className="mono muted"
                  style={{ fontSize: "13px" }}
                >
                  Custom /bin/sh payload
                </label>
                <div className="tk-cmd-row">
                  <input
                    id="tk-cmd-input"
                    type="text"
                    className="tk-input"
                    value={customCommand}
                    onChange={(e) => setCustomCommand(e.target.value)}
                    placeholder="uname -n, ps aux, df -h"
                  />
                  <button type="submit" className="btn btn--primary btn--sm">
                    Execute payload
                  </button>
                </div>

                <div className="tk-caps-row">
                  <div className="tk-mem-pills" role="group" aria-label="Memory limit">
                    {["16M", "32M", "64M", "256M"].map((mem) => (
                      <button
                        key={mem}
                        type="button"
                        aria-pressed={memoryLimit === mem}
                        onClick={() => setMemoryLimit(mem)}
                        className="tk-mem-pill"
                      >
                        {mem}
                      </button>
                    ))}
                  </div>
                  <label
                    htmlFor="tk-pids-input"
                    className="mono muted"
                    style={{ fontSize: "13px", display: "inline-flex", alignItems: "center", gap: "6px" }}
                  >
                    pids.max
                    <select
                      id="tk-pids-input"
                      value={pidsLimit}
                      onChange={(e) => setPidsLimit(Number(e.target.value))}
                      style={{
                        background: "#0a0d14",
                        color: "var(--ink)",
                        border: "1px solid var(--line)",
                        borderRadius: "var(--r-sm)",
                        padding: "3px 6px",
                        fontSize: "13px",
                      }}
                    >
                      <option value={16}>16</option>
                      <option value={32}>32</option>
                      <option value={64}>64</option>
                      <option value={128}>128</option>
                    </select>
                  </label>
                </div>
              </form>

              <div className="tk-history-head">
                <span>EXECUTION LOG ({containers.length})</span>
                <span>click row to inspect</span>
              </div>

              <div className="tk-history-list">
                {containers.slice(0, 5).map((c) => {
                  const isSel = selected?.id === c.id;
                  const statusColor =
                    c.status === "oom_killed"
                      ? "#fda4af"
                      : c.status === "exited"
                      ? "#5ce0a8"
                      : c.status === "running"
                      ? "#5ab9fc"
                      : "#f59e0b";
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedId(c.id)}
                      className={`tk-history-row ${isSel ? "is-selected" : ""}`}
                    >
                      <span
                        style={{
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          color: "var(--ink)",
                        }}
                      >
                        {c.command.slice(-1)[0]}
                      </span>
                      <span style={{ color: statusColor, flexShrink: 0 }}>
                        {c.status.toUpperCase()} ({c.memoryLimit})
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Pane: Active Syscall Pipeline + Live Log Viewport */}
          <div className="tk-pane">
            <div className="tk-pane-bar">
              <div style={{ display: "flex", alignItems: "center", gap: "10px", fontFamily: "var(--font-mono)", fontSize: "13px" }}>
                <span style={{ color: "var(--ink)", fontWeight: 500 }}>
                  {selected?.id || "idle"}
                </span>
                <span className="muted">
                  ({selected?.source === "daemon" ? "HOST KERNEL" : "SIMULATOR"})
                </span>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                {pendingSim && pendingSim.recordId === selected?.id && (
                  <button
                    type="button"
                    onClick={handleAdvanceStep}
                    className="btn btn--primary btn--sm"
                  >
                    Next syscall ({pendingSim.currentStep + 1}/{pendingSim.steps.length})
                  </button>
                )}

                <input
                  type="text"
                  aria-label="Filter terminal output"
                  placeholder="filter logs..."
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  style={{
                    height: "30px",
                    width: "124px",
                    padding: "0 8px",
                    borderRadius: "var(--r-sm)",
                    border: "1px solid var(--line)",
                    background: "#0a0d14",
                    color: "var(--ink)",
                    fontSize: "13px",
                    fontFamily: "var(--font-mono)",
                  }}
                />

                <button
                  type="button"
                  onClick={handleCopy}
                  className="tk-mode-btn"
                  style={{ border: "1px solid var(--line)", borderRadius: "var(--r-sm)" }}
                >
                  {copyFeedback ? "Copied" : "Copy"}
                </button>
              </div>
            </div>

            <div className="tk-trace-strip" aria-label="Syscall lifecycle stages">
              {TRACE_LABELS.map((label, idx) => {
                const isOomStage = selected?.status === "oom_killed" && idx === 4;
                const isCurrent = idx === activeStage && selected?.status === "running";
                const isComplete = idx <= activeStage && selected?.status !== "running";
                const markStatus = isOomStage
                  ? "failed"
                  : isComplete
                  ? "done"
                  : isCurrent
                  ? "running"
                  : "pending";
                return (
                  <div
                    key={label}
                    className={`tk-trace-node ${
                      isOomStage
                        ? "is-oom"
                        : isCurrent
                        ? "is-active"
                        : isComplete
                        ? "is-done"
                        : ""
                    }`}
                  >
                    <span>{label}</span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                      {isOomStage && <span>137</span>}
                      <StatusMark
                        status={markStatus}
                        size={14}
                        strike={false}
                        doneColor="#5ce0a8"
                        errorColor="#fda4af"
                        color="#5ab9fc"
                      />
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="tk-ram-bar-row">
              <span>
                memory.max:{" "}
                <strong style={{ color: "var(--ink)" }}>
                  <CountUp from={0} to={usedMb} duration={0.22} trigger="load" /> MB /{" "}
                  {selected?.memoryLimit || "64M"}
                </strong>
              </span>
              <div className="tk-ram-meter" aria-hidden="true">
                <span
                  className={selected?.status === "oom_killed" ? "is-oom" : ""}
                  style={{ width: `${ramPct}%` }}
                />
              </div>
              <span
                style={{
                  color:
                    selected?.status === "oom_killed"
                      ? "#fda4af"
                      : selected?.status === "exited"
                      ? "#5ce0a8"
                      : "#5ab9fc",
                }}
              >
                {selected?.status === "oom_killed"
                  ? "OOM SIGKILL (137)"
                  : selected?.status === "exited"
                  ? "EXIT 0"
                  : selected?.status.toUpperCase()}
              </span>
            </div>

            {pendingSim && pendingSim.recordId === selected?.id && (
              <div className="tk-step-banner">
                <span>
                  <strong style={{ color: "#5ab9fc" }}>
                    Step {pendingSim.currentStep + 1}/{pendingSim.steps.length}:
                  </strong>{" "}
                  {selected?.stageNote}
                </span>
                <button
                  type="button"
                  onClick={handleAdvanceStep}
                  className="btn btn--primary btn--sm"
                >
                  Advance syscall →
                </button>
              </div>
            )}

            <div className="tk-state-strip" aria-label="Active container boundary">
              <span>
                Sandbox PID: <b>{activeStage >= 1 ? "1" : "-"}</b>
              </span>
              <span>
                Host: <b>trishanku-sandbox</b>
              </span>
              <span>
                RootFS: <b>{activeStage >= 3 ? "Alpine 3.20 (/)" : "Arch host"}</b>
              </span>
              <span>
                Swap: <b>0 MB</b>
              </span>
            </div>

            <div className="tk-proof-bar" role="status" aria-live="polite">
              {usingLiveDaemon ? (
                <>
                  <span className="tk-proof-bar__msg">
                    <span className="tk-proof-tag is-live">LIVE KERNEL :8080</span>
                    <span>Running real packages/runtime/bin/trishanku on host Linux.</span>
                  </span>
                  <span className="tk-proof-actions">
                    <a
                      className="tk-proof-link"
                      href="https://github.com/AvinashK47/trishanku/blob/main/packages/runtime/src/main.cpp"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Inspect main.cpp ↗
                    </a>
                  </span>
                </>
              ) : (
                <>
                  <span className="tk-proof-bar__msg">
                    <span className="tk-proof-tag">SIMULATOR MODE</span>
                    <span>Replaying in browser. Clone repo to run real C++ syscalls on Linux.</span>
                  </span>
                  <span className="tk-proof-actions">
                    <button
                      type="button"
                      onClick={handleCopyRunCmd}
                      className="tk-mode-btn"
                      style={{
                        height: "26px",
                        padding: "0 8px",
                        fontSize: "12px",
                        border: "1px solid var(--line)",
                        borderRadius: "var(--r-sm)",
                        color: copiedRunCmd ? "#5ce0a8" : "var(--ink)",
                      }}
                    >
                      {copiedRunCmd ? "Copied run cmd ✓" : "Copy local cmd"}
                    </button>
                    <a
                      className="tk-proof-link"
                      href="https://github.com/AvinashK47/trishanku/blob/main/packages/runtime/src/main.cpp"
                      target="_blank"
                      rel="noreferrer"
                    >
                      main.cpp ↗
                    </a>
                  </span>
                </>
              )}
            </div>

            <div className="tk-terminal" ref={terminalRef}>
              {visibleLogs.map((line, idx) => {
                const isOom =
                  line.includes("OOM KILLER") || line.includes("memory.max (");
                const isBanner =
                  line.includes("====") ||
                  line.includes("TRISHANKU CONTAINER") ||
                  line.includes("Inside Container PID") ||
                  line.includes("Root Filesystem");
                const isParent = line.startsWith("[trishanku-parent]");

                return (
                  <div
                    key={idx}
                    className={`tk-log-line ${
                      isOom
                        ? "is-oom"
                        : isBanner
                        ? "is-banner"
                        : isParent
                        ? "is-parent"
                        : ""
                    }`}
                  >
                    <BracketSafeText text={line} />
                  </div>
                );
              })}
            </div>

            <div className="tk-terminal-foot">
              <span>
                {selected?.stageNote ||
                  "Select a kernel test on the left or run a custom shell command."}
              </span>
              <span className="mono">pids.max: {selected?.pidsLimit || 64}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
