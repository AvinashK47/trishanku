const STACK_DIAGRAM = JSON.stringify({
  layout: "lanes",
  curve: "curve",
  ground: "dots glow",
  size: "card",
  coreTone: "accent",
  alt: "HTTP and WebSocket requests from Next.js flow through Bun daemon to C++20 namespaces, cgroups v2, and Alpine rootfs.",
  input: { label: "Web UI", icon: "logos:nextjs-icon", sub: ":3000" },
  core: { label: "Bun daemon", icon: "logos:bun" },
  lanes: [
    { label: "Namespaces", icon: "logos:linux-tux", sub: "clone()", done: true },
    { label: "Cgroups v2", icon: "ui:cpu", sub: "memory.max", done: true },
    { label: "Alpine jail", icon: "si:alpinelinux", sub: "pivot_root", done: true },
  ],
  output: { label: "WS stream", icon: "logos:c-plusplus", done: true },
});

const PIVOT_STEPS = [
  { num: "01", label: "Bind mount", syscall: "MS_BIND | MS_REC", done: true },
  { num: "02", label: "Swap root", syscall: "SYS_pivot_root", active: true },
  { num: "03", label: "Mount proc", syscall: "PID 1 tree", done: false },
  { num: "04", label: "Detach host", syscall: "umount2 + execvp", done: false },
];

