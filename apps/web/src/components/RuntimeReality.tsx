export function RuntimeReality() {
  return (
    <>
      {/* Dealt scroll moment: word-highlight */}
      <section
        className="section statement bg-dots"
        id="thesis"
        data-moment="word-highlight"
        data-moment-opts='{"from": 0.94, "to": 0.62}'
        aria-label="Core engineering model"
        suppressHydrationWarning
      >
        <div className="wrap tk-thesis-wrap">
          <div className="tk-thesis-head">
            <span className="t-label muted">Core runtime principle</span>
            <span className="mono muted tk-hide-sm" style={{ fontSize: "13px" }}>
              Zero hypervisor · Native Linux syscalls
            </span>
          </div>

          <p className="mo-wh__text">
            A container is not a mini VM — it is one{" "}
            <strong>ordinary app</strong> wearing Linux blinders for privacy and
            strict fences for memory.
          </p>

          <div className="grid tk-thesis-pillars">
            <div className="span-4 tk-pillar">
              <span className="tk-pillar__num">PID 1</span>
              <p className="tk-pillar__title">Private namespace bubble</p>
              <p className="tk-pillar__desc">
                clone() isolates PIDs, hostname, and mounts without booting a guest OS.
              </p>
            </div>
            <div className="span-4 tk-pillar">
              <span className="tk-pillar__num">8.1 MB</span>
              <p className="tk-pillar__title">Atomic Alpine filesystem jail</p>
              <p className="tk-pillar__desc">
                pivot_root(2) swaps the mount root and detaches the host drive cleanly.
              </p>
            </div>
            <div className="span-4 tk-pillar">
              <span className="tk-pillar__num">0 MB</span>
              <p className="tk-pillar__title">Zero-swap memory enforcement</p>
              <p className="tk-pillar__desc">
                memory.swap.max = 0 ensures page breaches trigger instant exit 137.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Host vs Sandbox reality comparison (includes df -h superblock truth) */}
      <section
        className="section bg-dots"
        id="primitives"
        style={{ "--hm": 2 } as React.CSSProperties}
        aria-labelledby="primitives-h"
      >
        <div className="wrap">
          <div className="section-head">
            <h2 id="primitives-h">
              Host PC vs Inside Container.{" "}
              <span className="muted">
                What actually changes when the walls close.
              </span>
            </h2>
          </div>

          <div role="table" aria-label="Host versus container behavior">
            <div className="grid tk-table-head" role="row">
              <span className="span-3" role="columnheader">
                Dimension
              </span>
              <span className="span-4" role="columnheader">
                Host OS (Arch Linux)
              </span>
              <span className="span-5" role="columnheader">
                Inside Trishanku Sandbox
              </span>
            </div>

            <div className="grid tk-table-row" role="row">
              <strong className="span-3" role="rowheader">
                Process IDs (ps aux)
              </strong>
              <span className="span-4" role="cell">
                Sees 200+ user and system daemons; container shell appears as PID 427575.
              </span>
              <span className="span-5 tk-sandbox-val" role="cell">
                Remounted /proc hides host processes; container runs cleanly as PID 1.
              </span>
            </div>

            <div className="grid tk-table-row" role="row">
              <strong className="span-3" role="rowheader">
                Filesystem root (/)
              </strong>
              <span className="span-4" role="cell">
                Full host NVMe directories including /home, /etc, and host pacman packages.
              </span>
              <span className="span-5 tk-sandbox-val" role="cell">
                Swapped atomically via pivot_root(2) to unpacked Alpine 3.20 (8.1 MB rootfs).
              </span>
            </div>

            <div className="grid tk-table-row" role="row">
              <strong className="span-3" role="rowheader">
                Memory &amp; swap caps
              </strong>
              <span className="span-4" role="cell">
                Shares system RAM and swap space across desktop applications.
              </span>
              <span className="span-5 tk-sandbox-val" role="cell">
                Bounded by memory.max + memory.swap.max=0; exceeding cap triggers exit 137.
              </span>
            </div>

            <div className="grid tk-table-row" role="row">
              <strong className="span-3" role="rowheader">
                Fork-bomb guard
              </strong>
              <span className="span-4" role="cell">
                System-wide ulimit permits thousands of concurrent threads.
              </span>
              <span className="span-5 tk-sandbox-val" role="cell">
                Leaf cgroup sets pids.max=64, rejecting extra clone or fork calls from the kernel.
              </span>
            </div>

            <div className="grid tk-table-row" role="row">
              <strong className="span-3" role="rowheader">
                Disk size (df -h)
              </strong>
              <span className="span-4" role="cell">
                Shows host NVMe partition capacity (/dev/nvme0n1p2, 467.8G).
              </span>
              <span className="span-5 tk-sandbox-val" role="cell">
                Still shows 467.8G because statvfs(&apos;/&apos;) reads the shared partition superblock while path escape stays blocked.
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Open FAQ for engineering & interviewer deep dives */}
      <section
        className="section bg-dots"
        id="faq"
        style={{ "--hm": 2 } as React.CSSProperties}
        aria-labelledby="faq-h"
      >
        <div className="wrap">
          <div className="grid grid--top">
            <div className="span-5">
              <div className="section-head">
                <h2 id="faq-h">Questions anyone would ask</h2>
                <p className="muted">
                  Plain-English answers to the four trickiest kernel bugs hit
                  while building Trishanku.
                </p>
              </div>
              <a className="link" href="#workbench">
                Test scenarios in the workbench
              </a>
            </div>

            <div className="faq span-6 start-7">
              <div className="faq__item">
                <h3>Why swap the root with pivot_root instead of chroot?</h3>
                <p>
                  chroot only changes folder names — a clever program can keep
                  an old folder handle open and escape. pivot_root switches the
                  real drive mount and unmounts your host disk completely.
                </p>
              </div>

              <div className="faq__item">
                <h3>Why pause the child process with a pipe?</h3>
                <p>
                  Without a pause signal, the new child might race ahead and
                  allocate memory before the parent finishes writing its cgroup
                  caps. Waiting for 1 byte guarantees limits lock first.
                </p>
              </div>

              <div className="faq__item">
                <h3>Why turn disk swap off (memory.swap.max = 0)?</h3>
                <p>
                  When physical RAM runs out, Linux quietly moves extra pages
                  onto your SSD instead of stopping the app. Setting swap to zero
                  triggers a clean OOM exit 137 right at the limit.
                </p>
              </div>

              <div className="faq__item">
                <h3>Why reset PATH inside the Alpine sandbox?</h3>
                <p>
                  Arch Linux keeps tools in /usr/bin, while Alpine BusyBox
                  links sit inside /bin. Resetting PATH prevents bare commands
                  like ls or uname from failing with exit 127.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
