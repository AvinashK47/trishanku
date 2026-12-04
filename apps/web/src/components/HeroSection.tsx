import { BracketSafeText } from "./BracketSafeText";
import ShinyText from "./ShinyText";

export function HeroSection() {
  return (
    <section
      className="hero hero--centred"
      data-enter=""
      aria-labelledby="hero-h"
      suppressHydrationWarning
    >
      <div className="wrap">
        <div className="hero-text">
          <div className="hero__c">
            <a className="pill" href="#story">
              <span>C++20 Runtime</span>
              <ShinyText
                text="Alpine 3.20 · Cgroups v2"
                color="#8891a1"
                shineColor="#5ab9fc"
                speed={3.2}
                className="muted"
              />
            </a>
            <h1 id="hero-h">Linux containers from bare syscalls</h1>
            <p className="hero__lead">
              A container isn&apos;t magic or a mini VM. It&apos;s an ordinary Linux
              app locked in a private room with a hard RAM cap, built from
              scratch in C++20.
            </p>
            <div className="btn-row">
              <a className="btn btn--primary" href="#workbench">
                Run a container
                <svg className="m-arrow" viewBox="0 0 12 12" aria-hidden="true">
                  <path className="m-arrow__stem" d="M1 6h8" />
                  <path className="m-arrow__head" d="M4.5 2.5 8 6l-3.5 3.5" />
                </svg>
              </a>
              <a className="btn btn--secondary" href="#story">
                See boot sequence
              </a>
            </div>
          </div>

          <div
            className="hero__window"
            data-fx="gradient-mesh"
            data-fx-seed="42"
            role="img"
            aria-label="Trishanku isolating a workload through pipe2, clone, cgroups v2, and pivot_root"
          >
            <div className="ly-piece tk-hero-frame" aria-hidden="true">
              <div className="tk-winbar">
                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                  <span className="tk-winbar__dots">
                    <i />
                    <i />
                    <i />
                  </span>
                  <span>trishanku-sandbox · Alpine 3.20</span>
                </div>
                <span className="tk-line-ok" style={{ whiteSpace: "nowrap" }}>
                  PID 1
                </span>
              </div>
              <div className="tk-hero-split">
                <div className="tk-hero-steps">
                  <div className="tk-hero-step">
                    <span>1. sync_pipe</span>
                    <b>pipe2</b>
                  </div>
                  <div className="tk-hero-step is-active">
                    <span>2. namespaces</span>
                    <b>clone()</b>
                  </div>
                  <div className="tk-hero-step">
                    <span>3. memory.max</span>
                    <b>16M / swap=0</b>
                  </div>
                  <div className="tk-hero-step">
                    <span>4. filesystem</span>
                    <b>pivot_root</b>
                  </div>
                </div>
                <div className="tk-hero-console" data-ly-steps="900">
                  <div className="tk-line-muted">
                    $ sudo trishanku --memory 32M /bin/exhaust_memory 16
                  </div>
                  <div className="tk-line-muted" data-step="">
                    <BracketSafeText text="[trishanku-parent] Child Host PID: 427575 -> cgroup.procs locked" />
                  </div>
                  <div className="tk-line-accent" data-step="">
                    🔱 Sandbox PID: 1 · Hostname: trishanku-sandbox · Root: Alpine 3.20
                  </div>
                  <div className="tk-line-ok" data-step="">
                    <BracketSafeText text="[exhaust_memory] Touched 16 MB inside 32M ceiling -> exited (0)" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
