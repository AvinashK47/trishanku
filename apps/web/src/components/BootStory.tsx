"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { BOOT_STAGES } from "../data/runtimeStory";
import { BracketSafeText } from "./BracketSafeText";
import SpotlightCard from "./SpotlightCard";
import StatusMark from "./StatusMark";

export function BootStory() {
  const [stageIdx, setStageIdx] = useState(0);
  const stage = BOOT_STAGES[stageIdx];

  return (
    <section
      className="section bg-dots"
      id="story"
      style={{ "--hm": 2 } as React.CSSProperties}
      aria-labelledby="story-h"
    >
      <div className="wrap">
        <div className="section-head">
          <h2 id="story-h">
            How a normal app becomes a container.{" "}
            <span className="muted">Five simple steps in order.</span>
          </h2>
        </div>

        <div
          className="tk-story-tabs"
          role="tablist"
          aria-label="Container boot stages"
        >
          {BOOT_STAGES.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={stageIdx === idx}
              onClick={() => setStageIdx(idx)}
              className="tk-story-tab"
            >
              <StatusMark
                status={idx < stageIdx ? "done" : idx === stageIdx ? "running" : "pending"}
                progress={idx === stageIdx ? 0.65 : undefined}
                size={13}
                strike={false}
                doneColor="#5ce0a8"
                color={stageIdx === idx ? "#0a0d14" : "#5ab9fc"}
              />
              <span>{s.shortLabel}</span>
            </button>
          ))}
        </div>

        <div className="tk-story-wrap">
          <div className="tk-story-left">
            <SpotlightCard
              theme="dark"
              spotlightColor="#5ab9fc"
              intensity={0.14}
              borderGlow={0.75}
              className="tk-story-card tk-spotlight"
              role="tabpanel"
            >
              <motion.div
                key={stage.id}
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16 }}
                style={{ display: "grid", gap: "var(--s-4)" }}
              >
                <h3>{stage.title}</h3>
                <p>{stage.summary}</p>
                <div className="tk-story-note">
                  <strong>Think of it like: </strong>
                  {stage.whyItMatters}
                </div>
              </motion.div>
            </SpotlightCard>

            <div className="tk-story-nav">
              <button
                type="button"
                className="tk-step-btn"
                disabled={stageIdx === 0}
                onClick={() => setStageIdx((i) => Math.max(0, i - 1))}
              >
                ← Previous
              </button>
              <span className="mono muted" style={{ fontSize: "13px" }}>
                Step {stageIdx + 1} of {BOOT_STAGES.length}
              </span>
              <button
                type="button"
                className="tk-step-btn"
                disabled={stageIdx === BOOT_STAGES.length - 1}
                onClick={() =>
                  setStageIdx((i) => Math.min(BOOT_STAGES.length - 1, i + 1))
                }
              >
                Next →
              </button>
            </div>
          </div>

          <div className="tk-story-right">
            <div
              className="tk-inspector"
              aria-label={`Kernel state inspector for ${stage.shortLabel}`}
            >
              <div className="tk-inspector__head">
                <span className="muted">
                  packages/runtime/src/{stage.fileRef}
                </span>
                <span className="tk-inspector__tag">{stage.syscall}</span>
              </div>

              <div className="tk-inspector__grid">
                <div className="tk-state-col">
                  <div className="tk-state-col__label">REAL PC SEES (HOST)</div>
                  {stage.hostState.map((item) => (
                    <div key={item.label} className="tk-kv">
                      <span>{item.label}</span>
                      <span className={item.highlight ? "is-hi" : ""}>
                        <BracketSafeText text={item.value} />
                      </span>
                    </div>
                  ))}
                </div>
                <div className="tk-state-col">
                  <div className="tk-state-col__label">SANDBOX SEES (CONTAINER)</div>
                  {stage.childState.map((item) => (
                    <div key={item.label} className="tk-kv">
                      <span>{item.label}</span>
                      <span className={item.highlight ? "is-hi" : ""}>
                        <BracketSafeText text={item.value} />
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <pre className="tk-code">
                <code>
                  <BracketSafeText text={stage.codeSnippet} />
                </code>
              </pre>
              <div className="tk-inspector__foot">
                <span>Syscall boundary: <strong style={{ color: "var(--ink)", fontWeight: 500 }}>{stage.syscall}</strong></span>
                <span className="tk-line-ok">Enforced in C++20</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
