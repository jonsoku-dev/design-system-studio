import type { KnowledgeCatalog } from '@dss/core-graph';
import { DEFAULT_OSS_BENCHMARKS } from './registry.js';

export type PermittedRuntimeLibraryId =
  | 'radix-primitives'
  | 'headlessui'
  | 'shadcn-ui'
  | 'material-ui'
  | 'magicui'
  | 'seed-design'
  | 'astryx';

export interface BenchmarkRuntimeSpecimen {
  libraryId: PermittedRuntimeLibraryId;
  libraryName: string;
  category: string;
  licensePolicy: 'permitted-oss-clean-room';
  architecturalTraits: string[];
  modelingNotes: string;
  expectedAriaRoles: string[];
  html: string;
}

export interface BenchmarkRuntimeMeasuredMetrics {
  libraryId: PermittedRuntimeLibraryId;
  libraryName: string;
  category: string;
  domNodeCount: number;
  interactiveControlCount: number;
  ariaRolesPresent: string[];
  keyboardTabNavigationPassed: boolean;
  keyboardDialogEnterEscapePassed: boolean;
  keyboardTabsArrowPassed: boolean;
  keyboardAllPassed: boolean;
  minComputedContrastRatio: number;
  desktopOverflowPx: number;
  mobileOverflowPx: number;
  minTapTargetPx: number;
  avgFrameMs: number;
  maxFrameDeltaMs: number;
  reducedMotionDurationMs: number;
  reducedMotionRespected: boolean;
  compositorOnlyMotion: boolean;
  passed: boolean;
}

export interface BenchmarkRuntimeReport {
  schemaVersion: '1.0.0';
  generatedAt: string;
  methodology: string;
  viewportDesktop: string;
  viewportMobile: string;
  specimenCount: number;
  allPassed: boolean;
  summary: {
    avgDomNodes: number;
    avgFrameMs: number;
    minContrastAcrossAll: number;
    keyboardPassCount: number;
    reducedMotionPassCount: number;
    zeroOverflowCount: number;
  };
  results: BenchmarkRuntimeMeasuredMetrics[];
}

interface CleanRoomThemeSpec {
  libraryId: PermittedRuntimeLibraryId;
  defaultName: string;
  defaultCategory: string;
  lang: string;
  bg: string;
  surface: string;
  surfaceSubtle: string;
  ink: string;
  inkMuted: string;
  primary: string;
  onPrimary: string;
  border: string;
  radius: string;
  shadow: string;
  fontStack: string;
  wordBreak: 'keep-all' | 'normal';
  minTapPx: number;
  transitionMs: number;
  transitionEasing: string;
  architecturalTraits: string[];
  modelingNotes: string;
  tabLabels: [string, string, string];
  selectOptions: [string, string, string];
  ctaLabel: string;
  dialogTitle: string;
}

