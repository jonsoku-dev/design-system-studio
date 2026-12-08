export const STUDIO_CLIENT_JS = String.raw`
(function () {
  'use strict';

  const state = {
    bootstrap: null,
    benchmarksFull: null,
    activeTab: 'generate',
    activeBottomTab: 'changes',
    selectedComponentId: 'Button',
    selectedComponentVariant: '',
    selectedComponentState: 'default',
    selectedGraphStatus: 'all',
    selectedGraphUrn: null,
    selectedGraphNodeDetails: null,
    lastGraphNlResult: null,
    selectedCompareComponent: 'Button',
    previewViewport: 'desktop',
    selectedArchetype: 'instrument',
    sseConnected: false,
    lastFigmaError: null,
    lastToast: null,
  };

  function $(id) {
    return document.getElementById(id);
  }

  function esc(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getToken(name, fallback) {
    const spec = state.bootstrap && state.bootstrap.activeSpec;
    if (!spec || !Array.isArray(spec.tokens)) return fallback;
    const found = spec.tokens.find((t) => t.name === name || t.id === name);
    return found && found.value !== undefined ? String(found.value) : fallback;
  }

  function showToast(message, tone) {
    state.lastToast = { message, tone: tone || 'info' };
    const el = $('studio-toast');
    if (!el) return;
    el.textContent = message;
    el.dataset.tone = tone || 'info';
    el.classList.add('visible');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.remove('visible'), 3600);
  }

  function getStudioSessionToken() {
    const meta = document.querySelector('meta[name="dss-studio-session"]');
    if (meta && meta.getAttribute('content')) {
      return meta.getAttribute('content');
    }
    return '';
  }

  function getOperatorSecret() {
    const el = document.getElementById('input-operator-secret');
    return el && typeof el.value === 'string' ? el.value.trim() : '';
  }

  function getOperatorName() {
    const topEl = document.getElementById('input-operator-name');
    const topVal = topEl && typeof topEl.value === 'string' ? topEl.value.trim() : '';
    if (topVal) return topVal;
    const npmEl = document.getElementById('input-npm-operator');
    return npmEl && typeof npmEl.value === 'string' ? npmEl.value.trim() : '';
  }

  function requireOperatorName(actionLabel) {
    const name = getOperatorName();
    if (!name) {
      const topEl = document.getElementById('input-operator-name');
      if (topEl && typeof topEl.focus === 'function') topEl.focus();
      throw new Error('Enter your human operator name (e.g. Alice Kim) before ' + actionLabel + '.');
    }
    return name;
  }

  async function apiFetch(url, options) {
    const opts = options || {};
    const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
    const sessionToken = getStudioSessionToken();
    if (sessionToken) {
      headers['X-DSS-Studio-Session'] = sessionToken;
    }
    const operatorSecret = getOperatorSecret();
    if (operatorSecret) {
      headers['X-DSS-Operator-Secret'] = operatorSecret;
    }
    const res = await fetch(url, {
      ...opts,
      credentials: 'same-origin',
      headers,
    });
    const text = await res.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { error: text };
    }
    if (!res.ok) {
      const err = new Error(data.error || ('Request failed with status ' + res.status));
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  async function loadBootstrap() {
    state.bootstrap = await apiFetch('/api/state', { method: 'GET' });
    if (
      state.bootstrap.activeSpec &&
      state.bootstrap.activeSpec.components.length > 0 &&
      !state.bootstrap.activeSpec.components.some((c) => c.id === state.selectedComponentId)
    ) {
      state.selectedComponentId = state.bootstrap.activeSpec.components[0].id;
    }
    restoreBriefForm();
    renderAll();
  }

  // Fill the form from saved state once per page load, so later edits are not overwritten.
  function restoreBriefForm() {
    const brief = state.bootstrap.currentBrief;
    if (state.briefFormRestored) return;
    state.briefFormRestored = true;
    if (!brief) return;
    $('input-prompt').value = brief.prompt;
    $('input-system-name').value = brief.name || '';
    [['select-domain', brief.domain], ['select-locale', brief.locale]].forEach(([id, value]) => {
      if (![...$(id).options].some((option) => option.value === value)) $(id).add(new Option(value, value));
      $(id).value = value;
    });
  }

  function readBriefForm() {
    return {
      prompt: $('input-prompt').value.trim(),
      domain: $('select-domain').value,
      locale: $('select-locale').value,
      brandName: $('input-system-name').value.trim(),
    };
  }

  async function loadBenchmarksFull() {
    state.benchmarksFull = await apiFetch('/api/benchmarks', { method: 'GET' });
    renderBenchmarks();
  }

  function setActiveTab(tabId) {
    state.activeTab = tabId;
    document.querySelectorAll('[data-tab-target]').forEach((btn) => {
      const active = btn.getAttribute('data-tab-target') === tabId;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('[data-tab-panel]').forEach((panel) => {
      const active = panel.getAttribute('data-tab-panel') === tabId;
      panel.hidden = !active;
    });
    if (tabId === 'benchmarks' && !state.benchmarksFull) {
      loadBenchmarksFull().catch((err) => showToast(err.message, 'error'));
    }
    renderInspector();
  }

  function setBottomTab(tabId) {
    state.activeBottomTab = tabId;
    document.querySelectorAll('[data-bottom-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-bottom-tab') === tabId);
    });
    renderBottomDrawer();
  }

  function renderHeader() {
    if (!state.bootstrap) return;
    const spec = state.bootstrap.activeSpec;
    $('header-system-name').textContent = spec.name;
    $('header-system-version').textContent = 'v' + spec.version;
    $('header-counts').textContent =
      spec.tokens.length + ' tokens · ' + spec.components.length + ' components · ' + state.bootstrap.graph.totalNodes + ' graph nodes';
    const sseBadge = $('sse-status-badge');
    sseBadge.textContent = state.sseConnected ? 'SSE Live' : 'SSE Connecting';
    sseBadge.dataset.connected = String(state.sseConnected);
    const undoBtn = $('btn-header-undo');
    undoBtn.disabled = state.bootstrap.undoDepth === 0;
    undoBtn.textContent = 'Undo (' + state.bootstrap.undoDepth + ')';
  }

  function renderAntiSlopStrip() {
    const banner = $('design-md-status-banner');
    const archEl = $('strip-archetype');
    const splitEl = $('strip-check-split');
    const verdictEl = $('strip-verdict');
    const evidenceEl = $('strip-evidence');
    if (!banner || !archEl || !splitEl || !verdictEl || !evidenceEl) return;

    const bundle = state.bootstrap && state.bootstrap.lastGeneratedBundle;
    const audit =
      state.lastAntiSlopAudit ||
      (state.bootstrap && state.bootstrap.lastAntiSlopAudit) ||
      null;
    const dirs = (state.bootstrap && state.bootstrap.directions) || [];
    const activeArchetype =
      (audit && audit.archetype) ||
      (dirs[0] && dirs[0].archetype) ||
      state.selectedArchetype ||
      'instrument';

    archEl.textContent = String(activeArchetype);

    if (audit) {
      const hasDesignMd = audit.designMdStatus && audit.designMdStatus.valid;
      banner.className = hasDesignMd ? 'alert alert-ok' : 'alert alert-warn';
      banner.innerHTML = hasDesignMd
        ? '<strong>[DESIGN.md VERIFIED]</strong> Archetype <code>' +
          esc(activeArchetype) +
          '</code> declared with WCAG AA ledger and Tailwind v4 foundation.'
        : '<strong>[DRAFT]</strong> ' +
          esc(audit.draftLabel || 'Draft (no DESIGN.md)') +
          ' — attach a complete <code>DESIGN.md</code> before shipping.';
      splitEl.textContent =
        audit.counts.pass + ' pass / ' + audit.counts.unverified + ' unverified / ' + audit.counts.fail + ' fail';
      verdictEl.textContent = String(audit.verdict || 'INCOMPLETE');
      evidenceEl.textContent =
        audit.counts.unverified > 0
          ? audit.counts.unverified + ' browser checks pending'
          : '320 / 768 / 1440 / 1920 verified';
    } else if (bundle && state.bootstrap && state.bootstrap.lastDesignMd) {
      banner.className = 'alert alert-ok';
      banner.innerHTML =
        '<strong>[DESIGN.md VERIFIED]</strong> Generated bundle emits <code>DESIGN.md</code> — click <strong>Run 67-Check Audit</strong> to inspect.';
      splitEl.textContent = '25 auto / 42 evidence';
      verdictEl.textContent = 'INCOMPLETE';
      evidenceEl.textContent = '320 / 768 / 1440 / 1920 pending';
    } else {
      banner.className = 'alert alert-warn';
      banner.innerHTML =
        '<strong>[DRAFT]</strong> Draft (no DESIGN.md) — Generate a full system bundle to emit <code>DESIGN.md</code>, <code>tokens/tailwind-v4.css</code>, and <code>spec/anti-slop-audit.json</code>.';
      splitEl.textContent = '25 auto / 42 evidence';
      verdictEl.textContent = 'INCOMPLETE';
      evidenceEl.textContent = '320 / 768 / 1440 / 1920 pending';
    }

    const npmBundleInput = $('input-npm-bundle-dir');
    if (npmBundleInput && !npmBundleInput.value && bundle && bundle.outputDir) {
      npmBundleInput.value = bundle.outputDir;
    }
    const mdPre = $('design-md-preview');
    const currentMd = state.lastDesignMd || (state.bootstrap && state.bootstrap.lastDesignMd);
    if (mdPre && currentMd) {
      mdPre.hidden = false;
      mdPre.textContent = currentMd;
    }
  }

  // --- Tab 1: Generate & Remix ---
  function renderGenerate() {
    if (!state.bootstrap) return;
    renderAntiSlopStrip();
    const dirs = state.bootstrap.directions || [];
    const div = state.bootstrap.diversityReport;

    const diversityEl = $('generate-diversity-banner');
    if (div) {
      diversityEl.hidden = false;
      diversityEl.dataset.valid = String(div.valid);
      diversityEl.innerHTML =
        '<strong>Diversity Check:</strong> ' +
        (div.valid ? 'Passed (Non-color structural divergence verified)' : 'Warning') +
        ' · Min structural distance: <code>' + esc(div.minimumPairwiseDistance) + '</code>' +
        ' · Color-only clone: <code>' + esc(div.isColorOnlyClone) + '</code>';
    } else {
      diversityEl.hidden = true;
    }

    const grid = $('directions-grid');
    if (dirs.length === 0) {
      grid.innerHTML =
        '<div class="empty-state">Enter a prompt above and click <strong>Generate 3 Directions</strong> to render live interactive prototypes side-by-side (Q15).</div>';
    } else {
      grid.innerHTML = dirs
        .map((d) => {
          const html =
            state.previewViewport === 'mobile' && d.viewports && d.viewports.mobile
              ? d.viewports.mobile.html
              : d.prototypeHtml;
          return (
            '<article class="direction-card" data-direction-id="' + esc(d.id) + '">' +
              '<div class="direction-card-head">' +
                '<div>' +
                  '<span class="pill">' + esc(d.label) + '</span>' +
                  '<h4>' + esc(d.concept) + '</h4>' +
                '</div>' +
                '<button class="btn btn-sm" data-action="generate-from-direction" data-id="' + esc(d.id) + '">Use Direction</button>' +
              '</div>' +
              '<p class="muted small">' + esc(d.summary) + '</p>' +
              '<div class="token-chip-row">' +
                (d.archetype ? '<span class="chip">[' + esc(d.archetype) + ']</span>' : '') +
                (d.visualSchool ? '<span class="chip">' + esc(d.visualSchool) + '</span>' : '') +
                '<span class="chip">Density: ' + esc(d.tokens.spacing.density) + '</span>' +
              '</div>' +
              '<iframe class="proto-frame ' + (state.previewViewport === 'mobile' ? 'mobile' : 'desktop') + '" sandbox="allow-scripts" title="' + esc(d.concept) + '" srcdoc="' + esc(html) + '"></iframe>' +
            '</article>'
          );
        })
        .join('');
    }

    // Remix selectors
    const remixBox = $('remix-controls');
    if (dirs.length >= 2) {
      remixBox.hidden = false;
      const optionsHtml = dirs
        .map((d) => '<option value="' + esc(d.id) + '">' + esc(d.label + ' — ' + d.concept) + '</option>')
        .join('');
      ['remix-atmosphere', 'remix-buttons', 'remix-cards', 'remix-motion'].forEach((selId, idx) => {
        const el = $(selId);
        if (el && el.dataset.options !== optionsHtml) {
          el.dataset.options = optionsHtml;
          el.innerHTML = optionsHtml;
          if (dirs[idx % dirs.length]) el.value = dirs[idx % dirs.length].id;
        }
      });
    } else {
      remixBox.hidden = true;
    }

    const remixOut = $('remix-result');
    if (state.bootstrap.lastRemix) {
      const rx = state.bootstrap.lastRemix;
      remixOut.hidden = false;
      remixOut.innerHTML =
        '<div class="panel-subhead">Remixed Candidate: <strong>' + esc(rx.candidate.concept) + '</strong></div>' +
        '<p class="small muted">Reconciliations: ' + esc((rx.reconciliations || []).join(' · ') || 'No conflicts detected.') + '</p>' +
        '<iframe class="proto-frame desktop" sandbox="allow-scripts" title="Remixed Preview" srcdoc="' + esc(rx.candidate.prototypeHtml) + '"></iframe>';
    } else {
      remixOut.hidden = true;
    }

    const fbOut = $('feedback-result');
    if (state.bootstrap.lastFeedback) {
      const fb = state.bootstrap.lastFeedback;
      const allDeltas = []
        .concat(fb.tokenDeltas || [], fb.layoutDeltas || [], fb.motionDeltas || [], fb.typographyDeltas || []);
      fbOut.hidden = false;
      fbOut.innerHTML =
        '<div class="panel-subhead">Feedback Interpretation (' + esc((fb.matchedCues || []).join(', ')) + ')</div>' +
        '<p class="small">' + esc(fb.interpretation) + '</p>' +
        '<table class="data-table"><thead><tr><th>Property</th><th>Before</th><th>After</th><th>Reason</th></tr></thead><tbody>' +
        allDeltas
          .map(
            (d) =>
              '<tr><td><code>' + esc(d.property) + '</code></td><td>' + esc(d.before) + '</td><td><strong>' + esc(d.after) + '</strong></td><td>' + esc(d.reason) + '</td></tr>'
          )
          .join('') +
        '</tbody></table>';
    } else {
      fbOut.hidden = true;
    }

    const bundleOut = $('generated-bundle-banner');
    if (state.bootstrap.lastGeneratedBundle) {
      const b = state.bootstrap.lastGeneratedBundle;
      bundleOut.hidden = false;
      bundleOut.innerHTML =
        '<strong>Active Generated Bundle:</strong> ' + esc(b.systemName) + ' (<code>v' + esc(b.version) + '</code>) · ' +
        esc(b.writtenFiles.length) + ' files written to <code>' + esc(b.outputDir) + '</code>';
    } else {
      bundleOut.hidden = true;
    }
  }

  // --- Tab 2: Foundations & Motion ---
  function renderFoundations() {
    if (!state.bootstrap) return;
    const primary = getToken('color.brand.primary', '#2563EB');
    const radiusRaw = getToken('radius.md', '10px');
    const radiusNum = parseInt(radiusRaw, 10) || 10;
    const fontBody = getToken('typography.font.body', 'Pretendard Variable, Inter, system-ui, sans-serif');
    const spacingRaw = getToken('space.cardPadding', '20px');
    const spacingNum = parseInt(spacingRaw, 10) || 20;
    const motionDurRaw = getToken('motion.duration.normal', '220ms');
    const motionDurNum = parseInt(motionDurRaw, 10) || 220;
    const motionEase = getToken('motion.easing.standard', 'cubic-bezier(0.2, 0.8, 0.2, 1)');
    const reducedMotion = getToken('motion.reducedMotion', 'respect-system') === 'reduced';

    const colorInput = $('input-primary-color');
    if (colorInput && /^#[0-9a-f]{6}$/i.test(primary)) {
      colorInput.value = primary;
    }
    $('input-primary-color-hex').textContent = primary;
    $('input-radius').value = String(radiusNum);
    $('input-radius-val').textContent = radiusNum + 'px';
    $('input-spacing').value = String(spacingNum);
    $('input-spacing-val').textContent = spacingNum + 'px';
    $('input-motion-duration').value = String(motionDurNum);
    $('input-motion-duration-val').textContent = motionDurNum + 'ms';
    $('toggle-reduced-motion').checked = reducedMotion;

    const fontSelect = $('select-font-family');
    if (fontSelect) {
      let matched = false;
      for (const opt of fontSelect.options) {
        if (opt.value === fontBody) matched = true;
      }
      if (!matched) {
        const opt = document.createElement('option');
        opt.value = fontBody;
        opt.textContent = fontBody;
        fontSelect.appendChild(opt);
      }
      fontSelect.value = fontBody;
    }

    const easeSelect = $('select-motion-easing');
    if (easeSelect) {
      let matched = false;
      for (const opt of easeSelect.options) {
        if (opt.value === motionEase) matched = true;
      }
      if (!matched) {
        const opt = document.createElement('option');
        opt.value = motionEase;
        opt.textContent = motionEase;
        easeSelect.appendChild(opt);
      }
      easeSelect.value = motionEase;
    }

    updateFoundationLiveStage();
  }

  let activeMotionRafId = 0;

  function updateFoundationLiveStage() {
    const primary = $('input-primary-color').value || '#2563EB';
    const radius = ($('input-radius').value || '10') + 'px';
    const spacing = ($('input-spacing').value || '20') + 'px';
    const font = $('select-font-family').value || 'system-ui, sans-serif';
    const durMs = parseInt($('input-motion-duration').value || '220', 10);
    const speed = parseFloat($('select-motion-speed').value || '1');
    const easing = $('select-motion-easing').value || 'cubic-bezier(0.2, 0.8, 0.2, 1)';
    const reduced = $('toggle-reduced-motion').checked;

    $('input-primary-color-hex').textContent = primary;
    $('input-radius-val').textContent = radius;
    $('input-spacing-val').textContent = spacing;
    $('input-motion-duration-val').textContent = durMs + 'ms';

    const stage = $('foundations-live-stage');
    const effectiveMs = reduced ? 0 : Math.max(10, Math.round(durMs / speed));
    if (stage) {
      stage.style.setProperty('--preview-primary', primary);
      stage.style.setProperty('--preview-radius', radius);
      stage.style.setProperty('--preview-padding', spacing);
      stage.style.setProperty('--preview-font', font);
      stage.style.setProperty('--preview-duration', effectiveMs + 'ms');
      stage.style.setProperty('--preview-easing', easing);
    }
    const motionBadge = $('motion-stage-meta');
    if (motionBadge) {
      motionBadge.textContent = reduced
        ? 'Reduced Motion Active (<= 10ms clamp: 0ms)'
        : effectiveMs + 'ms · ' + easing + ' · ' + speed + 'x';
    }
    const fpsReadout = $('motion-fps-readout');
    if (fpsReadout) {
      fpsReadout.dataset.reducedMotion = reduced ? 'true' : 'false';
      fpsReadout.dataset.effectiveDurationMs = String(effectiveMs);
      if (reduced) {
        if (activeMotionRafId) {
          cancelAnimationFrame(activeMotionRafId);
          activeMotionRafId = 0;
        }
        fpsReadout.textContent = 'Reduced-motion clamp: <= 10ms (0ms active)';
      } else if (!fpsReadout.dataset.fps || fpsReadout.textContent.indexOf('Reduced-motion') !== -1) {
        fpsReadout.textContent = 'rAF: ready · ' + effectiveMs + 'ms (' + speed + 'x)';
      }
    }
  }

  // --- Tab 3: Components & Diff ---
  function renderComponents() {
    if (!state.bootstrap) return;
    const spec = state.bootstrap.activeSpec;
    const listEl = $('components-list');
    const groups = ['component', 'pattern', 'domain', 'template', 'primitive'];
    listEl.innerHTML = groups
      .map((cat) => {
        const items = spec.components.filter((c) => c.category === cat);
        if (items.length === 0) return '';
        return (
          '<div class="comp-group">' +
            '<div class="comp-group-title">' + esc(cat.toUpperCase()) + ' (' + items.length + ')</div>' +
            items
              .map(
                (c) =>
                  '<button class="comp-list-item ' +
                  (c.id === state.selectedComponentId ? 'active' : '') +
                  '" data-select-component="' + esc(c.id) + '">' +
                    '<span>' + esc(c.name) + '</span>' +
                    '<span class="muted small">' + esc(c.variants.length) + 'v</span>' +
                  '</button>'
              )
              .join('') +
          '</div>'
        );
      })
      .join('');

    const comp = spec.components.find((c) => c.id === state.selectedComponentId) || spec.components[0];
    const previewEl = $('component-live-preview');
    if (!comp) {
      previewEl.innerHTML = '<div class="empty-state">No components in active spec.</div>';
      return;
    }

    const primary = getToken('color.brand.primary', '#2563EB');
    const radius = getToken('radius.md', '10px');
    const pad = getToken('space.cardPadding', '20px');
    const font = getToken('typography.font.body', 'system-ui, sans-serif');
    const dur = getToken('motion.duration.normal', '220ms');

    const variantValues = comp.variants[0] ? comp.variants[0].values : ['default'];
    if (!variantValues.includes(state.selectedComponentVariant)) {
      state.selectedComponentVariant = comp.variants[0] && comp.variants[0].defaultValue
        ? comp.variants[0].defaultValue
        : variantValues[0];
    }

    const stateNames = comp.states.map((s) => s.name);
    if (!stateNames.includes(state.selectedComponentState)) {
      state.selectedComponentState = stateNames[0] || 'default';
    }

    let renderedWidget = '';
    const v = state.selectedComponentVariant;
    const st = state.selectedComponentState;
    if (comp.name.toLowerCase().includes('button')) {
      const bg = v === 'secondary' ? '#1e293b' : v === 'ghost' ? 'transparent' : v === 'danger' ? '#dc2626' : primary;
      const border = v === 'ghost' ? '1px solid ' + primary : '1px solid transparent';
      const color = v === 'ghost' ? primary : '#ffffff';
      const opacity = st === 'disabled' ? '0.45' : '1';
      renderedWidget =
        '<button type="button" style="background:' + esc(bg) + ';color:' + esc(color) + ';border:' + esc(border) +
        ';border-radius:' + esc(radius) + ';padding:11px 20px;font-family:' + esc(font) + ';font-weight:600;opacity:' + opacity +
        ';transition:all ' + esc(dur) + ' ease;box-shadow:' + (st === 'focus-visible' ? '0 0 0 3px #93c5fd' : 'none') + ';">' +
        (st === 'loading' ? '⏳ Processing…' : 'Primary Action (' + esc(v) + ' / ' + esc(st) + ')') +
        '</button>';
    } else if (comp.name.toLowerCase().includes('input')) {
      const borderColor = st === 'error' ? '#ef4444' : st === 'focus' ? primary : '#cbd5e1';
      renderedWidget =
        '<div style="width:320px;font-family:' + esc(font) + ';text-align:left;">' +
          '<label style="display:block;font-size:12px;margin-bottom:6px;color:#334155;">Email address</label>' +
          '<input type="text" ' + (st === 'disabled' ? 'disabled' : '') + ' value="designer@studio.local" style="width:100%;padding:10px 12px;border-radius:' + esc(radius) +
          ';border:2px solid ' + esc(borderColor) + ';background:' + (v === 'filled' ? '#f1f5f9' : '#ffffff') + ';color:#0f172a;" />' +
          (st === 'error' ? '<div style="color:#ef4444;font-size:12px;margin-top:4px;">Invalid email format</div>' : '') +
        '</div>';
    } else if (comp.name.toLowerCase().includes('dialog')) {
      renderedWidget =
        '<div style="width:360px;background:#ffffff;color:#0f172a;border-radius:' + esc(radius) + ';padding:' + esc(pad) +
        ';font-family:' + esc(font) + ';box-shadow:0 18px 40px rgba(15,23,42,.28);text-align:left;">' +
          '<h4 style="margin:0 0 8px;">Confirm Design Token Update</h4>' +
          '<p style="margin:0 0 16px;font-size:13px;color:#475569;">Applies live across Studio, Claude, and Codex SSOT (' + esc(v) + ').</p>' +
          '<div style="display:flex;gap:8px;justify-content:flex-end;">' +
            '<span style="padding:8px 14px;border-radius:' + esc(radius) + ';border:1px solid #cbd5e1;font-size:13px;">Cancel</span>' +
            '<span style="padding:8px 14px;border-radius:' + esc(radius) + ';background:' + esc(primary) + ';color:#fff;font-size:13px;font-weight:600;">Apply</span>' +
          '</div>' +
        '</div>';
    } else {
      renderedWidget =
        '<div style="width:360px;background:#ffffff;color:#0f172a;border-radius:' + esc(radius) + ';padding:' + esc(pad) +
        ';font-family:' + esc(font) + ';border:1px solid #e2e8f0;box-shadow:0 8px 24px rgba(15,23,42,.12);text-align:left;">' +
          '<div style="font-size:11px;text-transform:uppercase;color:' + esc(primary) + ';font-weight:700;margin-bottom:6px;">' + esc(comp.category + ' · ' + v + ' · ' + st) + '</div>' +
          '<h4 style="margin:0 0 6px;">' + esc(comp.name) + '</h4>' +
          '<p style="margin:0 0 12px;font-size:13px;color:#475569;">' + esc(comp.description) + '</p>' +
          '<div style="font-size:12px;color:#64748b;">Tokens: ' + esc((comp.tokenRefs || []).join(', ')) + '</div>' +
        '</div>';
    }

    previewEl.innerHTML =
      '<div class="comp-preview-toolbar">' +
        '<div><strong>' + esc(comp.name) + '</strong> <span class="pill">' + esc(comp.category) + '</span></div>' +
        '<div class="inline-controls">' +
          '<label class="small">Variant <select id="comp-preview-variant">' +
            variantValues.map((val) => '<option value="' + esc(val) + '"' + (val === v ? ' selected' : '') + '>' + esc(val) + '</option>').join('') +
          '</select></label>' +
          '<label class="small">State <select id="comp-preview-state">' +
            stateNames.map((sn) => '<option value="' + esc(sn) + '"' + (sn === st ? ' selected' : '') + '>' + esc(sn) + '</option>').join('') +
          '</select></label>' +
        '</div>' +
      '</div>' +
      '<div class="component-stage-canvas">' + renderedWidget + '</div>' +
      '<div class="comp-diff-box">' +
        '<div class="panel-subhead">Recent SSOT Changes &amp; Diff</div>' +
        (state.bootstrap.history || [])
          .slice(0, 5)
          .map(
            (h) =>
              '<div class="history-row"><span class="pill">' + esc(h.action) + '</span> <span>' + esc(h.summary) + '</span> <span class="muted small">' + esc(h.timestamp.slice(11, 19)) + '</span></div>'
          )
          .join('') +
      '</div>';

    const varSel = $('comp-preview-variant');
    if (varSel) {
      varSel.addEventListener('change', (e) => {
        state.selectedComponentVariant = e.target.value;
        renderComponents();
      });
    }
    const stSel = $('comp-preview-state');
    if (stSel) {
      stSel.addEventListener('change', (e) => {
        state.selectedComponentState = e.target.value;
        renderComponents();
      });
    }
  }

  // --- Tab 4: Graph SSOT Explorer ---
  function renderGraph() {
    if (!state.bootstrap) return;
    const g = state.bootstrap.graph;
    $('graph-stats-bar').innerHTML =
      '<div class="stat-card"><span class="muted small">Nodes</span><strong>' + esc(g.totalNodes) + '</strong></div>' +
      '<div class="stat-card"><span class="muted small">Edges</span><strong>' + esc(g.totalEdges) + '</strong></div>' +
      '<div class="stat-card"><span class="muted small">Verified</span><strong class="ok">' + esc(g.statusCounts.verified) + '</strong></div>' +
      '<div class="stat-card"><span class="muted small">Stale</span><strong class="warn">' + esc(g.statusCounts.stale) + '</strong></div>' +
      '<div class="stat-card"><span class="muted small">Failed</span><strong class="err">' + esc(g.statusCounts.failed) + '</strong></div>' +
      '<div class="stat-card"><span class="muted small">Unknown</span><strong>' + esc(g.statusCounts.unknown) + '</strong></div>';

    document.querySelectorAll('[data-graph-status]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-graph-status') === state.selectedGraphStatus);
    });

    const nlBox = $('graph-nl-result');
    if (state.lastGraphNlResult) {
      const nl = state.lastGraphNlResult;
      nlBox.hidden = false;
      nlBox.innerHTML =
        '<div class="panel-subhead">Intent: <code>' + esc(nl.intent) + '</code> · Matched ' + esc((nl.matchedNodes || []).length) + ' node(s)</div>' +
        '<p class="small">' + esc(nl.answer) + '</p>';
    } else {
      nlBox.hidden = true;
    }

    const filtered =
      state.selectedGraphStatus === 'all'
        ? g.nodes
        : g.nodes.filter((n) => n.status === state.selectedGraphStatus);

    $('graph-node-list').innerHTML = filtered
      .slice(0, 80)
      .map(
        (n) =>
          '<button class="graph-node-row ' + (n.id === state.selectedGraphUrn ? 'active' : '') + '" data-select-urn="' + esc(n.id) + '">' +
            '<span class="status-dot status-' + esc(n.status) + '"></span>' +
            '<span class="node-main"><strong>' + esc(n.title) + '</strong><code class="small muted">' + esc(n.id) + '</code></span>' +
            '<span class="pill">' + esc(n.scope + ':' + n.kind) + '</span>' +
          '</button>'
      )
      .join('');
  }

  // --- Tab 5: Benchmarks & Knowledge ---
  function renderBenchmarks() {
    if (!state.bootstrap) return;
    const k = state.bootstrap.knowledge;
    $('benchmarks-summary-bar').innerHTML =
      '<div class="stat-card"><span class="muted small">Knowledge Version</span><strong>' + esc(k.version) + '</strong></div>' +
      '<div class="stat-card"><span class="muted small">Sources</span><strong>' + esc(k.sourceCount) + '</strong></div>' +
      '<div class="stat-card"><span class="muted small">Redistributable</span><strong class="ok">' + esc(k.redistributableCount) + '</strong></div>' +
      '<div class="stat-card"><span class="muted small">Reference-Only</span><strong class="warn">' + esc(k.restrictedCount) + '</strong></div>' +
      '<div class="stat-card"><span class="muted small">Custom Registered</span><strong>' + esc((k.customBenchmarks || []).length) + '</strong></div>';

    $('benchmark-sources-grid').innerHTML = (k.sources || [])
      .map(
        (s) =>
          '<article class="source-card">' +
            '<div class="source-head">' +
              '<strong>' + esc(s.name) + '</strong>' +
              (s.redistributable
                ? '<span class="badge badge-ok">' + esc(s.license) + ' · Knowledge Redistributable</span>'
                : '<span class="badge badge-warn">Reference-Only · redistributable: false</span>') +
            '</div>' +
            '<p class="small muted">' + esc(s.summary || '') + '</p>' +
            '<div class="small"><code>' + esc(s.repoOrUrl) + '</code> · Components: ' + esc((s.componentsAnalyzed || []).length) + '</div>' +
          '</article>'
      )
      .join('');

    const customList = k.customBenchmarks || [];
    $('custom-benchmarks-list').innerHTML =
      customList.length === 0
        ? '<p class="small muted">No custom benchmarks registered yet. Register a GitHub repo, local internal library, or service reference below.</p>'
        : customList
            .map(
              (c) =>
                '<div class="history-row"><span class="pill">' + esc(c.visibility) + '</span> <strong>' + esc(c.name) + '</strong> <code class="small">' + esc(c.location) + '</code> <span class="badge ' + (c.redistributable ? 'badge-ok' : 'badge-warn') + '">' + (c.redistributable ? 'public-export-ok' : 'non-redistributable') + '</span></div>'
            )
            .join('');

    const compSelect = $('select-compare-component');
    if (compSelect && compSelect.options.length === 0) {
      compSelect.innerHTML = (k.coreComponents || ['Button', 'Dialog'])
        .map((c) => '<option value="' + esc(c) + '">' + esc(c) + '</option>')
        .join('');
      compSelect.value = state.selectedCompareComponent;
    }

    const matrixEl = $('benchmark-compare-table');
    const matrix = state.benchmarksFull && state.benchmarksFull.comparisons;
    if (!matrix || !Array.isArray(matrix.comparisons)) {
      matrixEl.innerHTML = '<p class="small muted">Loading cross-library comparison matrix from knowledge/v1.0.0…</p>';
      return;
    }
    const entry = matrix.comparisons.find((c) => c.component === state.selectedCompareComponent) || matrix.comparisons[0];
    if (!entry) {
      matrixEl.innerHTML = '<p class="small muted">No comparison data for selected component.</p>';
      return;
    }
    matrixEl.innerHTML =
      '<table class="data-table"><thead><tr><th>Library</th><th>Category</th><th>License Boundary</th><th>API Design</th><th>Accessibility</th><th>Visual Craft</th></tr></thead><tbody>' +
      entry.libraries
        .map(
          (lib) =>
            '<tr>' +
              '<td><strong>' + esc(lib.libraryName) + '</strong></td>' +
              '<td>' + esc(lib.category) + '</td>' +
              '<td>' + (lib.redistributable ? '<span class="badge badge-ok">OSS Knowledge</span>' : '<span class="badge badge-warn">Reference-Only</span>') + '</td>' +
              '<td class="small">' + esc(lib.axes.apiDesign) + '</td>' +
              '<td class="small">' + esc(lib.axes.accessibility) + '</td>' +
              '<td class="small">' + esc(lib.axes.visualCraft) + '</td>' +
            '</tr>'
        )
        .join('') +
      '</tbody></table>';
  }

  // --- Tab 6: Figma & Integrations ---
  function renderIntegrations() {
    if (!state.bootstrap) return;
    const figma = state.bootstrap.figma;
    $('toggle-figma-read').checked = Boolean(figma.policy.readEnabled);
    $('toggle-figma-write').checked = Boolean(figma.policy.writeEnabled);
    $('toggle-figma-livesync').checked = Boolean(figma.policy.liveSyncEnabled);

    const statusEl = $('figma-sync-status');
    if (state.lastFigmaError) {
      statusEl.innerHTML =
        '<div class="alert alert-error"><strong>Permission Refused (' + esc(state.lastFigmaError.code || 'DENIED') + '):</strong> ' +
        esc(state.lastFigmaError.message) + '</div>';
    } else if (figma.lastSync) {
      statusEl.innerHTML =
        '<div class="alert alert-ok"><strong>Last Sync (' + esc(figma.lastSync.mode) + '):</strong> ' +
        esc(figma.lastSync.fileKey) + ' · Auto-merged: ' + esc(figma.lastSync.autoMergedCount) +
        ' · Conflicts: ' + esc(figma.lastSync.conflictCount) + '</div>';
    } else {
      statusEl.innerHTML =
        '<div class="alert alert-muted">Figma Flow permissions default to OFF (zero silent writes). Toggle permissions above or test sync to verify refusal guardrails.</div>';
    }

    const conflictsEl = $('figma-conflicts-list');
    const conflicts = figma.conflicts || [];
    if (conflicts.length === 0) {
      conflictsEl.innerHTML = '<p class="small muted">No unresolved SSOT merge conflicts.</p>';
    } else {
      conflictsEl.innerHTML = conflicts
        .map((c) => {
          const figmaChange = (c.incomingChanges || []).find((ch) => ch.channel === 'figma');
          const codeChange = (c.incomingChanges || []).find((ch) => ch.channel === 'code');
          return (
            '<div class="conflict-card">' +
              '<div class="source-head"><strong>' + esc(c.propertyPath) + '</strong> <span class="badge ' +
              (c.status === 'resolved' ? 'badge-ok' : 'badge-warn') + '">' + esc(c.status) + '</span></div>' +
              '<p class="small muted">Reason: ' + esc(c.reason) + ' · Base: <code>' + esc(JSON.stringify(c.baseValue)) + '</code></p>' +
              (c.status === 'unresolved'
                ? '<div class="inline-controls">' +
                    (figmaChange
                      ? '<button class="btn btn-sm" data-resolve-conflict="' + esc(c.id) + '" data-resolve-value="' + esc(String(figmaChange.value)) + '">Accept Figma (' + esc(String(figmaChange.value)) + ')</button>'
                      : '') +
                    (codeChange
                      ? '<button class="btn btn-sm" data-resolve-conflict="' + esc(c.id) + '" data-resolve-value="' + esc(String(codeChange.value)) + '">Accept Code (' + esc(String(codeChange.value)) + ')</button>'
                      : '') +
                  '</div>'
                : '<p class="small ok">Resolved to <code>' + esc(JSON.stringify(c.resolution && c.resolution.chosenValue)) + '</code></p>') +
            '</div>'
          );
        })
        .join('');
    }

    $('extensions-list').innerHTML = (state.bootstrap.extensions || [])
      .map(
        (ext) =>
          '<div class="history-row"><span class="pill">' + esc(ext.kind) + '</span> <strong>' + esc(ext.name) + '</strong> <code class="small">' + esc(ext.id + '@' + ext.version) + '</code> ' +
          (ext.builtIn ? '<span class="badge badge-ok">built-in</span>' : '<span class="badge badge-muted">custom</span>') +
          '</div>'
      )
      .join('');

    const auditEl = $('ai-audit-result');
    const audit = state.bootstrap.lastAiAudit;
    if (!audit) {
      auditEl.innerHTML = '<p class="small muted">Run AI Consumer Audit to verify token usage, raw values, and component reuse rules (Q26).</p>';
    } else {
      auditEl.innerHTML =
        '<div class="alert ' + (audit.compliant ? 'alert-ok' : 'alert-warn') + '"><strong>Audit Result:</strong> ' +
        (audit.compliant ? 'COMPLIANT (0 violations)' : audit.violations.length + ' violation(s) detected') + '</div>' +
        (audit.violations || [])
          .map(
            (v) =>
              '<div class="history-row"><span class="badge badge-warn">' + esc(v.code) + '</span> <strong>' + esc(v.target) + '</strong> — ' + esc(v.message) + '</div>'
          )
          .join('');
    }
  }

  // --- Tab 7: Self-Improvement & Approvals ---
  function renderApprovals() {
    if (!state.bootstrap) return;
    const ap = state.bootstrap.approvals;
    const reports = ap.reports || [];
    const reportsEl = $('approval-reports-list');
    if (reports.length === 0) {
      reportsEl.innerHTML =
        '<div class="empty-state">Click <strong>Run Self-Improvement Scan</strong> to analyze local telemetry for recurring defects &amp; feature candidates (Q59-Q62).</div>';
    } else {
      reportsEl.innerHTML = reports
        .map((r) => {
          const isTerminal = r.status === 'approved' || r.status === 'rejected';
          return (
            '<article class="approval-card" data-report-id="' + esc(r.id) + '">' +
              '<div class="source-head"><h4>' + esc(r.title) + '</h4> <span class="badge badge-status-' + esc(r.status) + '">' + esc(r.status) + '</span></div>' +
              '<p class="small"><strong>Problem:</strong> ' + esc(r.problem) + '</p>' +
              '<p class="small"><strong>Root Cause:</strong> ' + esc(r.rootCause) + '</p>' +
              '<table class="data-table"><thead><tr><th>Metric</th><th>Before</th><th>After</th></tr></thead><tbody>' +
                (r.beforeAfterMetrics || [])
                  .map((m) => '<tr><td>' + esc(m.label) + '</td><td>' + esc(m.before) + '</td><td><strong>' + esc(m.after) + '</strong></td></tr>')
                  .join('') +
              '</tbody></table>' +
              '<p class="small muted"><strong>Remaining Risks:</strong> ' + esc((r.remainingRisks || []).join(' · ') || 'None') + '</p>' +
              '<p class="small muted"><strong>Impact URNs:</strong> <code>' + esc((r.impactGraphUrns || []).join(', ') || 'none') + '</code></p>' +
              '<div class="inline-controls">' +
                '<button class="btn btn-primary btn-sm" ' + (isTerminal ? 'disabled' : '') + ' data-decide-report="' + esc(r.id) + '" data-decide-status="approved">Approve</button>' +
                '<button class="btn btn-sm" ' + (isTerminal ? 'disabled' : '') + ' data-decide-report="' + esc(r.id) + '" data-decide-status="needs_improvement">Improve</button>' +
                '<button class="btn btn-sm" ' + (isTerminal ? 'disabled' : '') + ' data-decide-report="' + esc(r.id) + '" data-decide-status="on_hold">Hold</button>' +
                '<button class="btn btn-sm" ' + (isTerminal ? 'disabled' : '') + ' data-decide-report="' + esc(r.id) + '" data-decide-status="rejected">Reject</button>' +
                '<button class="btn btn-sm" ' + (isTerminal ? 'disabled' : '') + ' data-decide-report="' + esc(r.id) + '" data-decide-status="discussing">Discuss</button>' +
              '</div>' +
            '</article>'
          );
        })
        .join('');
    }

    const cmp = ap.cohortComparison;
    const cohortEl = $('cohort-metrics-panel');
    if (cmp) {
      const keys = ['humanInterventions', 'blindEvalScore', 'firstPassApprovalRate', 'regressionRate', 'docCodeMismatchCount'];
      cohortEl.innerHTML =
        '<div class="alert ' + (cmp.primarySuccess.met ? 'alert-ok' : 'alert-warn') + '"><strong>Q66 Verdict (' + esc(cmp.baselineVersion + ' → ' + cmp.candidateVersion) + '):</strong> ' + esc(cmp.primarySuccess.summary) + '</div>' +
        '<table class="data-table"><thead><tr><th>Metric</th><th>Baseline</th><th>Candidate</th><th>Status</th></tr></thead><tbody>' +
        keys
          .map((k) => {
            const d = cmp.deltas[k];
            return '<tr><td>' + esc(k) + '</td><td>' + esc(d.baseline) + '</td><td><strong>' + esc(d.candidate) + '</strong></td><td><span class="badge ' + (d.status === 'improved' ? 'badge-ok' : 'badge-warn') + '">' + esc(d.status) + '</span></td></tr>';
          })
          .join('') +
        '</tbody></table>';
    } else {
      const snapCount = Array.isArray(ap.cohortSnapshots) ? ap.cohortSnapshots.length : 0;
      cohortEl.innerHTML = snapCount === 0
        ? '<p class="small muted">No live cohort runs recorded yet (run dss_cohort_eval to populate).</p>'
        : '<p class="small muted">Recorded ' + esc(snapCount) + ' cohort snapshot; need at least 2 cohort snapshots in the same task set to render Q66 trend comparison.</p>';
    }

    const opt = ap.externalOptIn;
    $('toggle-external-opt-in').checked = Boolean(opt && opt.enabled);
    $('external-opt-in-meta').innerHTML =
      'Project: <code>' + esc(opt.projectId) + '</code> · Status: <strong>' + (opt.enabled ? 'Opted In (Active)' : 'Off by default (Q67)') + '</strong> · Isolated storage: <code>' + esc(opt.dataDir) + '</code>';
  }

  // --- Right Inspector ---
  function renderInspector() {
    if (!state.bootstrap) return;
    const el = $('right-inspector-body');
    if (state.activeTab === 'graph' && state.selectedGraphNodeDetails) {
      const det = state.selectedGraphNodeDetails.details;
      el.innerHTML =
        '<h4>' + esc(det.node.title) + '</h4>' +
        '<code class="small muted block">' + esc(det.node.id) + '</code>' +
        '<p class="small">' + esc(det.node.summary || '') + '</p>' +
        '<div class="inspector-section"><div class="panel-subhead">Dependencies (' + esc(det.dependencies.length) + ')</div>' +
          (det.dependencies.slice(0, 8).map((e) => '<div class="small"><code>' + esc(e.relation) + '</code> → ' + esc(e.target) + '</div>').join('') || '<div class="small muted">None</div>') +
        '</div>' +
        '<div class="inspector-section"><div class="panel-subhead">Impact (' + esc(det.impact.allImpactedUrns.length) + ' nodes)</div>' +
          (det.impact.allImpactedUrns.slice(0, 8).map((u) => '<div class="small"><code>' + esc(u) + '</code></div>').join('') || '<div class="small muted">No downstream impacts</div>') +
        '</div>' +
        '<div class="inspector-section"><div class="panel-subhead">History (' + esc(det.history.length) + ')</div>' +
          (det.history.slice(0, 5).map((h) => '<div class="small">' + esc(h.summary) + '</div>').join('') || '<div class="small muted">No events</div>') +
        '</div>' +
        '<div class="inspector-section"><div class="panel-subhead">Evidence (' + esc(det.evidence.length) + ')</div>' +
          (det.evidence.slice(0, 5).map((ev) => '<div class="small"><span class="pill">' + esc(ev.status) + '</span> ' + esc(ev.title) + '</div>').join('') || '<div class="small muted">No verification evidence attached</div>') +
        '</div>';
      return;
    }

    const spec = state.bootstrap.activeSpec;
    const comp = spec.components.find((c) => c.id === state.selectedComponentId) || spec.components[0];
    if (!comp) {
      el.innerHTML = '<p class="small muted">Select a component or graph node to inspect properties.</p>';
      return;
    }

    el.innerHTML =
      '<h4>' + esc(comp.name) + ' Inspector</h4>' +
      '<p class="small muted">' + esc(comp.description) + '</p>' +
      '<div class="inspector-section">' +
        '<div class="panel-subhead">Properties (' + esc(comp.props.length) + ')</div>' +
        comp.props.map((p) => '<div class="kv-row"><code>' + esc(p.name) + '</code><span class="muted small">' + esc(p.type) + ' = ' + esc(JSON.stringify(p.defaultValue)) + '</span></div>').join('') +
      '</div>' +
      '<div class="inspector-section">' +
        '<div class="panel-subhead">Variants (' + esc(comp.variants.length) + ')</div>' +
        comp.variants.map((v) => '<div class="kv-row"><strong>' + esc(v.name) + '</strong><span class="small">' + esc(v.values.join(', ')) + '</span></div>').join('') +
        '<form id="form-add-variant" class="mini-form">' +
          '<input id="input-new-variant-value" type="text" placeholder="Add variant value (e.g. tonal)" />' +
          '<button class="btn btn-sm" type="submit">Add Variant</button>' +
        '</form>' +
      '</div>' +
      '<div class="inspector-section">' +
        '<div class="panel-subhead">States (' + esc(comp.states.length) + ')</div>' +
        '<div class="token-chip-row">' + comp.states.map((s) => '<span class="chip">' + esc(s.name) + '</span>').join('') + '</div>' +
      '</div>' +
      '<div class="inspector-section">' +
        '<div class="panel-subhead">Bound Tokens (' + esc(comp.tokenRefs.length) + ')</div>' +
        comp.tokenRefs.map((ref) => '<div class="kv-row"><code>' + esc(ref) + '</code><span class="small">' + esc(getToken(ref, '—')) + '</span></div>').join('') +
      '</div>';

    const form = $('form-add-variant');
    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const val = $('input-new-variant-value').value.trim();
        if (!val) return;
        const targetVariantName = (comp.variants[0] && comp.variants[0].name) || 'variant';
        try {
          await apiFetch('/api/ssot/edit', {
            method: 'POST',
            body: JSON.stringify({
              reason: 'Add variant "' + val + '" to ' + comp.name,
              componentUpdate: {
                id: comp.id,
                addVariant: { name: targetVariantName, values: [val] },
              },
            }),
          });
          showToast('Added variant "' + val + '" to ' + comp.name, 'ok');
          await loadBootstrap();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }
  }

  // --- Bottom Workbench Bar (Changes · History · Compare · Validation) ---
  function renderBottomDrawer() {
    if (!state.bootstrap) return;
    const el = $('bottom-drawer-content');
    const hist = state.bootstrap.history || [];
    if (state.activeBottomTab === 'changes') {
      const latest = hist[0];
      el.innerHTML = latest
        ? '<strong>Latest Change:</strong> [' + esc(latest.action) + '] ' + esc(latest.summary) + ' · Changed: <code>' + esc((latest.changedPaths || []).join(', ')) + '</code>'
        : 'No recorded changes yet.';
    } else if (state.activeBottomTab === 'history') {
      el.innerHTML = hist
        .map((h) => '<span class="chip">' + esc(h.action + ': ' + h.summary) + '</span>')
        .join(' ');
    } else if (state.activeBottomTab === 'compare') {
      const withDiff = hist.find((h) => h.before && h.after);
      el.innerHTML = withDiff
        ? '<strong>Last Direct Diff:</strong> ' +
          (Object.keys(withDiff.after)
            .map((key) => [key, JSON.stringify(withDiff.before[key]) ?? 'none', JSON.stringify(withDiff.after[key]) ?? 'none'])
            .filter(([, before, after]) => before !== after)
            .map(([key, before, after]) => '<div>' + esc(key) + ': Before <code>' + esc(before) + '</code> → After <code>' + esc(after) + '</code></div>')
            .join('') || 'No values changed.')
        : 'Perform a direct token edit or emotional feedback refinement to compare before/after values.';
    } else {
      const cons = state.bootstrap.graph.consistency;
      el.innerHTML =
        '<strong>Graph Validation:</strong> ' +
        (cons.releaseReady ? '<span class="ok">Release Ready</span>' : '<span class="warn">' + esc(cons.issueCount) + ' issue(s)</span>') +
        ' — ' + esc(cons.summary);
    }
  }

  function renderAll() {
    renderHeader();
    renderGenerate();
    renderFoundations();
    renderComponents();
    renderGraph();
    renderBenchmarks();
    renderIntegrations();
    renderApprovals();
    renderInspector();
    renderBottomDrawer();
  }

  function bindEvents() {
    document.querySelectorAll('[data-tab-target]').forEach((btn) => {
      btn.addEventListener('click', () => setActiveTab(btn.getAttribute('data-tab-target')));
    });

    document.querySelectorAll('[data-bottom-tab]').forEach((btn) => {
      btn.addEventListener('click', () => setBottomTab(btn.getAttribute('data-bottom-tab')));
    });

    $('btn-header-undo').addEventListener('click', async () => {
      try {
        await apiFetch('/api/ssot/undo', { method: 'POST', body: '{}' });
        showToast('Undid last SSOT edit', 'ok');
        await loadBootstrap();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    const archetypeSelect = $('select-archetype');
    if (archetypeSelect) {
      archetypeSelect.addEventListener('change', () => {
        state.selectedArchetype = archetypeSelect.value || 'instrument';
        renderAntiSlopStrip();
      });
    }

    // Tab 1 actions
    $('btn-generate-directions').addEventListener('click', async () => {
      const mode = $('select-mode').value;
      const refsRaw = $('input-references').value.trim();
      const references = refsRaw ? refsRaw.split(',').map((s) => s.trim()).filter(Boolean) : [];
      try {
        await apiFetch('/api/generate/directions', {
          method: 'POST',
          body: JSON.stringify({ ...readBriefForm(), mode, references }),
        });
        showToast('Generated 3 structurally distinct directions', 'ok');
        await loadBootstrap();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    $('btn-viewport-desktop').addEventListener('click', () => {
      state.previewViewport = 'desktop';
      renderGenerate();
    });
    $('btn-viewport-mobile').addEventListener('click', () => {
      state.previewViewport = 'mobile';
      renderGenerate();
    });

    $('btn-remix').addEventListener('click', async () => {
      try {
        await apiFetch('/api/generate/remix', {
          method: 'POST',
          body: JSON.stringify({
            selection: {
              atmosphereFrom: $('remix-atmosphere').value,
              buttonsFrom: $('remix-buttons').value,
              cardsFrom: $('remix-cards').value,
              motionFrom: $('remix-motion').value,
              motionAdjustment: $('remix-motion-adj').value,
            },
          }),
        });
        showToast('Remixed selected candidate traits', 'ok');
        await loadBootstrap();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    $('btn-apply-feedback').addEventListener('click', async () => {
      const feedback = $('input-feedback').value.trim();
      if (!feedback) return;
      try {
        await apiFetch('/api/generate/feedback', {
          method: 'POST',
          body: JSON.stringify({ feedback }),
        });
        showToast('Applied emotional feedback to active SSOT', 'ok');
        await loadBootstrap();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    $('btn-generate-system').addEventListener('click', async () => {
      try {
        await apiFetch('/api/generate/system', {
          method: 'POST',
          body: JSON.stringify(readBriefForm()),
        });
        showToast('Generated full design system and loaded into SSOT + Graph', 'ok');
        await loadBootstrap();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    if ($('btn-anti-slop-audit')) {
      $('btn-anti-slop-audit').addEventListener('click', async () => {
        try {
          const archetype = $('select-archetype') ? $('select-archetype').value : 'instrument';
          const res = await apiFetch('/api/anti-slop/audit', {
            method: 'POST',
            body: JSON.stringify({ archetype, mode: 'after' }),
          });
          state.lastAntiSlopAudit = res;
          renderAntiSlopStrip();
          const out = $('anti-slop-audit-readout');
          if (out) {
            out.innerHTML =
              '<strong>Verdict:</strong> <code>' + esc(res.verdict) + '</code> · ' +
              esc(res.counts.pass) + ' pass · ' + esc(res.counts.fail) + ' fail · ' +
              esc(res.counts.unverified) + ' unverified (Automated pass rate: ' + esc(res.automatedPassRate) + '%)';
          }
          showToast('67-check Anti-Slop audit complete (' + res.verdict + ')', 'ok');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }

    if ($('btn-anti-slop-fix')) {
      $('btn-anti-slop-fix').addEventListener('click', async () => {
        try {
          const archetype = $('select-archetype') ? $('select-archetype').value : 'instrument';
          const res = await apiFetch('/api/anti-slop/fix', {
            method: 'POST',
            body: JSON.stringify({ archetype, dryRun: true, approved: false }),
          });
          const out = $('anti-slop-audit-readout');
          if (out) {
            out.innerHTML =
              '<strong>Dry-Run Fix Preview:</strong> ' + esc(res.plannedChanges.length) +
              ' planned change(s) (before ' + esc(res.beforeScore) + '% → after ' + esc(res.afterScore) + '%). ' +
              '<pre class="code-box" style="margin-top:6px;">' + esc(res.diffPreview) + '</pre>';
          }
          showToast('Generated read-only Anti-Slop fix preview', 'ok');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }

    if ($('btn-generate-design-md')) {
      $('btn-generate-design-md').addEventListener('click', async () => {
        try {
          const archetype = $('select-archetype') ? $('select-archetype').value : 'instrument';
          const res = await apiFetch('/api/design-md', {
            method: 'POST',
            body: JSON.stringify({ action: 'generate', archetype }),
          });
          state.lastDesignMd = res.markdown;
          renderAntiSlopStrip();
          showToast('Generated DESIGN.md contract preview', 'ok');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }

    $('directions-grid').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-action="generate-from-direction"]');
      if (!btn) return;
      const directionId = btn.getAttribute('data-id');
      try {
        await apiFetch('/api/generate/system', {
          method: 'POST',
          body: JSON.stringify({ directionId, brandName: $('input-system-name').value.trim() }),
        });
        showToast('Generated full system from selected direction', 'ok');
        await loadBootstrap();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Tab 2 actions
    ['input-primary-color', 'input-radius', 'input-spacing', 'select-font-family', 'input-motion-duration', 'select-motion-easing', 'select-motion-speed', 'toggle-reduced-motion'].forEach((id) => {
      const el = $(id);
      if (el) el.addEventListener('input', updateFoundationLiveStage);
      if (el) el.addEventListener('change', updateFoundationLiveStage);
    });

    $('btn-play-motion').addEventListener('click', () => {
      const puck = $('motion-demo-puck');
      if (!puck) return;
      if (activeMotionRafId) {
        cancelAnimationFrame(activeMotionRafId);
        activeMotionRafId = 0;
      }
      updateFoundationLiveStage();
      puck.classList.toggle('is-active');

      const durMs = parseInt($('input-motion-duration').value || '220', 10);
      const speed = parseFloat($('select-motion-speed').value || '1');
      const reduced = $('toggle-reduced-motion').checked;
      const effectiveMs = reduced ? 0 : Math.max(10, Math.round(durMs / speed));
      const readout = $('motion-fps-readout');
      if (!readout) return;

      if (reduced) {
        readout.dataset.reducedMotion = 'true';
        readout.dataset.effectiveDurationMs = '0';
        readout.dataset.fps = '0';
        readout.dataset.avgFrameMs = '0';
        readout.dataset.maxFrameDeltaMs = '0';
        readout.dataset.frames = '0';
        readout.textContent = 'Reduced-motion clamp: <= 10ms (0ms instant)';
        return;
      }

      const sampleWindowMs = Math.max(220, Math.min(1100, effectiveMs + 80));
      const deltas = [];
      let startTs = 0;
      let prevTs = 0;

      const tick = (ts) => {
        if (!startTs) {
          startTs = ts;
          prevTs = ts;
        } else {
          const dt = ts - prevTs;
          if (dt > 0) deltas.push(dt);
          prevTs = ts;
        }
        const elapsed = ts - startTs;
        if (deltas.length > 0) {
          const sum = deltas.reduce((a, b) => a + b, 0);
          const avgMs = sum / deltas.length;
          const maxMs = Math.max.apply(null, deltas);
          const fps = avgMs > 0 ? Math.min(240, 1000 / avgMs) : 60;
          readout.dataset.reducedMotion = 'false';
          readout.dataset.effectiveDurationMs = String(effectiveMs);
          readout.dataset.fps = fps.toFixed(1);
          readout.dataset.avgFrameMs = avgMs.toFixed(2);
          readout.dataset.maxFrameDeltaMs = maxMs.toFixed(2);
          readout.dataset.frames = String(deltas.length);
          readout.textContent =
            fps.toFixed(1) +
            ' FPS · avg ' +
            avgMs.toFixed(1) +
            'ms · max ' +
            maxMs.toFixed(1) +
            'ms · ' +
            effectiveMs +
            'ms (' +
            speed +
            'x)';
        }
        if (elapsed < sampleWindowMs) {
          activeMotionRafId = requestAnimationFrame(tick);
        } else {
          activeMotionRafId = 0;
        }
      };
      activeMotionRafId = requestAnimationFrame(tick);
    });

    $('btn-save-token-edit').addEventListener('click', async () => {
      const primary = $('input-primary-color').value;
      const radius = $('input-radius').value + 'px';
      const spacing = $('input-spacing').value + 'px';
      const font = $('select-font-family').value;
      const duration = $('input-motion-duration').value + 'ms';
      const easing = $('select-motion-easing').value;
      const reduced = $('toggle-reduced-motion').checked ? 'reduced' : 'respect-system';
      try {
        await apiFetch('/api/ssot/edit', {
          method: 'POST',
          body: JSON.stringify({
            reason: 'Direct Studio foundations & motion token edit',
            tokens: [
              { name: 'color.brand.primary', category: 'color', value: primary },
              { name: 'radius.md', category: 'radius', value: radius },
              { name: 'space.cardPadding', category: 'spacing', value: spacing },
              { name: 'typography.font.body', category: 'typography', value: font },
              { name: 'motion.duration.normal', category: 'motion', value: duration },
              { name: 'motion.easing.standard', category: 'motion', value: easing },
              { name: 'motion.reducedMotion', category: 'motion', value: reduced },
            ],
          }),
        });
        showToast('Saved token edits to SSOT', 'ok');
        await loadBootstrap();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    $('btn-undo-edit').addEventListener('click', async () => {
      try {
        await apiFetch('/api/ssot/undo', { method: 'POST', body: '{}' });
        showToast('Undid last foundation edit', 'ok');
        await loadBootstrap();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Tab 3 actions
    $('components-list').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-select-component]');
      if (!btn) return;
      state.selectedComponentId = btn.getAttribute('data-select-component');
      renderComponents();
      renderInspector();
    });

    // Tab 4 actions
    document.querySelectorAll('[data-graph-status]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedGraphStatus = btn.getAttribute('data-graph-status');
        renderGraph();
      });
    });

    $('btn-graph-query').addEventListener('click', async () => {
      const query = $('input-graph-query').value.trim();
      try {
        const res = await apiFetch('/api/graph/query', {
          method: 'POST',
          body: JSON.stringify({ query, status: state.selectedGraphStatus }),
        });
        state.lastGraphNlResult = res.nlResult;
        renderGraph();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    $('graph-node-list').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-select-urn]');
      if (!btn) return;
      const urn = btn.getAttribute('data-select-urn');
      state.selectedGraphUrn = urn;
      renderGraph();
      try {
        state.selectedGraphNodeDetails = await apiFetch('/api/graph/node/' + encodeURIComponent(urn), { method: 'GET' });
        renderInspector();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Tab 5 actions
    $('select-compare-component').addEventListener('change', (e) => {
      state.selectedCompareComponent = e.target.value;
      renderBenchmarks();
    });

    $('form-register-benchmark').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await apiFetch('/api/benchmarks/register', {
          method: 'POST',
          body: JSON.stringify({
            slug: $('input-bm-slug').value.trim(),
            name: $('input-bm-name').value.trim(),
            sourceKind: $('select-bm-kind').value,
            location: $('input-bm-location').value.trim(),
            visibility: $('select-bm-visibility').value,
            notes: $('input-bm-notes').value.trim(),
          }),
        });
        showToast('Registered custom benchmark', 'ok');
        await loadBootstrap();
        await loadBenchmarksFull();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Tab 6 actions
    async function saveFigmaPermissions() {
      state.lastFigmaError = null;
      try {
        await apiFetch('/api/integrations/figma/permissions', {
          method: 'POST',
          body: JSON.stringify({
            readEnabled: $('toggle-figma-read').checked,
            writeEnabled: $('toggle-figma-write').checked,
            liveSyncEnabled: $('toggle-figma-livesync').checked,
          }),
        });
        showToast('Updated Figma Flow permissions', 'ok');
        await loadBootstrap();
      } catch (err) {
        showToast(err.message, 'error');
      }
    }

    ['toggle-figma-read', 'toggle-figma-write', 'toggle-figma-livesync'].forEach((id) => {
      $(id).addEventListener('change', saveFigmaPermissions);
    });

    $('btn-figma-sync').addEventListener('click', async () => {
      state.lastFigmaError = null;
      try {
        await apiFetch('/api/integrations/figma/sync', {
          method: 'POST',
          body: JSON.stringify({
            mode: $('select-figma-mode').value,
            propertyPath: 'tokens.radius.md',
            figmaValue: '16px',
            simulateConflict: $('toggle-figma-conflict').checked,
            codeValue: '8px',
          }),
        });
        showToast('Figma Flow sync completed', 'ok');
        await loadBootstrap();
      } catch (err) {
        state.lastFigmaError = {
          code: err.data && err.data.code,
          message: err.message,
        };
        renderIntegrations();
        showToast(err.message, 'error');
      }
    });

    $('figma-conflicts-list').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-resolve-conflict]');
      if (!btn) return;
      try {
        await apiFetch('/api/integrations/figma/resolve', {
          method: 'POST',
          body: JSON.stringify({
            conflictId: btn.getAttribute('data-resolve-conflict'),
            chosenValue: btn.getAttribute('data-resolve-value'),
            rationale: 'Resolved via Studio conflict inspector',
          }),
        });
        showToast('Resolved Figma merge conflict', 'ok');
        await loadBootstrap();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    $('form-register-extension').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await apiFetch('/api/integrations/extensions/register', {
          method: 'POST',
          body: JSON.stringify({
            id: $('input-ext-id').value.trim(),
            name: $('input-ext-name').value.trim(),
            kind: $('select-ext-kind').value,
            version: '1.0.0',
          }),
        });
        showToast('Registered custom extension', 'ok');
        $('input-ext-id').value = '';
        $('input-ext-name').value = '';
        await loadBootstrap();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    $('btn-ai-audit').addEventListener('click', async () => {
      try {
        await apiFetch('/api/integrations/audit', {
          method: 'POST',
          body: '{}',
        });
        showToast('AI Consumer violation audit completed', 'ok');
        await loadBootstrap();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    const getNpmInputs = () => ({
      bundleDir: ($('input-npm-bundle-dir') && $('input-npm-bundle-dir').value.trim()) || undefined,
      packageName: ($('input-npm-package-name') && $('input-npm-package-name').value.trim()) || undefined,
      operator: (($('input-npm-operator') && $('input-npm-operator').value.trim()) || getOperatorName()),
    });

    if ($('btn-npm-prepare')) {
      $('btn-npm-prepare').addEventListener('click', async () => {
        try {
          const inp = getNpmInputs();
          const res = await apiFetch('/api/npm/prepare', {
            method: 'POST',
            body: JSON.stringify({ bundleDir: inp.bundleDir, packageName: inp.packageName }),
          });
          const out = $('npm-publish-result');
          if (out) {
            out.innerHTML =
              '<strong>Prepared:</strong> <code>' + esc(res.packageName) + '@' + esc(res.version) + '</code> · ' +
              esc(res.tarballFiles.length) + ' tarball files · <code>private: true</code> locked.';
          }
          showToast('npm package prepared (private: true locked)', 'ok');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }

    if ($('btn-npm-dry-run')) {
      $('btn-npm-dry-run').addEventListener('click', async () => {
        try {
          const inp = getNpmInputs();
          const res = await apiFetch('/api/npm/dry-run', {
            method: 'POST',
            body: JSON.stringify({ bundleDir: inp.bundleDir, packageName: inp.packageName }),
          });
          const out = $('npm-publish-result');
          if (out) {
            out.innerHTML =
              '<strong>Dry-Run Plan:</strong> ready=<code>' + esc(res.readyToPublish) + '</code> · ' +
              esc(res.tarballFiles.length) + ' files · blockers=<code>' + esc(res.blockers.length) + '</code> · ' +
              'manual: <code>' + esc(res.manualCommand) + '</code>';
          }
          showToast('npm publish dry-run plan complete', 'ok');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }

    if ($('btn-npm-issue-token')) {
      $('btn-npm-issue-token').addEventListener('click', async () => {
        try {
          const inp = getNpmInputs();
          const res = await apiFetch('/api/npm/issue-publish-token', {
            method: 'POST',
            body: JSON.stringify({
              bundleDir: inp.bundleDir,
              packageName: inp.packageName,
              issuedTo: inp.operator,
            }),
          });
          state.lastNpmPublishToken = res.token;
          const out = $('npm-publish-result');
          if (out) {
            out.innerHTML =
              '<strong>Human Token Issued:</strong> bound to <code>' + esc(res.issuedTo) +
              '</code> (single-use, expires in 10m).';
          }
          showToast('Single-use human publish token issued', 'ok');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }

    if ($('btn-npm-publish')) {
      $('btn-npm-publish').addEventListener('click', async () => {
        try {
          const inp = getNpmInputs();
          const optIn = Boolean($('toggle-npm-opt-in') && $('toggle-npm-opt-in').checked);
          const res = await apiFetch('/api/npm/publish', {
            method: 'POST',
            body: JSON.stringify({
              bundleDir: inp.bundleDir,
              packageName: inp.packageName,
              dryRun: true,
              userExplicitlyApproved: optIn,
              approvedBy: inp.operator,
              confirmationToken: state.lastNpmPublishToken || '',
            }),
          });
          state.lastNpmPublishToken = null;
          const out = $('npm-publish-result');
          if (out) {
            out.innerHTML =
              '<strong>Opt-In Publish Verified (Dry-Run):</strong> ' + esc(res.auditNote);
          }
          showToast('Verified opt-in npm publish flow (dry-run)', 'ok');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }

    // Tab 7 actions
    $('btn-improve-scan').addEventListener('click', async () => {
      try {
        await apiFetch('/api/self-improvement/scan', {
          method: 'POST',
          body: JSON.stringify({ trigger: 'periodic' }),
        });
        showToast('Self-improvement scan complete', 'ok');
        await loadBootstrap();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    $('approval-reports-list').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-decide-report]');
      if (!btn) return;
      try {
        const reportId = btn.getAttribute('data-decide-report');
        const nextStatus = btn.getAttribute('data-decide-status');
        const decidedBy = requireOperatorName('submitting approval report decisions');
        const issued = await apiFetch('/api/approvals/issue-token', {
          method: 'POST',
          body: JSON.stringify({ reportId, issuedTo: decidedBy }),
        });
        await apiFetch('/api/self-improvement/decide', {
          method: 'POST',
          body: JSON.stringify({
            reportId,
            nextStatus,
            decidedBy,
            humanApprovalToken: issued.token,
          }),
        });
        showToast('Updated approval report decision', 'ok');
        await loadBootstrap();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    $('toggle-external-opt-in').addEventListener('change', async (e) => {
      try {
        const optedInBy = requireOperatorName('updating Q67 External Project Opt-In');
        await apiFetch('/api/self-improvement/external-opt-in', {
          method: 'POST',
          body: JSON.stringify({
            enabled: e.target.checked,
            optedInBy,
          }),
        });
        showToast('Updated Q67 External Project Opt-In', 'ok');
        await loadBootstrap();
      } catch (err) {
        e.target.checked = !e.target.checked;
        showToast(err.message, 'error');
      }
    });
  }

  function connectSse() {
    if (typeof EventSource === 'undefined') return;
    const es = new EventSource('/api/events');
    es.onopen = function () {
      state.sseConnected = true;
      renderHeader();
    };
    es.onerror = function () {
      state.sseConnected = false;
      renderHeader();
    };
    es.onmessage = function (ev) {
      try {
        const parsed = JSON.parse(ev.data);
        if (parsed && parsed.type && parsed.type !== 'connected') {
          loadBootstrap().catch(() => {});
        }
      } catch {
        // Ignore keepalive comments
      }
    };
  }

  document.addEventListener('DOMContentLoaded', function () {
    bindEvents();
    setActiveTab('generate');
    connectSse();
    loadBootstrap().catch((err) => showToast(err.message, 'error'));
  });
})();
`;
