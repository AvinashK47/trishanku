import type { Metadata } from "next";
import Script from "next/script";
import { KitRuntimeLoader } from "../components/KitRuntimeLoader";
import "./globals.css";

export const metadata: Metadata = {
  title: "Trishanku: Bare-metal Linux container runtime in C++20",
  description:
    "Watch clone(), pivot_root(2), and cgroups v2 turn a host process into an Alpine jail, then run live or simulated containers in your browser.",
};

const PALETTE_CSS = `
:root {
  --p-bg: #0a0d14;
  --p-surface: #131824;
  --p-ink: #e9edf3;
  --p-muted: #8891a1;
  --p-accent: #5ab9fc;
  --p-accent-ink: #0a0d14;
  --p-action: #5ab9fc;
  --p-action-ink: #0a0d14;
  --p-inv-bg: #e9edf3;
  --p-inv-surface: #d7dbe1;
  --p-inv-ink: #0a0d14;
  --p-inv-muted: #54575f;
  --p-inv-accent: #0a0d14;
  --p-inv-accent-ink: #e9edf3;
  --p-inv-action: #0a0d14;
  --p-inv-action-ink: #e9edf3;
  --g-k: 0.72;
  --g-kl: 0.72;
  --g-kp: 0.56;
  --font-display: "Outfit", system-ui, sans-serif;
  --font-text: "Outfit", system-ui, sans-serif;
  --font-mono: "DM Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
  --display-weight: 400;
  --display-tracking: -0.03em;
  --display-tracking-xl: -0.04em;
  --ly-scale: 1;
}
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-type="software"
      data-radius="sharp"
      data-ground="sky"
      data-buttons="arrow"
      data-tone="dark"
      data-mode="dark"
      data-motion=""
      suppressHydrationWarning
    >
      <head>
        <meta name="site-kind" content="software" />
        <meta name="page-type" content="software" />
        <meta name="theme-color" content="#0a0d14" />
        <meta property="og:type" content="website" />
        <meta
          property="og:title"
          content="Trishanku: Bare-metal Linux container runtime in C++20"
        />
        <meta
          property="og:description"
          content="Interactive Linux container runtime visualizer, C++20 syscall story, and dual-mode sandbox workbench."
        />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Outfit:wght@400..700&family=DM+Mono:wght@400;500&display=swap"
          rel="stylesheet"
        />
        <link rel="stylesheet" href="/assets/system.css" />
        <link rel="stylesheet" href="/assets/ui/cards.css" />
        <link rel="stylesheet" href="/assets/motion/motion.css" />
        <link rel="stylesheet" href="/assets/backgrounds/backgrounds.css" />
        <link rel="stylesheet" href="/assets/layout/layout.css" />
        <link rel="stylesheet" href="/assets/icons/icon.css" />
        <link rel="stylesheet" href="/assets/ui/base.css" />
        <link rel="stylesheet" href="/assets/diagrams/diagram.css" />
        <style dangerouslySetInnerHTML={{ __html: PALETTE_CSS }} />
        <link rel="modulepreload" href="/assets/moments/moments.js" />
        <link rel="modulepreload" href="/assets/moments/lib.js" />
        <link
          rel="modulepreload"
          href="/assets/moments/word-highlight/moment.js"
        />
      </head>
      <body suppressHydrationWarning>
        {children}
        <KitRuntimeLoader />
        <Script src="/assets/backgrounds/backgrounds.js" strategy="afterInteractive" />
        <Script id="taste-mo-init" strategy="afterInteractive">
          {"document.documentElement.classList.add('mo-js');setTimeout(()=>document.documentElement.classList.add('mo-safe'),2500);"}
        </Script>
      </body>
    </html>
  );
}