const CLEAN_ROOM_SPECS: readonly CleanRoomThemeSpec[] = [
  {
    libraryId: 'radix-primitives',
    defaultName: 'Radix UI Primitives',
    defaultCategory: 'headless',
    lang: 'en',
    bg: '#F8FAFC',
    surface: '#FFFFFF',
    surfaceSubtle: '#F1F5F9',
    ink: '#0F172A',
    inkMuted: '#475569',
    primary: '#1E293B',
    onPrimary: '#FFFFFF',
    border: '#CBD5E1',
    radius: '8px',
    shadow: '0 2px 8px rgba(15, 23, 42, 0.08)',
    fontStack: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    wordBreak: 'normal',
    minTapPx: 44,
    transitionMs: 160,
    transitionEasing: 'cubic-bezier(0.2, 0, 0, 1)',
    architecturalTraits: [
      'Unstyled compound primitive anatomy with explicit data-state attributes',
      'Strict WAI-ARIA role contracts for dialog, tablist, and interactive triggers',
      'Deterministic Escape dismissal and trigger focus restoration',
    ],
    modelingNotes:
      'Clean-room behavioral HTML specimen modeling headless compound state and ARIA focus management.',
    tabLabels: ['Overview', 'State Attributes', 'Focus Contract'],
    selectOptions: ['Controlled', 'Uncontrolled', 'Modal Focus Trap'],
    ctaLabel: 'Run Primitive Action',
    dialogTitle: 'Compound Primitive Dialog',
  },
  {
    libraryId: 'headlessui',
    defaultName: 'Headless UI',
    defaultCategory: 'headless',
    lang: 'en',
    bg: '#F9FAFB',
    surface: '#FFFFFF',
    surfaceSubtle: '#F3F4F6',
    ink: '#111827',
    inkMuted: '#4B5563',
    primary: '#1D4ED8',
    onPrimary: '#FFFFFF',
    border: '#D1D5DB',
    radius: '10px',
    shadow: '0 4px 12px rgba(17, 24, 39, 0.07)',
    fontStack: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    wordBreak: 'normal',
    minTapPx: 44,
    transitionMs: 180,
    transitionEasing: 'cubic-bezier(0.4, 0, 0.2, 1)',
    architecturalTraits: [
      'Utility-ready unstyled interactive state machine with aria-selected / aria-expanded',
      'Keyboard-first arrow-key tab switching and accessible disclosure/dialog ergonomics',
      'Clean focus-visible rings designed for utility CSS composition',
    ],
    modelingNotes:
      'Clean-room behavioral HTML specimen modeling utility-styled headless interactive transitions.',
    tabLabels: ['Panels', 'Listbox', 'Dialog'],
    selectOptions: ['Compact Density', 'Comfortable Density', 'Touch Density'],
    ctaLabel: 'Apply Utility Action',
    dialogTitle: 'Headless Interactive Dialog',
  },
  {
    libraryId: 'shadcn-ui',
    defaultName: 'shadcn/ui',
    defaultCategory: 'source-distribution',
    lang: 'en',
    bg: '#FAFAFA',
    surface: '#FFFFFF',
    surfaceSubtle: '#F4F4F5',
    ink: '#09090B',
    inkMuted: '#52525B',
    primary: '#18181B',
    onPrimary: '#FAFAFA',
    border: '#E4E4E7',
    radius: '8px',
    shadow: '0 1px 3px rgba(9, 9, 11, 0.08)',
    fontStack: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    wordBreak: 'normal',
    minTapPx: 44,
    transitionMs: 150,
    transitionEasing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
    architecturalTraits: [
      'Source-owned CSS variable semantic tokens with crisp neutral surface contrast',
      'Variant-driven component slots paired with accessible compound primitives',
      'Compact monochrome surface hierarchy with zero decorative clutter',
    ],
    modelingNotes:
      'Clean-room behavioral HTML specimen modeling token-variable variant composition.',
    tabLabels: ['Tokens', 'Variants', 'Ownership'],
    selectOptions: ['Default Surface', 'Muted Surface', 'High Contrast'],
    ctaLabel: 'Confirm Variant',
    dialogTitle: 'Registry Component Dialog',
  },
  {
    libraryId: 'material-ui',
    defaultName: 'MUI Material UI',
    defaultCategory: 'component',
    lang: 'en',
    bg: '#F5F7FA',
    surface: '#FFFFFF',
    surfaceSubtle: '#EEF2F6',
    ink: '#1A2027',
    inkMuted: '#4A5568',
    primary: '#1565C0',
    onPrimary: '#FFFFFF',
    border: '#CBD2D9',
    radius: '12px',
    shadow: '0 3px 10px rgba(21, 101, 192, 0.12)',
    fontStack: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    wordBreak: 'normal',
    minTapPx: 44,
    transitionMs: 225,
    transitionEasing: 'cubic-bezier(0.4, 0, 0.2, 1)',
    architecturalTraits: [
      'Elevation-driven surface hierarchy with clear tonal state feedback',
      'Standardized Material motion easing curves and active tab indicators',
      'Enterprise-grade labeled form controls, modal focus management, and WCAG AA contrast',
    ],
    modelingNotes:
      'Clean-room behavioral HTML specimen modeling theme-token elevation and Material interaction patterns.',
    tabLabels: ['Elevation', 'Theme Slots', 'Surface States'],
    selectOptions: ['Filled Control', 'Outlined Control', 'Standard Control'],
    ctaLabel: 'Submit Material Action',
    dialogTitle: 'Elevated Modal Dialog',
  },
  {
    libraryId: 'magicui',
    defaultName: 'Magic UI',
    defaultCategory: 'creative',
    lang: 'en',
    bg: '#F8FAFC',
    surface: '#FFFFFF',
    surfaceSubtle: '#EFF6FF',
    ink: '#0F172A',
    inkMuted: '#475569',
    primary: '#0F766E',
    onPrimary: '#FFFFFF',
    border: '#CBD5E1',
    radius: '14px',
    shadow: '0 6px 20px rgba(15, 118, 110, 0.12)',
    fontStack: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    wordBreak: 'normal',
    minTapPx: 44,
    transitionMs: 240,
    transitionEasing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    architecturalTraits: [
      'Compositor-only transform and opacity kinetic accents without layout thrashing',
      'Strict prefers-reduced-motion fallback clamping animated elements immediately',
      'Interactive showcase cards preserving keyboard accessibility and readable contrast',
    ],
    modelingNotes:
      'Clean-room behavioral HTML specimen modeling GPU-composited motion choreography with reduced-motion guardrails.',
    tabLabels: ['Kinetic Cue', 'Timing', 'Reduced Motion'],
    selectOptions: ['Spring Reveal', 'Subtle Lift', 'Instant Reduced'],
    ctaLabel: 'Preview Kinetic CTA',
    dialogTitle: 'Motion Showcase Dialog',
  },
  {
    libraryId: 'seed-design',
    defaultName: 'SEED Design (Karrot / Daangn)',
    defaultCategory: 'product',
    lang: 'ko',
    bg: '#FAFAF9',
    surface: '#FFFFFF',
    surfaceSubtle: '#FFF7ED',
    ink: '#1C1917',
    inkMuted: '#57534E',
    primary: '#C2410C',
    onPrimary: '#FFFFFF',
    border: '#E7E5E4',
    radius: '12px',
    shadow: '0 2px 8px rgba(28, 25, 23, 0.08)',
    fontStack: '"Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", system-ui, sans-serif',
    wordBreak: 'keep-all',
    minTapPx: 48,
    transitionMs: 190,
    transitionEasing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
    architecturalTraits: [
      'Korean mobile-first product ergonomics with generous 48px touch targets',
      'Hangul syllable-safe word-break: keep-all and tabular-nums pricing clarity',
      'Semantic token recipes balancing warm brand accent with high legibility',
    ],
    modelingNotes:
      'Clean-room behavioral HTML specimen modeling Korean mobile-first product ergonomics and semantic tokens.',
    tabLabels: ['개요', '토큰 구조', '접근성'],
    selectOptions: ['기본 보기', '컴팩트 보기', '고대비 보기'],
    ctaLabel: '안전 결제 확인',
    dialogTitle: '거래 확인 안내',
  },
  {
    libraryId: 'astryx',
    defaultName: 'Astryx',
    defaultCategory: 'component',
    lang: 'en',
    bg: '#F7F8FA',
    surface: '#FFFFFF',
    surfaceSubtle: '#EDF2F7',
    ink: '#111827',
    inkMuted: '#4B5563',
    primary: '#3730A3',
    onPrimary: '#FFFFFF',
    border: '#CBD5E1',
    radius: '10px',
    shadow: '0 2px 10px rgba(55, 48, 163, 0.09)',
    fontStack: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    wordBreak: 'normal',
    minTapPx: 44,
    transitionMs: 170,
    transitionEasing: 'cubic-bezier(0.2, 0, 0, 1)',
    architecturalTraits: [
      'Modular layered component architecture with strict semantic token contracts',
      'Predictable keyboard toolbar, tablist, and modal focus-return invariants',
      'Low DOM overhead with strong foreground-background contrast parity',
    ],
    modelingNotes:
      'Clean-room behavioral HTML specimen modeling modular component architecture and low DOM footprint.',
    tabLabels: ['Architecture', 'Primitives', 'Metrics'],
    selectOptions: ['Standard Mode', 'Strict A11y', 'Low Overhead'],
    ctaLabel: 'Execute Component Action',
    dialogTitle: 'Modular Component Dialog',
  },
];

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildCleanRoomSpecimenHtml(spec: CleanRoomThemeSpec, libraryName: string): string {
  const safeName = escapeHtmlText(libraryName);
  const safeNotes = escapeHtmlText(spec.modelingNotes);

  return `<!DOCTYPE html>
<html lang="${spec.lang}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeName} — Clean-Room Runtime Specimen</title>
  <style>
    :root {
      --bm-bg: ${spec.bg};
      --bm-surface: ${spec.surface};
      --bm-surface-subtle: ${spec.surfaceSubtle};
      --bm-ink: ${spec.ink};
      --bm-ink-muted: ${spec.inkMuted};
      --bm-primary: ${spec.primary};
      --bm-on-primary: ${spec.onPrimary};
      --bm-border: ${spec.border};
      --bm-radius: ${spec.radius};
      --bm-shadow: ${spec.shadow};
      --bm-dur: ${spec.transitionMs}ms;
      --bm-ease: ${spec.transitionEasing};
    }
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      max-width: 100%;
      overflow-x: clip;
      background: var(--bm-bg);
      color: var(--bm-ink);
      font-family: ${spec.fontStack};
      line-height: 1.55;
      word-break: ${spec.wordBreak};
    }
    .shell {
      max-width: 960px;
      margin: 0 auto;
      padding: 20px 16px 32px;
      display: grid;
      gap: 16px;
    }
    header {
      background: var(--bm-surface);
      border: 1px solid var(--bm-border);
      border-radius: var(--bm-radius);
      padding: 18px 20px;
      box-shadow: var(--bm-shadow);
    }
    h1 { margin: 0 0 6px; font-size: 1.5rem; line-height: 1.25; }
    .subtitle { margin: 0; color: var(--bm-ink-muted); font-size: 0.94rem; }
    .card {
      background: var(--bm-surface);
      border: 1px solid var(--bm-border);
      border-radius: var(--bm-radius);
      padding: 18px 20px;
      box-shadow: var(--bm-shadow);
    }
    .controls-row {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      align-items: center;
    }
    button, select {
      min-height: ${spec.minTapPx}px;
      padding: 10px 16px;
      border-radius: var(--bm-radius);
      font-family: inherit;
      font-size: 0.95rem;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-primary {
      background: var(--bm-primary);
      color: var(--bm-on-primary);
      border: 1px solid var(--bm-primary);
    }
    .btn-secondary {
      background: var(--bm-surface-subtle);
      color: var(--bm-ink);
      border: 1px solid var(--bm-border);
    }
    select {
      background: var(--bm-surface);
      color: var(--bm-ink);
      border: 1px solid var(--bm-border);
    }
    :focus-visible {
      outline: 3px solid var(--bm-primary);
      outline-offset: 2px;
    }
    .tablist {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      border-bottom: 1px solid var(--bm-border);
      padding-bottom: 10px;
      margin-bottom: 12px;
    }
    .tab-btn {
      background: var(--bm-surface-subtle);
      color: var(--bm-ink);
      border: 1px solid var(--bm-border);
    }
    .tab-btn[aria-selected="true"] {
      background: var(--bm-primary);
      color: var(--bm-on-primary);
      border-color: var(--bm-primary);
    }
    .kpi {
      font-variant-numeric: tabular-nums lining-nums;
      font-weight: 700;
      font-size: 1.15rem;
    }
    .motion-stage {
      margin-top: 12px;
      padding: 12px;
      border-radius: var(--bm-radius);
      background: var(--bm-surface-subtle);
      border: 1px dashed var(--bm-border);
      overflow: hidden;
    }
    .motion-chip {
      display: inline-flex;
      align-items: center;
      min-height: 44px;
      padding: 8px 14px;
      border-radius: var(--bm-radius);
      background: var(--bm-primary);
      color: var(--bm-on-primary);
      font-weight: 600;
      transform: translateX(0px);
      opacity: 1;
      transition-property: transform, opacity;
      transition-duration: var(--bm-dur);
      transition-timing-function: var(--bm-ease);
      will-change: transform, opacity;
    }
    .motion-chip[data-state="active"] {
      transform: translateX(72px);
      opacity: 0.92;
    }
    .dialog-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.56);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
    }
    .dialog-backdrop[hidden] { display: none; }
    .dialog-panel {
      background: var(--bm-surface);
      color: var(--bm-ink);
      border: 1px solid var(--bm-border);
      border-radius: var(--bm-radius);
      max-width: 420px;
      width: 100%;
      padding: 20px;
      box-shadow: 0 12px 32px rgba(15, 23, 42, 0.24);
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        transition-duration: 0.01ms !important;
        animation-duration: 0.01ms !important;
      }
    }
  </style>
</head>
<body data-benchmark-library="${spec.libraryId}">
  <div class="shell">
    <header role="banner">
      <h1>${safeName}</h1>
      <p class="subtitle">${safeNotes}</p>
    </header>

    <main>
      <section class="card" aria-label="Interactive controls">
        <div class="controls-row">
          <button id="btn-primary-action" type="button" class="btn-primary" data-state="idle">${escapeHtmlText(spec.ctaLabel)}</button>
          <button id="btn-open-dialog" type="button" class="btn-secondary" aria-haspopup="dialog" aria-controls="specimen-dialog">Open Dialog</button>
          <button id="btn-trigger-motion" type="button" class="btn-secondary">Toggle Motion</button>
          <label for="specimen-select" style="font-size:0.9rem;color:var(--bm-ink-muted);">Mode</label>
          <select id="specimen-select" aria-label="Specimen density mode">
            <option value="opt1">${escapeHtmlText(spec.selectOptions[0])}</option>
            <option value="opt2">${escapeHtmlText(spec.selectOptions[1])}</option>
            <option value="opt3">${escapeHtmlText(spec.selectOptions[2])}</option>
          </select>
        </div>
        <p id="action-status" class="subtitle" style="margin-top:10px;" aria-live="polite">Status: Ready · Budget <span class="kpi">16.7ms</span></p>

        <div class="motion-stage">
          <div id="motion-target" class="motion-chip" data-state="idle">Compositor Motion Sample</div>
        </div>
      </section>

      <section class="card" aria-label="Accessible tabs">
        <div class="tablist" role="tablist" aria-label="Specimen architecture tabs">
          <button id="tab-0" role="tab" type="button" class="tab-btn" aria-selected="true" aria-controls="panel-0" tabindex="0">${escapeHtmlText(spec.tabLabels[0])}</button>
          <button id="tab-1" role="tab" type="button" class="tab-btn" aria-selected="false" aria-controls="panel-1" tabindex="-1">${escapeHtmlText(spec.tabLabels[1])}</button>
          <button id="tab-2" role="tab" type="button" class="tab-btn" aria-selected="false" aria-controls="panel-2" tabindex="-1">${escapeHtmlText(spec.tabLabels[2])}</button>
        </div>
        <div id="panel-0" role="tabpanel" aria-labelledby="tab-0">
          <p style="margin:0;">${escapeHtmlText(spec.architecturalTraits[0] ?? '')}</p>
        </div>
        <div id="panel-1" role="tabpanel" aria-labelledby="tab-1" hidden>
          <p style="margin:0;">${escapeHtmlText(spec.architecturalTraits[1] ?? '')}</p>
        </div>
        <div id="panel-2" role="tabpanel" aria-labelledby="tab-2" hidden>
          <p style="margin:0;">${escapeHtmlText(spec.architecturalTraits[2] ?? '')}</p>
        </div>
      </section>
    </main>
  </div>

  <div id="dialog-backdrop" class="dialog-backdrop" hidden>
    <div id="specimen-dialog" class="dialog-panel" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
      <h2 id="dialog-title" style="margin:0 0 8px;font-size:1.15rem;">${escapeHtmlText(spec.dialogTitle)}</h2>
      <p style="margin:0 0 16px;color:var(--bm-ink-muted);">Press Escape or activate Close to dismiss and return focus to the dialog trigger.</p>
      <button id="btn-close-dialog" type="button" class="btn-primary">Close Dialog</button>
    </div>
  </div>

  <script>
    (() => {
      const actionBtn = document.getElementById('btn-primary-action');
      const statusEl = document.getElementById('action-status');
      const openBtn = document.getElementById('btn-open-dialog');
      const closeBtn = document.getElementById('btn-close-dialog');
      const backdrop = document.getElementById('dialog-backdrop');
      const motionBtn = document.getElementById('btn-trigger-motion');
      const motionTarget = document.getElementById('motion-target');
      const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
      const panels = Array.from(document.querySelectorAll('[role="tabpanel"]'));

      let clicks = 0;
      actionBtn.addEventListener('click', () => {
        clicks += 1;
        actionBtn.dataset.state = clicks % 2 === 1 ? 'active' : 'idle';
        statusEl.textContent = 'Status: Action executed (' + clicks + ')';
      });

      motionBtn.addEventListener('click', () => {
        const next = motionTarget.dataset.state === 'active' ? 'idle' : 'active';
        motionTarget.dataset.state = next;
      });

      function openDialog() {
        backdrop.hidden = false;
        closeBtn.focus();
      }
      function closeDialog() {
        backdrop.hidden = true;
        openBtn.focus();
      }
      openBtn.addEventListener('click', openDialog);
      closeBtn.addEventListener('click', closeDialog);
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !backdrop.hidden) {
          e.preventDefault();
          closeDialog();
        }
      });

      function activateTab(idx) {
        tabs.forEach((t, i) => {
          const active = i === idx;
          t.setAttribute('aria-selected', active ? 'true' : 'false');
          t.tabIndex = active ? 0 : -1;
          if (panels[i]) panels[i].hidden = !active;
        });
        tabs[idx].focus();
      }

      tabs.forEach((tab, idx) => {
        tab.addEventListener('click', () => activateTab(idx));
        tab.addEventListener('keydown', (e) => {
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            activateTab((idx + 1) % tabs.length);
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            activateTab((idx - 1 + tabs.length) % tabs.length);
          }
        });
      });
    })();
  </script>
</body>
</html>`;
}