export function ArchitectureDiagrams() {
  return (
    <section
      className="section g2 bg-dots"
      id="isolation"
      style={{ "--hm": 2 } as React.CSSProperties}
      aria-labelledby="isolation-h"
      suppressHydrationWarning
    >
      <div className="wrap">
        <div className="group">
          <div className="section-head">
            <h2 id="isolation-h">
              No Docker magic under the hood.{" "}
              <span className="muted">
                Four simple Linux tricks build the entire sandbox.
              </span>
            </h2>
          </div>

          <div className="grid">
            {/* Card 1: Namespaces */}
            <article className="card card--row span-6 m-nolift">
              <h3>Hides the rest of your computer</h3>
              <p>
                clone() drops the app inside private IDs and hostname views so it
                feels completely alone at PID 1.
              </p>
              <div
                className="panel panel--flush tk-panel-arch"
                role="img"
                aria-label="Host view showing PID 427575 beside container view showing PID 1"
              >
                <div className="tk-panel-bar">
                  <div className="tk-badge-strip">
                    <span className="tk-chip-mono is-accent">CLONE_NEWPID</span>
                    <span className="tk-chip-mono">NEWUTS</span>
                    <span className="tk-chip-mono">NEWNS</span>
                  </div>
                  <span className="tk-line-accent tk-hide-sm">PID NS 0 → 1</span>
                </div>

                <div className="tk-ns-columns">
                  <div className="tk-ns-col">
                    <div className="tk-ns-col__head">
                      <span>HOST KERNEL</span>
                      <span>LVL 0</span>
                    </div>
                    <div className="tk-ns-rows">
                      <div className="tk-proc-row tk-hide-sm">
                        <span>1</span>
                        <span>systemd</span>
                      </div>
                      <div className="tk-proc-row tk-hide-sm">
                        <span>42110</span>
                        <span>bun-daemon</span>
                      </div>
                      <div className="tk-proc-row tk-hide-sm">
                        <span>427574</span>
                        <span>trishanku</span>
                      </div>
                      <div className="tk-proc-row is-hi">
                        <span>427575</span>
                        <b>trishanku-child</b>
                      </div>
                    </div>
                    <div className="tk-ns-foot">214 host tasks visible</div>
                  </div>

                  <div className="tk-ns-col is-sandbox">
                    <div className="tk-ns-col__head">
                      <span className="tk-line-accent">SANDBOX ROOM</span>
                      <span className="tk-line-accent">LVL 1</span>
                    </div>
                    <div className="tk-ns-rows">
                      <div className="tk-proc-row is-hi">
                        <span className="tk-line-accent">PID 1</span>
                        <b>/bin/sh</b>
                      </div>
                      <div className="tk-proc-row tk-hide-sm">
                        <span>PID 2</span>
                        <span>ps aux</span>
                      </div>
                      <div className="tk-proc-row">
                        <span>UTS</span>
                        <b>trishanku-sandbox</b>
                      </div>
                      <div className="tk-proc-row tk-hide-sm">
                        <span>MNT</span>
                        <span>Private tree</span>
                      </div>
                    </div>
                    <div className="tk-ns-foot tk-line-ok">Host apps: Invisible</div>
                  </div>
                </div>
              </div>
            </article>

            {/* Card 2: pivot_root(2) Filesystem Jail */}
            <article className="card card--row span-6 m-nolift">
              <h3>Locks files inside Alpine Linux</h3>
              <p>
                pivot_root(2) swaps the / folder pointer to an 8.1 MB Alpine
                folder and detaches your host drive.
              </p>
              <div
                className="panel panel--flush tk-panel-arch"
                role="img"
                aria-label="Four ordered pivot_root steps replacing host root with Alpine 3.20 and blocking host /home"
              >
                <div className="tk-panel-bar">
                  <span className="tk-line-muted tk-hide-sm">setup_container_fs()</span>
                  <div className="tk-badge-strip">
                    <span className="tk-chip-mono is-accent">pivot_root(2)</span>
                    <span className="tk-chip-mono">MNT_DETACH</span>
                  </div>
                </div>

                <div className="tk-pivot-grid">
                  <div className="tk-pivot-rail">
                    {PIVOT_STEPS.map((step, idx) => (
                      <div
                        key={step.num}
                        className={`tk-pivot-step ${step.active ? "is-active" : ""} ${
                          idx >= 2 ? "tk-hide-sm" : ""
                        }`}
                      >
                        <span className="tk-pivot-num">{step.num}</span>
                        <span className="tk-pivot-name">{step.label}</span>
                        <span className="tk-pivot-sys">{step.syscall}</span>
                      </div>
                    ))}
                  </div>

                  <div className="tk-pivot-audit tk-hide-sm">
                    <div className="tk-ns-col__head">
                      <span className="tk-line-accent">JAIL CHECK</span>
                      <span>ACTIVE</span>
                    </div>
                    <div className="tk-ns-rows">
                      <div className="tk-proc-row">
                        <span>Root /</span>
                        <b>Alpine 3.20</b>
                      </div>
                      <div className="tk-proc-row">
                        <span>/proc</span>
                        <b>PID 1 only</b>
                      </div>
                      <div className="tk-proc-row">
                        <span>/.old_root</span>
                        <b>Removed</b>
                      </div>
                      <div className="tk-proc-row">
                        <span>Host /home</span>
                        <span className="tk-pill-ok">Blocked</span>
                      </div>
                    </div>
                    <div className="tk-ns-foot">Zero escape mounts remain</div>
                  </div>
                </div>
              </div>
            </article>
          </div>
        </div>

        <div className="grid">
          {/* Card 3: Cgroups v2 Enforcer */}
          <article className="card card--row span-6 m-nolift">
            <h3>Stops memory greed instantly</h3>
            <p>
              Writing memory.max and swap=0 forces Linux to kill any process
              the instant it crosses its RAM budget.
            </p>
            <div
              className="panel panel--flush tk-panel-arch"
              role="img"
              aria-label="Cgroup enforcing 16M ceiling resulting in exit 0 for 16MB within 32M cap and exit 137 for 32MB within 16M cap"
            >
              <div className="tk-panel-bar">
                <span className="tk-line-muted tk-hide-sm">/sys/fs/cgroup/trishanku</span>
                <div className="tk-badge-strip">
                  <span className="tk-chip-mono is-accent">memory.max=16M</span>
                  <span className="tk-chip-mono">swap=0</span>
                  <span className="tk-chip-mono tk-hide-sm">pids=64</span>
                </div>
              </div>

              <div className="tk-cg-body">
                <div className="tk-cg-run">
                  <div className="tk-cg-run__top">
                    <span className="tk-cg-cmd">/bin/exhaust_memory 16</span>
                    <span className="tk-pill-ok">EXIT 0</span>
                  </div>
                  <div className="tk-cg-track">
                    <div className="tk-cg-fill" style={{ width: "50%" }} />
                    <span className="tk-cg-limit" style={{ left: "100%" }} />
                  </div>
                  <div className="tk-cg-stats tk-hide-sm">
                    <div className="tk-cg-stat">
                      <span>memory.max</span>
                      <b>32 MB</b>
                    </div>
                    <div className="tk-cg-stat">
                      <span>memory.peak</span>
                      <b>16.0 MB</b>
                    </div>
                    <div className="tk-cg-stat">
                      <span>oom_kill</span>
                      <b className="tk-line-ok">0</b>
                    </div>
                  </div>
                </div>

                <div className="tk-cg-run is-oom">
                  <div className="tk-cg-run__top">
                    <span className="tk-cg-cmd">/bin/exhaust_memory 32</span>
                    <span className="tk-pill-oom">SIGKILL (137)</span>
                  </div>
                  <div className="tk-cg-track">
                    <div className="tk-cg-fill is-oom" style={{ width: "92%" }} />
                    <span className="tk-cg-limit is-hit" style={{ left: "92%" }} />
                  </div>
                  <div className="tk-cg-stats tk-hide-sm">
                    <div className="tk-cg-stat">
                      <span>memory.max</span>
                      <b>16 MB</b>
                    </div>
                    <div className="tk-cg-stat">
                      <span>fault @ page</span>
                      <b className="tk-line-warn">16.0 MB</b>
                    </div>
                    <div className="tk-cg-stat">
                      <span>oom_kill</span>
                      <b className="tk-line-warn">1 (SIGKILL)</b>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </article>

          {/* Card 4: Bun & C++ Live Stream */}
          <article className="card card--row span-6 m-nolift">
            <h3>Streams C++ logs live via Bun</h3>
            <p>
              A lightweight TypeScript server launches the compiled binary and
              pushes every terminal line over WebSockets.
            </p>
            <div className="panel panel--flush tk-panel-dg">
              <div className="dg" data-ground="dark" data-diagram={STACK_DIAGRAM} />
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
