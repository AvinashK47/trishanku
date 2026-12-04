const PIVOT_DIAGRAM = JSON.stringify({
  layout: "timeline",
  alt: "Four filesystem steps swap host root for Alpine 3.20 using bind mount, pivot_root, fresh procfs, and umount2 plus execvp.",
  steps: [
    { label: "Bind mount", sub: "MS_BIND", icon: "ui:hard-drive" },
    { label: "pivot_root", sub: "SYS_pivot_root", icon: "ui:layers" },
    { label: "Mount proc", sub: "PID 1 tree", icon: "si:alpinelinux" },
    { label: "Detach & exec", sub: "umount2 + execvp", icon: "ui:terminal" },
  ],
});

const STACK_DIAGRAM = JSON.stringify({
  layout: "lanes",
  curve: "curve",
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
            <article className="card card--row span-6 m-nolift">
              <h3>Hides the rest of your computer</h3>
              <p>
                clone() drops the app inside private IDs and hostname views so it
                feels completely alone at PID 1.
              </p>
              <div
                className="panel panel--flush"
                role="img"
                aria-label="Host view showing PID 427575 beside container view showing PID 1"
              >
                <div className="tk-panel-inner tk-panel-inner--rich">
                  <div className="tk-badge-strip tk-hide-sm">
                    <span className="tk-chip-mono is-accent">CLONE_NEWPID</span>
                    <span className="tk-chip-mono is-accent">CLONE_NEWUTS</span>
                    <span className="tk-chip-mono is-accent">CLONE_NEWNS</span>
                  </div>
                  <div className="tk-split-card-row">
                    <div className="tk-subcard">
                      <span className="tk-line-muted">REAL PC (LEVEL 0)</span>
                      <div className="tk-proc-row tk-hide-sm">
                        <span>1</span>
                        <span>systemd</span>
                      </div>
                      <div className="tk-proc-row tk-hide-sm">
                        <span>42110</span>
                        <span>bun-daemon</span>
                      </div>
                      <div className="tk-proc-row">
                        <span>427575</span>
                        <b>trishanku-child</b>
                      </div>
                      <span className="tk-line-muted">214 processes visible</span>
                    </div>
                    <div
                      className="tk-subcard"
                      style={{ borderColor: "rgb(90 185 252 / 0.45)" }}
                    >
                      <span className="tk-line-accent">SANDBOX (LEVEL 1)</span>
                      <div className="tk-proc-row">
                        <b>PID 1</b>
                        <b>/bin/sh</b>
                      </div>
                      <div className="tk-proc-row tk-hide-sm">
                        <span>PID 2</span>
                        <span>ps aux</span>
                      </div>
                      <div className="tk-proc-row">
                        <span>Host</span>
                        <b>trishanku-sandbox</b>
                      </div>
                      <span className="tk-line-ok">Host apps: Invisible</span>
                    </div>
                  </div>
                </div>
              </div>
            </article>

            <article className="card card--row span-6 m-nolift">
              <h3>Locks files inside Alpine Linux</h3>
              <p>
                pivot_root(2) swaps the `/` folder pointer to an 8 MB Alpine
                folder and detaches your host drive.
              </p>
              <div className="panel panel--flush">
                <div className="tk-pivot-split">
                  <div className="dg" data-ground="dark" data-diagram={PIVOT_DIAGRAM} />
                  <div className="tk-pivot-aside" aria-hidden="true">
                    <span className="tk-line-accent">JAIL CHECK</span>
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
                      <span className="tk-line-ok">Blocked</span>
                    </div>
                  </div>
                </div>
              </div>
            </article>
          </div>
        </div>

        <div className="grid">
          <article className="card card--row span-6 m-nolift">
            <h3>Stops memory greed instantly</h3>
            <p>
              Writing memory.max and swap=0 forces Linux to kill any process
              the instant it crosses its RAM budget.
            </p>
            <div
              className="panel panel--flush"
              role="img"
              aria-label="Cgroup enforcing 16M ceiling resulting in exit 0 for 16MB within 32M cap and exit 137 for 32MB within 16M cap"
            >
              <div className="tk-panel-inner tk-panel-inner--rich">
                <div className="tk-badge-strip tk-hide-sm">
                  <span className="tk-chip-mono is-accent">memory.max = 16M</span>
                  <span className="tk-chip-mono">swap.max = 0</span>
                  <span className="tk-chip-mono">pids.max = 64</span>
                </div>
                <div className="tk-subcard">
                  <div className="tk-kv">
                    <span>exhaust_memory 16 (cap 32M)</span>
                    <span className="tk-line-ok">EXIT 0 · 50%</span>
                  </div>
                  <div className="tk-ram-meter">
                    <span style={{ width: "50%" }} />
                  </div>
                </div>
                <div
                  className="tk-subcard"
                  style={{ borderColor: "rgb(251 113 133 / 0.5)" }}
                >
                  <div className="tk-kv">
                    <span>exhaust_memory 32 (cap 16M)</span>
                    <span className="tk-line-warn">SIGKILL (137)</span>
                  </div>
                  <div className="tk-ram-meter">
                    <span className="is-oom" style={{ width: "100%" }} />
                  </div>
                </div>
              </div>
            </div>
          </article>

          <article className="card card--row span-6 m-nolift">
            <h3>Streams C++ logs live via Bun</h3>
            <p>
              A lightweight TypeScript server launches the compiled binary and
              pushes every terminal line over WebSockets.
            </p>
            <div className="panel panel--flush">
              <div className="dg" data-ground="dark" data-diagram={STACK_DIAGRAM} />
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
