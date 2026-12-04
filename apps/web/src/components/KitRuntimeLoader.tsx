"use client";

import { useEffect } from "react";

const importExternal = new Function("u", "return import(u)") as (
  url: string
) => Promise<unknown>;

export function KitRuntimeLoader() {
  useEffect(() => {
    let cancelled = false;
    const html = document.documentElement;
    html.classList.add("m-enter", "mo-js");
    const enterTimer = setTimeout(() => html.classList.add("m-enter-done"), 700);
    const moTimer = setTimeout(() => html.classList.add("mo-safe"), 2500);

    async function boot() {
      try {
        await importExternal("/assets/system.js");
        if (cancelled) return;
        await importExternal("/assets/motion/motion.js");
        if (cancelled) return;
        await importExternal("/assets/layout/layout.js");
        if (cancelled) return;
        await importExternal("/assets/diagrams/mount.js");
      } catch (err) {
        console.warn("[trishanku-kit] init fallback:", err);
      }
    }

    boot();

    return () => {
      cancelled = true;
      clearTimeout(enterTimer);
      clearTimeout(moTimer);
    };
  }, []);

  return null;
}
