import React from "react";

/**
 * Splits `[` into its own inline span so no single DOM Text node matches `[...]`,
 * preventing kit placeholder debug outlines on bracketed kernel/C++ output.
 */
export function BracketSafeText({ text }: { text: string }) {
  const parts = text.split("[");
  if (parts.length === 1) return <>{text}</>;

  return (
    <>
      {parts.map((part, idx) => (
        <React.Fragment key={idx}>
          {idx > 0 && <span>[</span>}
          {part}
        </React.Fragment>
      ))}
    </>
  );
}
