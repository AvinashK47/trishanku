export function Navbar() {
  return (
    <header className="nav">
      <div className="wrap nav__bar">
        <a className="skip-link" href="#top">
          Skip to content
        </a>
        <a className="nav__logo" href="#top">
          Trishanku
        </a>
        <nav className="nav__links" aria-label="Main">
          <div className="nav__item">
            <a className="nav__link" href="#story">
              Architecture{" "}
              <svg className="chev" viewBox="0 0 12 12" aria-hidden="true">
                <path
                  d="M3 4.5l3 3 3-3"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </a>
            <div className="nav__menu">
              <div className="wrap grid">
                <div className="menu-col span-3">
                  <p className="t-label">Kernel boot sequence</p>
                  <a href="#story">
                    Sync pipe and rootfs
                    <span>Blocks child on pipe2 lock</span>
                  </a>
                  <a href="#story">
                    Namespace isolation
                    <span>Forks PID, UTS, mount tables</span>
                  </a>
                  <a href="#story">
                    Cgroups v2 caps
                    <span>Enforces memory.max and pids.max</span>
                  </a>
                </div>
                <div className="menu-col span-3">
                  <p className="t-label">System primitives</p>
                  <a href="#isolation">
                    Alpine pivot_root jail
                    <span>Swaps host root via umount2</span>
                  </a>
                  <a href="#primitives">
                    Host vs container reality
                    <span>Inspects PID 1 and statvfs</span>
                  </a>
                  <a href="#faq">
                    Interview design Q&A
                    <span>Trade-offs in C++20 and Linux</span>
                  </a>
                </div>
                <a className="menu-card span-3 start-10" href="#workbench">
                  <div className="panel">
                    <div
                      className="stage stage--fade-br"
                      style={{ padding: "14px", fontFamily: "var(--font-mono)", fontSize: "13px" }}
                    >
                      <div className="tk-line-accent">$ /bin/exhaust_memory 32</div>
                      <div className="tk-line-muted">Cap: memory.max = 16M</div>
                      <div className="tk-line-warn">Result: SIGKILL (exit 137)</div>
                    </div>
                  </div>
                  <span className="t-card">Interactive kernel lab</span>
                  <span className="t-small muted">
                    Run live containers or step through every syscall
                  </span>
                </a>
              </div>
            </div>
          </div>
          <div className="nav__item">
            <a className="nav__link" href="#story">
              Story
            </a>
          </div>
          <div className="nav__item">
            <a className="nav__link" href="#workbench">
              Workbench
            </a>
          </div>
          <div className="nav__item">
            <a className="nav__link" href="#faq">
              Questions
            </a>
          </div>
        </nav>
        <div className="nav__actions">
          <a className="btn btn--primary" href="#workbench">
            Run a container
            <svg className="m-arrow" viewBox="0 0 12 12" aria-hidden="true">
              <path className="m-arrow__stem" d="M1 6h8" />
              <path className="m-arrow__head" d="M4.5 2.5 8 6l-3.5 3.5" />
            </svg>
          </a>
        </div>
        <button
          className="nav__toggle"
          type="button"
          aria-expanded="false"
          aria-label="Menu"
        >
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
            <path
              d="M2 5h14M2 13h14"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>
    </header>
  );
}
