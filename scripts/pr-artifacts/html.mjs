/**
 * Self-contained HTML/CSS/SVG helpers for GitHub `embedded_html` Pull Request Artifacts.
 * Uses zero external assets or CDN requests so rendering stays fast and CSP-safe.
 */

/**
 * Escapes HTML special characters to prevent markup injection.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Formats byte counts cleanly for bundle and APK tables.
 * @param {number} bytes
 * @returns {string}
 */
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Formats millisecond durations concisely.
 * @param {number} ms
 * @returns {string}
 */
export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(2)} s`;
  const mins = Math.floor(ms / 60_000);
  const secs = Math.round((ms % 60_000) / 1000);
  return `${mins}m ${secs}s`;
}

/**
 * Renders a small status pill.
 * @param {'pass' | 'fail' | 'warn' | 'info' | 'neutral'} tone
 * @param {string} label
 * @returns {string}
 */
export function pill(tone, label) {
  return `<span class="pill pill-${escapeHtml(tone)}">${escapeHtml(label)}</span>`;
}

/**
 * Renders an inline horizontal SVG bar (0..100%).
 * @param {number} pct
 * @param {'accent' | 'pass' | 'warn' | 'fail'} [tone]
 * @returns {string}
 */
export function bar(pct, tone = 'accent') {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));
  return `<div class="bar-track" aria-hidden="true"><div class="bar-fill bar-${escapeHtml(tone)}" style="width:${clamped.toFixed(1)}%"></div></div>`;
}

/**
 * Renders an inline SVG sparkline for a numeric series.
 * @param {Array<number | null>} values
 * @param {{ width?: number, height?: number, stroke?: string }} [opts]
 * @returns {string}
 */
export function sparkline(values, { width = 120, height = 28, stroke = 'var(--accent)' } = {}) {
  const valid = values
    .map((v, i) => ({ v, i }))
    .filter((item) => typeof item.v === 'number' && Number.isFinite(item.v));
  if (valid.length < 2) return '<span class="muted">—</span>';

  const min = Math.min(...valid.map((p) => p.v));
  const max = Math.max(...valid.map((p) => p.v));
  const span = max - min || 1;
  const pad = 3;
  const innerW = width - pad * 2;
  const innerH = height - pad * 2;
  const maxIdx = Math.max(1, values.length - 1);

  const coords = valid.map(({ v, i }) => {
    const x = pad + (i / maxIdx) * innerW;
    const y = pad + innerH - ((v - min) / span) * innerH;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const last = coords[coords.length - 1].split(',');
  return `<svg class="spark" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="trend"><polyline fill="none" stroke="${escapeHtml(stroke)}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" points="${coords.join(' ')}"/><circle cx="${last[0]}" cy="${last[1]}" r="2.6" fill="${escapeHtml(stroke)}"/></svg>`;
}

/**
 * Renders a complete, self-contained HTML document for GitHub `embedded_html` PR artifacts.
 *
 * @param {{
 *   title: string,
 *   subtitle?: string,
 *   status: 'pass' | 'fail' | 'warn' | 'info',
 *   statusLabel: string,
 *   commitSha?: string,
 *   generatedAt?: string,
 *   cards?: Array<{ label: string, value: string, sub?: string, tone?: 'pass' | 'fail' | 'warn' | 'info' | 'neutral' }>,
 *   sections: Array<{ id: string, title: string, badge?: string, html: string }>,
 *   footerNote?: string,
 * }} opts
 * @returns {string}
 */
export function renderHtmlDocument({
  title,
  subtitle = '',
  status,
  statusLabel,
  commitSha,
  generatedAt = new Date().toISOString(),
  cards = [],
  sections = [],
  footerNote = 'Generated automatically for OpenHoop.',
}) {
  const shortSha = commitSha ? commitSha.slice(0, 7) : '';
  const cardsHtml = cards.length
    ? `<section class="kpi-grid">${cards
        .map(
          (c) =>
            `<div class="kpi-card kpi-${escapeHtml(c.tone || 'neutral')}"><div class="kpi-label">${escapeHtml(c.label)}</div><div class="kpi-value">${escapeHtml(c.value)}</div>${c.sub ? `<div class="kpi-sub">${escapeHtml(c.sub)}</div>` : ''}</div>`,
        )
        .join('')}</section>`
    : '';

  const navHtml =
    sections.length > 1
      ? `<nav class="tabs" role="tablist">${sections
          .map(
            (s, i) =>
              `<button class="tab${i === 0 ? ' active' : ''}" role="tab" aria-selected="${i === 0 ? 'true' : 'false'}" data-tab="${escapeHtml(s.id)}">${escapeHtml(s.title)}${s.badge ? `<span class="tab-badge">${escapeHtml(s.badge)}</span>` : ''}</button>`,
          )
          .join('')}</nav>`
      : '';

  const panelsHtml = sections
    .map(
      (s, i) =>
        `<section class="panel${i === 0 ? ' active' : ''}" id="panel-${escapeHtml(s.id)}" data-panel="${escapeHtml(s.id)}">${s.html}</section>`,
    )
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
:root {
  --bg: #ffffff;
  --surface: #f6f8fa;
  --surface-2: #eef2f6;
  --border: #d0d7de;
  --text: #1f2328;
  --muted: #656d76;
  --accent: #3557b7;
  --pass: #1a7f37;
  --pass-bg: rgba(26, 127, 55, 0.12);
  --fail: #cf222e;
  --fail-bg: rgba(207, 34, 46, 0.12);
  --warn: #9a6700;
  --warn-bg: rgba(154, 103, 0, 0.13);
  --info: #0969da;
  --info-bg: rgba(9, 105, 218, 0.12);
  --radius: 10px;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0d1117;
    --surface: #161b22;
    --surface-2: #1f2630;
    --border: #30363d;
    --text: #e6edf3;
    --muted: #8b949e;
    --accent: #6c8ef2;
    --pass: #3fb950;
    --pass-bg: rgba(63, 185, 80, 0.16);
    --fail: #f85149;
    --fail-bg: rgba(248, 81, 73, 0.16);
    --warn: #d29922;
    --warn-bg: rgba(210, 153, 34, 0.18);
    --info: #58a6ff;
    --info-bg: rgba(88, 166, 255, 0.16);
  }
}
* { box-sizing: border-box; }
body {
  margin: 0;
  padding: 20px;
  font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  background: var(--bg);
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
.wrap { max-width: 1120px; margin: 0 auto; }
header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--border);
}
h1 { margin: 0; font-size: 20px; letter-spacing: -0.01em; }
h2 { margin: 20px 0 10px; font-size: 15px; }
h3 { margin: 16px 0 8px; font-size: 13px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
.subtitle { margin: 4px 0 0; color: var(--muted); font-size: 13px; }
.meta { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
.muted { color: var(--muted); }
.pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}
.pill-pass { background: var(--pass-bg); color: var(--pass); }
.pill-fail { background: var(--fail-bg); color: var(--fail); }
.pill-warn { background: var(--warn-bg); color: var(--warn); }
.pill-info { background: var(--info-bg); color: var(--info); }
.pill-neutral { background: var(--surface-2); color: var(--muted); }
.kpi-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
  gap: 12px;
  margin: 16px 0;
}
.kpi-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 12px 14px;
}
.kpi-pass { border-left: 3px solid var(--pass); }
.kpi-fail { border-left: 3px solid var(--fail); }
.kpi-warn { border-left: 3px solid var(--warn); }
.kpi-info { border-left: 3px solid var(--info); }
.kpi-label { font-size: 12px; color: var(--muted); }
.kpi-value { font-size: 22px; font-weight: 700; margin-top: 2px; line-height: 1.2; }
.kpi-sub { font-size: 12px; color: var(--muted); margin-top: 4px; }
.tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 18px 0 14px;
  border-bottom: 1px solid var(--border);
  padding-bottom: 10px;
}
.tab {
  appearance: none;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text);
  padding: 6px 12px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.tab.active { background: var(--accent); border-color: var(--accent); color: #fff; }
.tab-badge {
  background: rgba(127,127,127,0.2);
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 11px;
}
.tab.active .tab-badge { background: rgba(255,255,255,0.25); }
.panel { display: none; }
.panel.active { display: block; }
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 14px;
  margin-bottom: 14px;
}
.toolbar { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; align-items: center; }
.search {
  flex: 1;
  min-width: 200px;
  padding: 6px 10px;
  border-radius: 7px;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text);
  font-size: 13px;
}
table { width: 100%; border-collapse: collapse; font-size: 13px; }
th, td {
  text-align: left;
  padding: 8px 10px;
  border-bottom: 1px solid var(--border);
  vertical-align: middle;
}
th { font-size: 12px; color: var(--muted); font-weight: 600; background: var(--surface); position: sticky; top: 0; }
.num { text-align: right; white-space: nowrap; }
.table-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: var(--radius); background: var(--bg); }
.bar-track { width: 100%; min-width: 80px; height: 8px; background: var(--surface-2); border-radius: 999px; overflow: hidden; }
.bar-fill { height: 100%; border-radius: 999px; }
.bar-accent { background: var(--accent); }
.bar-pass { background: var(--pass); }
.bar-warn { background: var(--warn); }
.bar-fail { background: var(--fail); }
.delta-pos { color: var(--pass); font-weight: 600; }
.delta-neg { color: var(--fail); font-weight: 600; }
.delta-chg { color: var(--warn); font-weight: 600; }
.delta-zero { color: var(--muted); }
details {
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 8px 12px;
  margin-bottom: 8px;
  background: var(--bg);
}
summary { cursor: pointer; font-weight: 600; }
pre {
  margin: 8px 0 0;
  padding: 10px;
  border-radius: 6px;
  background: var(--surface);
  overflow-x: auto;
  font: 12px/1.45 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  white-space: pre-wrap;
  word-break: break-word;
}
.callout {
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--surface);
  margin-bottom: 12px;
  font-size: 13px;
}
.callout-warn { border-color: var(--warn); background: var(--warn-bg); }
.callout-fail { border-color: var(--fail); background: var(--fail-bg); }
.callout-pass { border-color: var(--pass); background: var(--pass-bg); }
footer {
  margin-top: 20px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
  color: var(--muted);
  font-size: 12px;
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <h1>${escapeHtml(title)}</h1>
      ${subtitle ? `<p class="subtitle">${escapeHtml(subtitle)}</p>` : ''}
    </div>
    <div class="meta">
      ${pill(status, statusLabel)}
      ${shortSha ? `<span class="pill pill-neutral mono">@${escapeHtml(shortSha)}</span>` : ''}
    </div>
  </header>
  ${cardsHtml}
  ${navHtml}
  <main>
    ${panelsHtml}
  </main>
  <footer>
    <span>${escapeHtml(footerNote)}</span>
    <span class="mono">${escapeHtml(generatedAt)}</span>
  </footer>
</div>
<script>
(function() {
  var tabs = document.querySelectorAll('.tab');
  var panels = document.querySelectorAll('.panel');
  tabs.forEach(function(tab) {
    tab.addEventListener('click', function() {
      var target = tab.getAttribute('data-tab');
      tabs.forEach(function(t) {
        var active = t === tab;
        t.classList.toggle('active', active);
        t.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      panels.forEach(function(p) {
        p.classList.toggle('active', p.getAttribute('data-panel') === target);
      });
    });
  });
  document.querySelectorAll('[data-filter-target]').forEach(function(input) {
    var tableId = input.getAttribute('data-filter-target');
    var rows = document.querySelectorAll('#' + tableId + ' tbody tr');
    input.addEventListener('input', function() {
      var q = input.value.trim().toLowerCase();
      rows.forEach(function(row) {
        var text = (row.textContent || '').toLowerCase();
        row.style.display = !q || text.indexOf(q) !== -1 ? '' : 'none';
      });
    });
  });
})();
</script>
</body>
</html>`;
}
