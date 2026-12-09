import { KNOWLEDGE_VERSION } from '@dss/core-graph';
import { STUDIO_CLIENT_JS } from './ui-client.js';

export function renderStudioHtml(options?: { sessionToken?: string }): string {
  const sessionMeta = options?.sessionToken
    ? `\n  <meta name="dss-studio-session" content="${options.sessionToken.replace(/"/g, '&quot;')}" />`
    : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />${sessionMeta}
  <link rel="icon" href="data:," />
  <title>Design System Studio — Authoring Workbench</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #0B0C0E;
      --panel: #12151B;
      --panel-alt: #171B22;
      --border: #242A35;
      --ink: #EAECEF;
      --muted: #98A2B3;
      --accent: #3B82F6;
      --accent-strong: #2563EB;
      --amber: #E2A83B;
      --ok: #34D399;
      --warn: #E2A83B;
      --err: #F87171;
      --radius-sm: 2px;
      --radius-md: 4px;
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Apple SD Gothic Neo", "Noto Sans KR", "Hiragino Sans", sans-serif;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      height: 100%;
      background: var(--bg);
      color: var(--ink);
      font-family: var(--sans);
      font-size: 14px;
      line-height: 1.45;
      -webkit-font-smoothing: antialiased;
    }
    code { font-family: var(--mono); font-size: 12px; color: #D5E3F8; font-variant-numeric: tabular-nums; }
    .small { font-size: 12px; }
    .muted { color: var(--muted); }
    .ok { color: var(--ok); }
    .warn { color: var(--warn); }
    .err { color: var(--err); }
    .block { display: block; margin-bottom: 6px; word-break: break-all; }

    /* Q23 Instrument Workbench Shell */
    .workbench {
      display: grid;
      grid-template-rows: 48px minmax(0, 1fr) auto;
      height: 100vh;
      overflow: hidden;
    }
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 16px;
      background: var(--panel);
      border-bottom: 1px solid var(--border);
      gap: 12px;
    }
    .brand-group { display: flex; align-items: center; gap: 10px; }
    .brand-mark {
      width: 24px; height: 24px; border-radius: var(--radius-sm);
      background: var(--panel-alt);
      border: 1px solid var(--border);
      display: inline-flex; align-items: center; justify-content: center;
      color: var(--ink);
    }
    .brand-title { font-weight: 700; letter-spacing: -0.015em; }
    .workbench-badge {
      font-family: var(--mono);
      font-size: 11px; padding: 2px 7px; border-radius: var(--radius-sm);
      background: var(--bg); border: 1px solid var(--border); color: var(--muted);
      font-variant-numeric: tabular-nums;
    }
    .topbar-right { display: flex; align-items: center; gap: 10px; }
    .operator-secret-input,
    .operator-name-input {
      width: 136px;
      padding: 4px 8px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--ink);
      font-family: var(--mono);
      font-size: 11px;
    }
    .sse-pill {
      font-family: var(--mono);
      font-size: 11px; padding: 2px 8px; border-radius: var(--radius-sm);
      border: 1px solid var(--border); background: var(--bg); color: var(--muted);
      font-variant-numeric: tabular-nums;
    }
    .sse-pill[data-connected="true"] { border-color: rgba(52,211,153,.45); color: var(--ok); }

    .body-grid {
      display: grid;
      grid-template-columns: 224px 1fr 310px;
      min-height: 0;
      overflow: hidden;
    }
    .left-rail {
      background: var(--panel);
      border-right: 1px solid var(--border);
      padding: 12px 10px;
      display: flex;
      flex-direction: column;
      gap: 2px;
      overflow-y: auto;
    }
    .rail-section-label {
      font-family: var(--mono);
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--muted);
      padding: 10px 8px 4px;
    }
    .nav-btn {
      display: flex;
      align-items: center;
      justify-content: space-between;
      width: 100%;
      text-align: left;
      background: transparent;
      border: 1px solid transparent;
      border-left: 2px solid transparent;
      color: var(--muted);
      padding: 8px 10px;
      border-radius: var(--radius-sm);
      cursor: pointer;
      font-size: 13px;
      font-weight: 500;
    }
    .nav-btn:hover { background: var(--panel-alt); color: var(--ink); }
    .nav-btn:focus-visible, .btn:focus-visible, .bottom-tab-btn:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 1px;
    }
    .nav-btn.active {
      background: var(--panel-alt);
      border-color: var(--border);
      border-left-color: var(--accent);
      color: var(--ink);
      font-weight: 600;
    }

    .center-canvas {
      padding: 16px 20px;
      overflow-y: auto;
      background: var(--bg);
    }
    .right-inspector {
      background: var(--panel);
      border-left: 1px solid var(--border);
      padding: 14px;
      overflow-y: auto;
    }
    .inspector-title {
      font-family: var(--mono);
      font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em;
      color: var(--muted); margin-bottom: 10px;
    }
    .inspector-section {
      margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--border);
    }

    .bottom-bar {
      background: var(--panel);
      border-top: 1px solid var(--border);
      display: grid;
      grid-template-columns: auto 1fr;
      align-items: center;
      padding: 6px 14px;
      gap: 14px;
      min-height: 58px;
    }
    .bottom-tabs { display: flex; gap: 6px; }
    .bottom-tab-btn {
      background: var(--bg); border: 1px solid var(--border); color: var(--muted);
      padding: 4px 10px; border-radius: var(--radius-sm); font-family: var(--mono); font-size: 11px; cursor: pointer;
    }
    .bottom-tab-btn.active { background: var(--panel-alt); color: var(--ink); border-color: var(--accent); }
    .bottom-drawer-content {
      font-family: var(--mono); font-size: 12px; color: var(--muted); max-height: 96px; overflow-y: auto; overflow-wrap: anywhere;
    }

    /* Instrument Controls & Hairline Panels */
    .panel {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      padding: 16px;
      margin-bottom: 12px;
    }
    .panel-head {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      margin-bottom: 12px;
      padding-bottom: 10px;
      border-bottom: 1px solid var(--border);
    }
    .panel-head h2, .panel-head h3 { margin: 0; font-size: 15px; letter-spacing: -0.01em; }
    .panel-subhead { font-family: var(--mono); font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; font-weight: 700; color: var(--muted); margin-bottom: 8px; }
    .form-grid {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
      gap: 10px; margin-bottom: 12px;
    }
    label.field { display: flex; flex-direction: column; gap: 5px; font-size: 12px; color: var(--muted); }
    input[type="text"], textarea, select {
      background: var(--bg); color: var(--ink); border: 1px solid var(--border);
      border-radius: var(--radius-sm); padding: 8px 10px; font-family: inherit; font-size: 13px;
    }
    textarea { min-height: 64px; resize: vertical; }
    input[type="color"] { width: 48px; height: 34px; border: 1px solid var(--border); background: transparent; border-radius: var(--radius-sm); cursor: pointer; }
    input[type="range"] { accent-color: var(--accent); }
    .btn {
      background: var(--panel-alt); color: var(--ink); border: 1px solid var(--border);
      border-radius: var(--radius-md); padding: 8px 13px; font-size: 13px; font-weight: 600; cursor: pointer;
    }
    .btn:hover:not(:disabled) { border-color: var(--accent); }
    .btn:disabled { opacity: 0.45; cursor: not-allowed; }
    .btn-primary { background: var(--accent-strong); border-color: var(--accent); color: #FFFFFF; }
    .btn-sm { padding: 5px 10px; font-size: 12px; }
    .inline-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }

    .pill {
      display: inline-block; padding: 2px 6px; border-radius: var(--radius-sm);
      background: var(--bg); border: 1px solid var(--border); color: var(--ink);
      font-family: var(--mono); font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums;
    }
    .chip {
      display: inline-block; padding: 2px 7px; border-radius: var(--radius-sm);
      background: var(--bg); border: 1px solid var(--border);
      font-family: var(--mono); font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums;
    }
    .token-chip-row { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
    .badge {
      display: inline-block; padding: 2px 7px; border-radius: var(--radius-sm);
      border: 1px solid var(--border); font-family: var(--mono); font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums;
    }
    .badge, .data-table th, .source-head h4 { overflow-wrap: break-word; }
    .badge-ok { background: rgba(52,211,153,.12); border-color: rgba(52,211,153,.35); color: var(--ok); }
    .badge-warn { background: rgba(226,168,59,.14); border-color: rgba(226,168,59,.4); color: var(--warn); }
    .badge-muted { background: var(--bg); color: var(--muted); }
    .badge-status-approved { background: rgba(52,211,153,.16); border-color: rgba(52,211,153,.35); color: var(--ok); }
    .badge-status-rejected { background: rgba(248,113,113,.16); border-color: rgba(248,113,113,.35); color: var(--err); }
    .badge-status-pending, .badge-status-discussing, .badge-status-on_hold, .badge-status-needs_improvement {
      background: rgba(226,168,59,.14); border-color: rgba(226,168,59,.4); color: var(--warn);
    }

    .telemetry-strip {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
      border: 1px solid var(--border); background: var(--bg); border-radius: var(--radius-md);
      margin-bottom: 12px;
    }
    .telemetry-cell { padding: 10px 12px; border-right: 1px solid var(--border); }
    .telemetry-cell:last-child { border-right: none; }
    .telemetry-label { font-family: var(--mono); font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
    .telemetry-value { font-family: var(--mono); font-size: 13px; font-weight: 700; margin-top: 3px; font-variant-numeric: tabular-nums; color: var(--ink); }

    .alert { padding: 10px 12px; border-radius: var(--radius-md); font-size: 13px; margin-bottom: 10px; border: 1px solid var(--border); }
    .alert-ok { background: rgba(52,211,153,.08); border-color: rgba(52,211,153,.35); }
    .alert-warn { background: rgba(226,168,59,.1); border-color: rgba(226,168,59,.4); color: #F5E1B8; }
    .alert-error { background: rgba(248,113,113,.12); border-color: rgba(248,113,113,.45); color: #FECACA; }
    .alert-muted { background: var(--panel); color: var(--muted); }
    .empty-state {
      padding: 24px; text-align: center; color: var(--muted);
      border: 1px dashed var(--border); border-radius: var(--radius-md);
    }

    /* Directions */
    .directions-grid {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 12px;
    }
    .direction-card {
      background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 12px;
      display: flex; flex-direction: column; gap: 8px;
    }
    .direction-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
    .direction-card-head h4 { margin: 4px 0 0; font-size: 14px; }
    .proto-frame {
      width: 100%; height: 270px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: #fff;
    }
    .proto-frame.mobile { max-width: 390px; margin: 0 auto; }

    /* Foundations & Motion Stage */
    .foundations-live-stage {
      --preview-primary: #2563EB;
      --preview-radius: 4px;
      --preview-padding: 20px;
      --preview-font: system-ui, sans-serif;
      --preview-duration: 220ms;
      --preview-easing: cubic-bezier(0.2, 0.8, 0.2, 1);
      background: #F5F6F8;
      color: #0F172A;
      border-radius: var(--preview-radius);
      padding: var(--preview-padding);
      font-family: var(--preview-font);
      border: 1px solid #CBD5E1;
      margin-bottom: 12px;
    }
    .foundations-sample-btn {
      background: var(--preview-primary);
      color: #fff;
      border: none;
      border-radius: var(--preview-radius);
      padding: 10px 18px;
      font-weight: 600;
      font-family: var(--preview-font);
      cursor: pointer;
      transition: transform var(--preview-duration) var(--preview-easing), opacity var(--preview-duration) var(--preview-easing);
    }
    .foundations-sample-btn:hover { transform: translateY(-1px); opacity: 0.94; }
    .motion-track {
      margin-top: 12px; background: #E2E8F0; border-radius: var(--radius-sm); padding: 6px;
      position: relative; height: 40px; display: flex; align-items: center; overflow: hidden;
    }
    .motion-puck {
      width: 110px; height: 28px; border-radius: var(--preview-radius);
      background: var(--preview-primary); color: #fff; font-size: 12px; font-weight: 600;
      display: inline-flex; align-items: center; justify-content: center;
      transform: translateX(0);
      transition: transform var(--preview-duration) var(--preview-easing);
      will-change: transform;
    }
    .motion-puck.is-active { transform: translateX(180px); }

    /* Components split */
    .components-split { display: grid; grid-template-columns: 200px 1fr; gap: 14px; }
    .comp-group { margin-bottom: 12px; }
    .comp-group-title { font-family: var(--mono); font-size: 11px; color: var(--muted); margin-bottom: 4px; letter-spacing: 0.08em; }
    .comp-list-item {
      width: 100%; display: flex; justify-content: space-between; align-items: center;
      background: transparent; border: 1px solid transparent; color: var(--ink);
      padding: 7px 9px; border-radius: var(--radius-sm); cursor: pointer; font-size: 13px;
    }
    .comp-list-item.active { background: var(--panel-alt); border-color: var(--accent); }
    .comp-preview-toolbar { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
    .component-stage-canvas {
      min-height: 200px; border-radius: var(--radius-md); border: 1px solid var(--border);
      background: radial-gradient(circle at 1px 1px, #242A35 1px, #0E1015 0);
      background-size: 16px 16px;
      display: flex; align-items: center; justify-content: center; padding: 24px;
      margin-bottom: 12px;
    }

    /* Graph & Benchmarks & Tables */
    .stats-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 8px; margin-bottom: 12px; }
    .stat-card {
      background: var(--bg); border: 1px solid var(--border); border-radius: var(--radius-sm); padding: 10px;
      display: flex; flex-direction: column; gap: 2px;
    }
    .stat-card strong { font-family: var(--mono); font-variant-numeric: tabular-nums; font-size: 17px; }
    .graph-node-list { display: flex; flex-direction: column; gap: 6px; max-height: 360px; overflow-y: auto; }
    .graph-node-row {
      display: flex; align-items: center; gap: 10px; width: 100%; text-align: left;
      background: var(--bg); border: 1px solid var(--border); color: var(--ink);
      border-radius: var(--radius-sm); padding: 8px 10px; cursor: pointer;
    }
    .graph-node-row.active { border-color: var(--accent); background: var(--panel-alt); }
    .node-main { flex: 1; display: flex; flex-direction: column; min-width: 0; }
    .status-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
    .status-verified { background: var(--ok); }
    .status-stale { background: var(--warn); }
    .status-failed { background: var(--err); }
    .status-unknown { background: #64748B; }

    .sources-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 10px; margin-bottom: 14px; }
    .source-card, .conflict-card, .approval-card {
      background: var(--bg); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 12px; margin-bottom: 10px;
      min-width: 0; overflow-wrap: anywhere;
    }
    .source-card code { overflow-wrap: anywhere; word-break: break-word; }
    .source-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
    .source-head h4 { margin: 0; font-size: 14px; }

    .data-table { width: 100%; border-collapse: collapse; font-size: 12px; margin: 8px 0; }
    .data-table th, .data-table td {
      border-bottom: 1px solid var(--border); padding: 7px 8px; text-align: left; vertical-align: top;
    }
    .data-table th { font-family: var(--mono); font-size: 11px; text-transform: uppercase; color: var(--muted); font-weight: 600; }

    .kv-row code { overflow-wrap: break-word; }
    .kv-row { display: flex; justify-content: space-between; gap: 8px; padding: 4px 0; border-bottom: 1px solid rgba(36,42,53,.7); }
    .history-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 6px 0; border-bottom: 1px solid rgba(36,42,53,.7); font-size: 12px; }
    .mini-form { display: flex; gap: 6px; margin-top: 8px; }
    .mini-form input { flex: 1; min-width: 0; }

    .toast {
      position: fixed; right: 18px; bottom: 72px; z-index: 50;
      background: var(--panel-alt); color: var(--ink); border: 1px solid var(--accent);
      padding: 10px 14px; border-radius: var(--radius-md); font-size: 13px;
      opacity: 0; pointer-events: none; transition: opacity 160ms ease;
    }
    .toast.visible { opacity: 1; }
    .toast[data-tone="error"] { border-color: var(--err); background: #2D1418; }
    .toast[data-tone="ok"] { border-color: var(--ok); }

    @media (max-width: 900px) {
      .workbench { height: auto; min-height: 100vh; overflow: visible; grid-template-rows: auto 1fr auto; grid-template-columns: minmax(0, 1fr); }
      .topbar { flex-wrap: wrap; padding: 10px 12px; gap: 8px; }
      .topbar-right, .panel-head, .bottom-tabs { flex-wrap: wrap; }
      .workbench-badge, #header-counts { display: none; }
      .body-grid { grid-template-columns: minmax(0, 1fr); overflow: visible; }
      .left-rail {
        flex-direction: row; flex-wrap: nowrap; overflow-x: auto;
        border-right: none; border-bottom: 1px solid var(--border);
        padding: 8px 10px; gap: 6px;
      }
      .rail-section-label { display: none; }
      .nav-btn { width: auto; white-space: nowrap; flex-shrink: 0; padding: 6px 10px; font-size: 12px; }
      .center-canvas { padding: 12px; overflow: visible; min-width: 0; }
      .components-split { grid-template-columns: minmax(0, 1fr); }
      .data-table { display: block; overflow-x: auto; }
      .toast { left: 12px; right: 12px; }
      .graph-node-row { flex-wrap: wrap; }
      .node-main { flex-basis: calc(100% - 18px); }
      code { overflow-wrap: anywhere; }
      .telemetry-cell { border-right: none; border-bottom: 1px solid var(--border); }
      .right-inspector { border-left: none; border-top: 1px solid var(--border); overflow: visible; }
      .bottom-bar { grid-template-columns: minmax(0, 1fr); padding: 8px 10px; gap: 6px; }
      .motion-puck.is-active { transform: translateX(80px); }
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; }
    }
  </style>
</head>
<body>
  <div class="workbench" data-studio-workbench="true">
    <header class="topbar">
      <div class="brand-group">
        <span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75"><rect x="3" y="3" width="18" height="18"/><line x1="12" y1="3" x2="12" y2="21"/><line x1="3" y1="12" x2="21" y2="12"/><rect x="14.5" y="5.5" width="4" height="4" fill="#E2A83B" stroke="none"/></svg></span>
        <span class="brand-title">Design System Studio</span>
        <span class="workbench-badge">Authoring Workbench · [SPEC] [WCAG AA]</span>
        <span id="header-system-name" class="pill">Loading…</span>
        <span id="header-system-version" class="pill">v1.0.0</span>
      </div>
      <div class="topbar-right">
        <span id="header-counts" class="small muted"></span>
        <input id="input-operator-name" data-testid="input-operator-name" class="operator-name-input" type="text" placeholder="Operator name" aria-label="Studio human operator name" autocomplete="off" />
        <input id="input-operator-secret" data-testid="input-operator-secret" class="operator-secret-input" type="password" placeholder="Operator code" aria-label="Studio operator secret" autocomplete="off" />
        <span id="sse-status-badge" class="sse-pill" data-connected="false">SSE Connecting</span>
        <button id="btn-header-undo" class="btn btn-sm" type="button" disabled>Undo (0)</button>
      </div>
    </header>

    <div class="body-grid">
      <nav class="left-rail" aria-label="Studio workflows">
        <div class="rail-section-label">Authoring Workflows</div>
        <button class="nav-btn active" type="button" data-tab-target="generate" data-testid="tab-generate">1. Generate &amp; Remix</button>
        <button class="nav-btn" type="button" data-tab-target="foundations" data-testid="tab-foundations">2. Foundations &amp; Motion</button>
        <button class="nav-btn" type="button" data-tab-target="components" data-testid="tab-components">3. Components &amp; Diff</button>
        <div class="rail-section-label">SSOT &amp; Intelligence</div>
        <button class="nav-btn" type="button" data-tab-target="graph" data-testid="tab-graph">4. Graph SSOT Explorer</button>
        <button class="nav-btn" type="button" data-tab-target="benchmarks" data-testid="tab-benchmarks">5. Benchmarks &amp; Knowledge</button>
        <div class="rail-section-label">Ecosystem &amp; Governance</div>
        <button class="nav-btn" type="button" data-tab-target="integrations" data-testid="tab-integrations">6. Figma &amp; Integrations</button>
        <button class="nav-btn" type="button" data-tab-target="approvals" data-testid="tab-approvals">7. Self-Improvement</button>
      </nav>

      <main class="center-canvas">
        <!-- 1. Generate & Remix -->
        <section data-tab-panel="generate">
          <div class="panel">
            <div class="panel-head">
              <h2>Direction Generation &amp; Full System Authoring</h2>
              <div class="inline-controls">
                <button id="btn-viewport-desktop" class="btn btn-sm" type="button">Desktop 1280px</button>
                <button id="btn-viewport-mobile" class="btn btn-sm" type="button">Mobile 390px</button>
              </div>
            </div>
            <label class="field" style="margin-bottom:10px;">
              Design Prompt (5-level specificity: vibe, service description, references, constraints, or existing assets)
              <textarea id="input-prompt" data-testid="input-prompt">20대 여성을 위한 미니멀하고 고급스러운 뷰티 커머스 디자인 시스템</textarea>
            </label>
            <div class="form-grid">
              <label class="field">System Name (optional)
                <input id="input-system-name" data-testid="input-system-name" type="text" autocomplete="off" placeholder="e.g. 한결 페이" />
              </label>
              <label class="field">Interview Mode
                <select id="select-mode" data-testid="select-mode">
                  <option value="guided" selected>Guided (Default 3-7 Qs)</option>
                  <option value="quick">Quick</option>
                  <option value="deep">Deep</option>
                  <option value="autonomous">Autonomous</option>
                </select>
              </label>
              <label class="field">Domain
                <select id="select-domain" data-testid="select-domain">
                  <option value="beauty-commerce" selected>Beauty Commerce</option>
                  <option value="fintech">Fintech</option>
                  <option value="commerce">Commerce</option>
                  <option value="b2b-saas">B2B SaaS</option>
                  <option value="game">Game</option>
                  <option value="universal">Universal</option>
                </select>
              </label>
              <label class="field">Culture / Locale
                <select id="select-locale" data-testid="select-locale">
                  <option value="ko-KR" selected>ko-KR (한국어)</option>
                  <option value="ja-JP">ja-JP (日本語)</option>
                  <option value="en-US">en-US (English)</option>
                </select>
              </label>
              <label class="field">Archetype Direction
                <select id="select-archetype" data-testid="select-archetype">
                  <option value="atelier">atelier — Swiss-Japanese Lookbook</option>
                  <option value="ledger">ledger — Swiss Tabular Ledger</option>
                  <option value="press">press — Broadsheet Typography</option>
                  <option value="instrument" selected>instrument — Telemetry Console</option>
                  <option value="nordic">nordic — Scandinavian Daylight</option>
                  <option value="brutalist">brutalist — Structural Grid</option>
                  <option value="glass">glass — Calibrated Translucent</option>
                </select>
              </label>
              <label class="field">References (comma-separated URLs/repos)
                <input id="input-references" data-testid="input-references" type="text" placeholder="https://github.com/..., Figma URL" />
              </label>
            </div>
            <div class="inline-controls">
              <button id="btn-generate-directions" data-testid="btn-generate-directions" class="btn btn-primary" type="button">Generate 3 Directions</button>
              <button id="btn-generate-system" data-testid="btn-generate-system" class="btn" type="button">Generate Full System</button>
            </div>
          </div>

          <div id="design-md-status-banner" class="alert alert-warn" data-testid="design-md-status-banner">
            <strong>[DRAFT]</strong> Draft (no DESIGN.md) — Generate or attach a declared <code>DESIGN.md</code> before shipping.
          </div>
          <div id="anti-slop-summary-strip" class="telemetry-strip" data-testid="anti-slop-summary-strip">
            <div class="telemetry-cell"><div class="telemetry-label">Archetype</div><div class="telemetry-value" id="strip-archetype">instrument</div></div>
            <div class="telemetry-cell"><div class="telemetry-label">67-Check Contract</div><div class="telemetry-value" id="strip-check-split">25 auto / 42 evidence</div></div>
            <div class="telemetry-cell"><div class="telemetry-label">Honest Verdict</div><div class="telemetry-value" id="strip-verdict">INCOMPLETE</div></div>
            <div class="telemetry-cell"><div class="telemetry-label">Evidence Gate</div><div class="telemetry-value" id="strip-evidence">320 / 768 / 1440 / 1920 pending</div></div>
          </div>

          <div class="panel" id="anti-slop-workbench-panel">
            <div class="panel-head">
              <h3>Anti-Slop 67-Check Audit &amp; DESIGN.md Contract</h3>
              <div class="inline-controls">
                <button id="btn-anti-slop-audit" data-testid="btn-anti-slop-audit" class="btn btn-sm btn-primary" type="button">Run 67-Check Audit</button>
                <button id="btn-anti-slop-fix" data-testid="btn-anti-slop-fix" class="btn btn-sm" type="button">Preview Fixes (Dry-Run)</button>
                <button id="btn-generate-design-md" data-testid="btn-generate-design-md" class="btn btn-sm" type="button">Generate DESIGN.md</button>
              </div>
            </div>
            <div id="anti-slop-audit-readout" class="small muted">Run an audit to inspect the 6-contract (D12/S12/W10/A12/M10/E11) breakdown or generate a live DESIGN.md preview.</div>
            <pre id="design-md-preview" class="code-box" style="margin-top:10px;max-height:220px;overflow:auto;" hidden></pre>
          </div>

          <div id="generated-bundle-banner" class="alert alert-ok" hidden></div>
          <div id="generate-diversity-banner" class="alert alert-ok" hidden></div>
          <div id="directions-grid" class="directions-grid" style="margin-bottom:14px;"></div>

          <div id="remix-controls" class="panel" hidden>
            <div class="panel-head"><h3>Partial Direction Remix (Q16)</h3></div>
            <div class="form-grid">
              <label class="field">Atmosphere <select id="remix-atmosphere"></select></label>
              <label class="field">Buttons <select id="remix-buttons"></select></label>
              <label class="field">Cards <select id="remix-cards"></select></label>
              <label class="field">Motion <select id="remix-motion"></select></label>
              <label class="field">Motion Feel
                <select id="remix-motion-adj">
                  <option value="more-restrained">More Restrained</option>
                  <option value="keep">Keep</option>
                  <option value="more-expressive">More Expressive</option>
                </select>
              </label>
            </div>
            <button id="btn-remix" data-testid="btn-remix" class="btn" type="button">Remix Selected Traits</button>
            <div id="remix-result" style="margin-top:12px;" hidden></div>
          </div>

          <div class="panel">
            <div class="panel-head"><h3>Emotional Feedback Interpreter (Q17)</h3></div>
            <div class="inline-controls">
              <input id="input-feedback" data-testid="input-feedback" type="text" style="flex:1;min-width:240px;" value="뭔가 답답해. 좀 더 쫀득한 인터랙션으로" placeholder="e.g. 너무 AI가 만든 것 같아 / 뭔가 답답해 / 좀 더 일본 서비스스럽게" />
              <button id="btn-apply-feedback" data-testid="btn-apply-feedback" class="btn btn-primary" type="button">Apply Feedback</button>
            </div>
            <div id="feedback-result" style="margin-top:12px;" hidden></div>
          </div>
        </section>

        <!-- 2. Foundations & Motion -->
        <section data-tab-panel="foundations" hidden>
          <div class="panel">
            <div class="panel-head">
              <h2>Foundations &amp; Motion Direct Editor (Q24 · Q38)</h2>
              <div class="inline-controls">
                <button id="btn-save-token-edit" data-testid="btn-save-token-edit" class="btn btn-primary" type="button">Save Direct Edit</button>
                <button id="btn-undo-edit" data-testid="btn-undo-edit" class="btn" type="button">Undo</button>
              </div>
            </div>

            <div id="foundations-live-stage" class="foundations-live-stage">
              <h3 style="margin:0 0 6px;">Live Foundation &amp; Motion Preview</h3>
              <p style="margin:0 0 12px;color:#475569;font-size:13px;">Adjust brand color, border radius, typography, spacing, and motion tokens below — updates render instantly and persist directly into the shared SSOT.</p>
              <div class="inline-controls">
                <button type="button" class="foundations-sample-btn">Primary CTA Button</button>
                <button id="btn-play-motion" data-testid="btn-play-motion" type="button" class="btn btn-sm" style="background:#0f172a;color:#fff;">Trigger Motion Demo</button>
                <span id="motion-stage-meta" class="small" style="color:#334155;"></span>
                <span id="motion-fps-readout" data-testid="motion-fps-readout" class="small" style="color:#0f172a;font-weight:600;font-variant-numeric:tabular-nums;">rAF: ready</span>
              </div>
              <div class="motion-track">
                <div id="motion-demo-puck" class="motion-puck">Motion Cue</div>
              </div>
            </div>

            <div class="form-grid">
              <label class="field"><span>Brand Primary Color (<code id="input-primary-color-hex">#2563EB</code>)</span>
                <input id="input-primary-color" data-testid="input-primary-color" type="color" value="#2563EB" />
              </label>
              <label class="field"><span>Border Radius (<code id="input-radius-val">10px</code>)</span>
                <input id="input-radius" data-testid="input-radius" type="range" min="0" max="28" value="10" />
              </label>
              <label class="field"><span>Card Spacing Scale (<code id="input-spacing-val">20px</code>)</span>
                <input id="input-spacing" data-testid="input-spacing" type="range" min="8" max="40" value="20" />
              </label>
              <label class="field"><span>Body Font Stack</span>
                <select id="select-font-family" data-testid="select-font-family">
                  <option value="Pretendard Variable, Inter, system-ui, sans-serif">Pretendard Variable / Inter</option>
                  <option value="Noto Sans JP, Hiragino Sans, system-ui, sans-serif">Noto Sans JP / Hiragino</option>
                  <option value="Georgia, Noto Serif KR, serif">Editorial Serif Stack</option>
                  <option value="IBM Plex Sans, system-ui, sans-serif">IBM Plex Sans</option>
                </select>
              </label>
              <label class="field"><span>Motion Duration (<code id="input-motion-duration-val">220ms</code>)</span>
                <input id="input-motion-duration" data-testid="input-motion-duration" type="range" min="80" max="600" step="10" value="220" />
              </label>
              <label class="field">Motion Easing
                <select id="select-motion-easing" data-testid="select-motion-easing">
                  <option value="cubic-bezier(0.2, 0.8, 0.2, 1)">Responsive Decelerate</option>
                  <option value="cubic-bezier(0.34, 1.56, 0.64, 1)">Spring Tactile</option>
                  <option value="cubic-bezier(0.4, 0, 0.2, 1)">Standard Material</option>
                  <option value="linear">Linear</option>
                </select>
              </label>
              <label class="field">Playback Speed
                <select id="select-motion-speed" data-testid="select-motion-speed">
                  <option value="2">2.0x Fast</option>
                  <option value="1" selected>1.0x Normal</option>
                  <option value="0.5">0.5x Slow Inspect</option>
                  <option value="0.25">0.25x Frame Inspect</option>
                </select>
              </label>
              <label class="field">Accessibility
                <span class="inline-controls" style="padding-top:6px;">
                  <input id="toggle-reduced-motion" data-testid="toggle-reduced-motion" type="checkbox" />
                  <span>Reduced Motion Mode</span>
                </span>
              </label>
            </div>
          </div>
        </section>

        <!-- 3. Components & Diff -->
        <section data-tab-panel="components" hidden>
          <div class="panel">
            <div class="panel-head"><h2>Components, Patterns, Domain &amp; Templates</h2></div>
            <div class="components-split">
              <div id="components-list"></div>
              <div id="component-live-preview"></div>
            </div>
          </div>
        </section>

        <!-- 4. Graph SSOT Explorer -->
        <section data-tab-panel="graph" hidden>
          <div class="panel">
            <div class="panel-head"><h2>Graph SSOT Explorer (Q56)</h2></div>
            <div id="graph-stats-bar" class="stats-row"></div>
            <div class="inline-controls" style="margin-bottom:10px;">
              <button class="btn btn-sm active" type="button" data-graph-status="all" data-testid="filter-graph-all">All</button>
              <button class="btn btn-sm" type="button" data-graph-status="verified" data-testid="filter-graph-verified">Verified</button>
              <button class="btn btn-sm" type="button" data-graph-status="stale" data-testid="filter-graph-stale">Stale</button>
              <button class="btn btn-sm" type="button" data-graph-status="failed" data-testid="filter-graph-failed">Failed</button>
              <button class="btn btn-sm" type="button" data-graph-status="unknown" data-testid="filter-graph-unknown">Unknown</button>
            </div>
            <div class="inline-controls" style="margin-bottom:12px;">
              <input id="input-graph-query" data-testid="input-graph-query" type="text" style="flex:1;" placeholder="e.g. 검증되지 않은 기능만 보여줘 / Why was Q23 decided? / What breaks if I delete Button?" />
              <button id="btn-graph-query" data-testid="btn-graph-query" class="btn btn-primary" type="button">Run Query</button>
            </div>
            <div id="graph-nl-result" class="alert alert-ok" hidden></div>
            <div id="graph-node-list" class="graph-node-list"></div>
          </div>
        </section>

        <!-- 5. Benchmarks & Knowledge -->
        <section data-tab-panel="benchmarks" hidden>
          <div class="panel">
            <div class="panel-head"><h2>Benchmark Knowledge Catalog (knowledge/v${KNOWLEDGE_VERSION})</h2></div>
            <div id="benchmarks-summary-bar" class="stats-row"></div>
            <div id="benchmark-sources-grid" class="sources-grid"></div>
          </div>

          <div class="panel">
            <div class="panel-head">
              <h3>Component Cross-Comparison Matrix (Q42)</h3>
              <select id="select-compare-component" data-testid="select-compare-component"></select>
            </div>
            <div id="benchmark-compare-table"></div>
          </div>

          <div class="panel">
            <div class="panel-head"><h3>Custom Benchmark Registration (Q45 Visibility Isolation)</h3></div>
            <div id="custom-benchmarks-list" style="margin-bottom:10px;"></div>
            <form id="form-register-benchmark">
              <div class="form-grid">
                <label class="field">Slug <input id="input-bm-slug" type="text" required placeholder="acme-ui" /></label>
                <label class="field">Name <input id="input-bm-name" type="text" required placeholder="Acme Internal UI" /></label>
                <label class="field">Source Kind
                  <select id="select-bm-kind">
                    <option value="github-repo">github-repo</option>
                    <option value="local-library">local-library</option>
                    <option value="service-reference">service-reference</option>
                  </select>
                </label>
                <label class="field">Location / URL <input id="input-bm-location" type="text" required placeholder="https://github.com/org/repo" /></label>
                <label class="field">Visibility Boundary
                  <select id="select-bm-visibility">
                    <option value="private">private (Company Internal)</option>
                    <option value="personal">personal</option>
                    <option value="public">public</option>
                  </select>
                </label>
                <label class="field">Notes <input id="input-bm-notes" type="text" placeholder="Design principles to learn" /></label>
              </div>
              <button class="btn btn-primary" type="submit" data-testid="btn-register-benchmark">Register Custom Benchmark</button>
            </form>
          </div>
        </section>

        <!-- 6. Figma & Integrations -->
        <section data-tab-panel="integrations" hidden>
          <div class="panel">
            <div class="panel-head"><h2>Figma Flow Integration &amp; Permission Guardrails (Q9 · Q28)</h2></div>
            <div class="inline-controls" style="margin-bottom:12px;">
              <label><input id="toggle-figma-read" data-testid="toggle-figma-read" type="checkbox" /> readEnabled</label>
              <label><input id="toggle-figma-write" data-testid="toggle-figma-write" type="checkbox" /> writeEnabled</label>
              <label><input id="toggle-figma-livesync" data-testid="toggle-figma-livesync" type="checkbox" /> liveSyncEnabled</label>
            </div>
            <div class="inline-controls" style="margin-bottom:12px;">
              <select id="select-figma-mode">
                <option value="live-sync">Live Change Sync (Ingest)</option>
                <option value="write-plan">Native Edit Plan (Write)</option>
              </select>
              <label class="small"><input id="toggle-figma-conflict" type="checkbox" checked /> Simulate Concurrent Code Conflict</label>
              <button id="btn-figma-sync" data-testid="btn-figma-sync" class="btn btn-primary" type="button">Test Figma Write/Sync</button>
            </div>
            <div id="figma-sync-status"></div>
            <div class="panel-subhead" style="margin-top:12px;">SSOT Merge Conflicts</div>
            <div id="figma-conflicts-list"></div>
          </div>

          <div class="panel">
            <div class="panel-head"><h3>External Adapter &amp; Extension Registry</h3></div>
            <div id="extensions-list" style="margin-bottom:12px;"></div>
            <form id="form-register-extension" class="inline-controls">
              <input id="input-ext-id" type="text" required placeholder="ext-id (e.g. token-css-exporter)" />
              <input id="input-ext-name" type="text" required placeholder="Extension Name" />
              <select id="select-ext-kind">
                <option value="exporter">exporter</option>
                <option value="validator">validator</option>
                <option value="style">style</option>
                <option value="type">type</option>
                <option value="consumer">consumer</option>
              </select>
              <button class="btn" type="submit" data-testid="btn-register-extension">Register Extension</button>
            </form>
          </div>

          <div class="panel">
            <div class="panel-head">
              <h3>AI Consumer Project Violation Audit (Q26)</h3>
              <button id="btn-ai-audit" data-testid="btn-ai-audit" class="btn btn-primary" type="button">Run AI Consumer Audit</button>
            </div>
            <div id="ai-audit-result"></div>
          </div>

          <div class="panel" id="npm-publish-panel" data-testid="npm-publish-panel">
            <div class="panel-head">
              <h3>npm Package &amp; Opt-In Publish (Private-Locked Default)</h3>
              <span class="pill">Manual Human Opt-In Only</span>
            </div>
            <div class="form-grid" style="margin-bottom:10px;">
              <label class="field">Target Bundle Dir (confined to workspace/projectDir)
                <input id="input-npm-bundle-dir" type="text" placeholder="Auto-filled after Generate Full System" />
              </label>
              <label class="field">Package Name
                <input id="input-npm-package-name" type="text" placeholder="@org/design-system" />
              </label>
              <label class="field">Human Operator ID
                <input id="input-npm-operator" type="text" placeholder="Your full name (e.g. Aiko Tanaka)" />
              </label>
            </div>
            <div class="inline-controls" style="margin-bottom:10px;">
              <button id="btn-npm-prepare" data-testid="btn-npm-prepare" class="btn btn-sm" type="button">1. Prepare Package</button>
              <button id="btn-npm-dry-run" data-testid="btn-npm-dry-run" class="btn btn-sm btn-primary" type="button">2. Dry-Run Plan</button>
              <button id="btn-npm-issue-token" data-testid="btn-npm-issue-token" class="btn btn-sm" type="button">3. Issue Human Token</button>
              <label class="small"><input id="toggle-npm-opt-in" type="checkbox" /> I explicitly approve npm publish</label>
              <button id="btn-npm-publish" data-testid="btn-npm-publish" class="btn btn-sm" type="button">4. Verify Opt-In Publish (Dry-Run)</button>
            </div>
            <div id="npm-publish-result" class="small muted">Packages default to <code>"private": true</code>. Run Prepare + Dry-Run before any manual opt-in publish.</div>
          </div>
        </section>

        <!-- 7. Self-Improvement & Approvals -->
        <section data-tab-panel="approvals" hidden>
          <div class="panel">
            <div class="panel-head">
              <h2>Self-Improvement Loop &amp; Approval Reports (Q59 · Q62)</h2>
              <button id="btn-improve-scan" data-testid="btn-improve-scan" class="btn btn-primary" type="button">Run Self-Improvement Scan</button>
            </div>
            <div id="approval-reports-list"></div>
          </div>

          <div class="panel">
            <div class="panel-head"><h3>Q66 Longitudinal Cohort Metrics Trend</h3></div>
            <div id="cohort-metrics-panel"></div>
          </div>

          <div class="panel">
            <div class="panel-head"><h3>Q67 External Project Self-Improvement Opt-In (Scope B)</h3></div>
            <label class="inline-controls" style="margin-bottom:8px;">
              <input id="toggle-external-opt-in" data-testid="toggle-external-opt-in" type="checkbox" />
              <strong>Enable Scope B Self-Improvement for External Consumer Project</strong>
            </label>
            <div id="external-opt-in-meta" class="small muted"></div>
          </div>
        </section>
      </main>

      <aside class="right-inspector" aria-label="Inspector">
        <div class="inspector-title">Live Inspector · Properties / Variants / States / Tokens</div>
        <div id="right-inspector-body"></div>
      </aside>
    </div>

    <footer class="bottom-bar">
      <div class="bottom-tabs">
        <button class="bottom-tab-btn active" type="button" data-bottom-tab="changes">Changes</button>
        <button class="bottom-tab-btn" type="button" data-bottom-tab="history">History</button>
        <button class="bottom-tab-btn" type="button" data-bottom-tab="compare">Compare</button>
        <button class="bottom-tab-btn" type="button" data-bottom-tab="validation">Validation</button>
      </div>
      <div id="bottom-drawer-content" class="bottom-drawer-content" role="region" aria-label="Workbench details" tabindex="0">Initializing Studio workspace…</div>
    </footer>
  </div>

  <div id="studio-toast" class="toast" role="status" aria-live="polite"></div>

  <script>${STUDIO_CLIENT_JS}</script>
</body>
</html>`;
}
