import { ft, esc } from './format.js';

// Kördiagram típusonkénti megoszláshoz (a Főoldal „Kiadások eloszlása” része).

const COLORS = ['#0f766e', '#d97706', '#4f46e5', '#be185d', '#65a30d', '#0891b2', '#7c3aed', '#78716c'];

export function donut(txs, cmap, emptyText, label) {
  const map = new Map();
  for (const t of txs) map.set(t.categoryId, (map.get(t.categoryId) ?? 0) + t.amount);
  let items = [...map].map(([id, amount]) => ({ name: cmap.get(id)?.name ?? 'Törölt típus', amount }))
    .sort((a, b) => b.amount - a.amount);
  if (!items.length) return `<p class="chart-empty">${emptyText}</p>`;
  if (items.length > COLORS.length) {
    const rest = items.slice(COLORS.length - 1);
    items = [...items.slice(0, COLORS.length - 1), { name: 'Többi együtt', amount: rest.reduce((s, i) => s + i.amount, 0) }];
  }
  const total = items.reduce((s, i) => s + i.amount, 0);

  const R = 42, C = 2 * Math.PI * R;
  let offset = 0;
  const segs = items.map((it, i) => {
    const len = (it.amount / total) * C;
    const gap = items.length > 1 ? 1.5 : 0;
    const seg = `<circle cx="60" cy="60" r="${R}" fill="none" stroke="${COLORS[i]}" stroke-width="18"
      stroke-dasharray="${Math.max(0.5, len - gap).toFixed(2)} ${(C - Math.max(0.5, len - gap)).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}"/>`;
    offset += len;
    return seg;
  }).join('');

  return `
    <div class="donut">
      <svg viewBox="0 0 120 120" role="img" aria-label="${esc(label)}">
        <g transform="rotate(-90 60 60)">${segs}</g>
        <text class="center" x="60" y="63.5" text-anchor="middle">${ft(total)}</text>
      </svg>
      <ul class="legend">${items.map((it, i) => `
        <li><i style="background:${COLORS[i]}"></i><span>${esc(it.name)}</span>
        <b>${Math.round((it.amount / total) * 100)}% · ${ft(it.amount)}</b></li>`).join('')}</ul>
    </div>`;
}
