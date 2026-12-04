export function FooterClose() {
  return (
    <footer
      className="footer closing footer--dark ground-inverse"
      id="contact"
      aria-labelledby="close-h"
    >
      <div className="wrap">
        <div className="closing__cta close--word">
          <div className="section-head--split">
            <div>
              <h2 id="close-h">Inspect every syscall in one run</h2>
              <p className="t-lead">
                Launch the live Bun orchestrator locally or simulate the kernel
                walkthrough directly in your browser.
              </p>
            </div>
            <a className="btn btn--primary" href="#workbench">
              Run a container
              <svg className="m-arrow" viewBox="0 0 12 12" aria-hidden="true">
                <path className="m-arrow__stem" d="M1 6h8" />
                <path className="m-arrow__head" d="M4.5 2.5 8 6l-3.5 3.5" />
              </svg>
            </a>
          </div>
          <p className="close__word" aria-hidden="true">
            Trishanku
          </p>
        </div>

        <div className="closing__links">
          <div className="grid">
            <div className="span-4 stack-4">
              <a className="nav__logo" href="#top">
                Trishanku
              </a>
              <p className="footer__lede">
                Bare-metal Linux container runtime engine built in C++20. Run locally with pnpm run dev for live kernel execution.
              </p>
            </div>

            <div className="span-2 footer__col">
              <h3>Story</h3>
              <ul>
                <li>
                  <a href="#story">Boot sequence</a>
                </li>
                <li>
                  <a href="#thesis">Core thesis</a>
                </li>
              </ul>
            </div>

            <div className="span-2 footer__col">
              <h3>Workbench</h3>
              <ul>
                <li>
                  <a href="#workbench">Container runner</a>
                </li>
                <li>
                  <a href="#workbench">Step simulator</a>
                </li>
              </ul>
            </div>

            <div className="span-2 footer__col">
              <h3>Source &amp; Docs</h3>
              <ul>
                <li>
                  <a
                    href="https://github.com/AvinashK47/trishanku"
                    target="_blank"
                    rel="noreferrer"
                  >
                    GitHub repo ↗
                  </a>
                </li>
                <li>
                  <a
                    href="https://github.com/AvinashK47/trishanku/blob/main/packages/runtime/src/main.cpp"
                    target="_blank"
                    rel="noreferrer"
                  >
                    C++20 main.cpp ↗
                  </a>
                </li>
              </ul>
            </div>

            <div className="span-2 footer__col">
              <h3>Questions</h3>
              <ul>
                <li>
                  <a href="#faq">Design Q&amp;A</a>
                </li>
                <li>
                  <a href="#top">Back to top</a>
                </li>
              </ul>
            </div>
          </div>

          <div className="footer__legal">
            <span>Trishanku · Linux C++20 Container Runtime · 2026</span>
            <div className="socials" />
          </div>
        </div>
      </div>
    </footer>
  );
}