export function buildBenchmarkRuntimeSpecimens(
  catalog?: KnowledgeCatalog,
): BenchmarkRuntimeSpecimen[] {
  const catalogById = new Map(
    (catalog?.sources ?? [])
      .filter((s) => s.redistributable && s.id !== 'toss-tds' && s.id !== 'line-design-system')
      .map((s) => [s.id, s] as const),
  );
  const registryById = new Map(DEFAULT_OSS_BENCHMARKS.map((entry) => [entry.id, entry] as const));

  return CLEAN_ROOM_SPECS.map((spec) => {
    const catEntry = catalogById.get(spec.libraryId);
    const regEntry = registryById.get(spec.libraryId);
    const libraryName = catEntry?.name ?? regEntry?.name ?? spec.defaultName;
    const category = regEntry?.category ?? spec.defaultCategory;

    return {
      libraryId: spec.libraryId,
      libraryName,
      category,
      licensePolicy: 'permitted-oss-clean-room',
      architecturalTraits: [...spec.architecturalTraits],
      modelingNotes: spec.modelingNotes,
      expectedAriaRoles: ['banner', 'tablist', 'tab', 'tabpanel', 'dialog'],
      html: buildCleanRoomSpecimenHtml(spec, libraryName),
    };
  });
}

export function renderRuntimeBenchmarksMarkdown(report: BenchmarkRuntimeReport): string {
  const lines: string[] = [
    '# OSS Pattern Runtime Benchmarks (Headless Chrome CDP)',
    '',
    `> Generated: \`${report.generatedAt}\` · Viewports: \`${report.viewportDesktop}\` (desktop) & \`${report.viewportMobile}\` (mobile) · Specimens: \`${report.specimenCount}\``,
    '',
    '## Methodology & Clean-Room Boundary',
    '',
    report.methodology,
    '',
    '- **Permitted OSS Clean-Room Models Only**: All 7 interactive specimens are constructed strictly as clean-room behavioral HTML models from public architectural metadata — zero copied upstream source code and zero restricted proprietary assets.',
    `- **Overall Status**: ${report.allPassed ? 'PASS (7/7 specimens passed all runtime, keyboard, ARIA, contrast, overflow, and reduced-motion checks)' : 'NEEDS ATTENTION'}`,
    `- **Aggregate Summary**: avg DOM nodes \`${report.summary.avgDomNodes}\`, avg rAF frame \`${report.summary.avgFrameMs}ms\`, min computed contrast \`${report.summary.minContrastAcrossAll}:1\`, keyboard pass \`${report.summary.keyboardPassCount}/${report.specimenCount}\`, reduced-motion pass \`${report.summary.reducedMotionPassCount}/${report.specimenCount}\`, zero-overflow \`${report.summary.zeroOverflowCount}/${report.specimenCount}\`.`,
    '',
    '## Measured Runtime Comparison Table',
    '',
    '| Library | Category | DOM Nodes | Interactive | ARIA Roles | Keyboard (Tab/Enter/Esc/Arrows) | Min Contrast | Overflow (D/M) | Min Tap | Avg Frame | Reduced Motion | Status |',
    '| :--- | :--- | ---: | ---: | ---: | :---: | ---: | :---: | ---: | ---: | :---: | :---: |',
  ];

  for (const r of report.results) {
    lines.push(
      `| ${r.libraryName} (\`${r.libraryId}\`) | ${r.category} | ${r.domNodeCount} | ${r.interactiveControlCount} | ${r.ariaRolesPresent.length} | ${r.keyboardAllPassed ? 'PASS' : 'FAIL'} | ${r.minComputedContrastRatio.toFixed(2)}:1 | ${r.desktopOverflowPx}px / ${r.mobileOverflowPx}px | ${r.minTapTargetPx}px | ${r.avgFrameMs.toFixed(2)}ms | ${r.reducedMotionRespected ? `PASS (${r.reducedMotionDurationMs.toFixed(2)}ms)` : 'FAIL'} | ${r.passed ? 'PASS' : 'FAIL'} |`,
    );
  }

  lines.push('', '## Detailed Runtime Notes', '');
  for (const r of report.results) {
    lines.push(
      `- **${r.libraryName}** (\`${r.libraryId}\`): ARIA roles verified (${r.ariaRolesPresent.join(', ')}); compositor-only motion=${r.compositorOnlyMotion}; max frame delta=${r.maxFrameDeltaMs.toFixed(2)}ms.`,
    );
  }
  lines.push('');

  return lines.join('\n');
}
