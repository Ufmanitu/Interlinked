// render-upgrades.js (S087) – a Sorskő fejlesztés-panelje: játékosonként egy panel (P1 bal, P2 jobb felül), 4 sor (sáv, szint, hatás, költség).
// Importja: i18n (t), game-upgrades (upgradeUiView). Nincs measureText/gradiens: a szélesség becsült (monospace, 10 px ≈ 6 px/kar.).
import { t as defaultT } from './i18n.js';
import { upgradeUiView } from './game-upgrades.js';

export const UPGRADE_STYLE = Object.freeze({
  w: 400, margin: 16, y: 44, pad: 8, titleH: 22, rowH: 52, hintH: 20, flashH: 16, charW: 6,
  colors: ['#4a8fe8', '#e85a5a'], back: 'rgba(8,12,20,0.94)', text: '#dfe8f5', dim: '#7f93b0', ok: '#6fdc8c', bad: '#ff7a7a', warn: '#ffb45a',
});

/** A játékos panelének téglalapja ({x,y,w,h}); rows = a sorok száma. */
export function upgradePanelRect(i, vw, rows = 4, st = UPGRADE_STYLE) {
  const h = st.titleH + rows * st.rowH + st.flashH + st.hintH + st.pad;
  return { x: i === 0 ? st.margin : vw - st.margin - st.w, y: st.y, w: st.w, h };
}

function drawRow(ctx, row, rx, ry, st, tr, color, selected) {
  if (selected) { ctx.globalAlpha = 0.22; ctx.fillStyle = color; ctx.fillRect(rx, ry, st.w - 2 * st.pad, st.rowH - 2); ctx.globalAlpha = 1; ctx.strokeStyle = color; ctx.strokeRect(rx + 0.5, ry + 0.5, st.w - 2 * st.pad - 1, st.rowH - 3); }
  const left = rx + 6, right = rx + st.w - 2 * st.pad - 6;
  ctx.textBaseline = 'top'; ctx.textAlign = 'left'; ctx.font = '12px monospace';
  ctx.fillStyle = row.maxed ? st.dim : row.ready ? st.ok : st.text;
  ctx.fillText(tr(row.nameKey), left, ry + 4);
  ctx.textAlign = 'right'; ctx.fillStyle = st.dim; ctx.fillText(tr('upg.lvl', { n: row.level, max: row.max }), right, ry + 4);
  ctx.textAlign = 'left'; ctx.font = '10px monospace';
  ctx.fillStyle = st.dim; ctx.fillText(row.nowText, left, ry + 19);
  if (row.maxed) { ctx.fillStyle = st.warn; ctx.fillText(tr('upg.max'), left, ry + 32); return; }
  ctx.fillStyle = st.text; ctx.fillText('→ ' + row.nextText, left, ry + 31);
  let x = left;
  for (const p of row.parts) {
    const w = (p.text.length + 3) * st.charW;
    if (x + w - 3 * st.charW > right) break; // nem fér: a többi kimarad
    ctx.fillStyle = p.ok ? st.ok : st.bad; ctx.fillText(p.text, x, ry + 41);
    x += w;
  }
}

/** A nyitott panelek rajza (a fő vászonra, a HUD fölé). uctx = a fizetés-ctx (count, coins). -> a kirajzolt panelek száma */
export function drawUpgradePanels(ctx, uu, u, uctx, vw, vh, tr = defaultT, st = UPGRADE_STYLE) {
  let n = 0;
  for (let i = 0; i < 2; i++) {
    if (!uu || !uu.players[i] || !uu.players[i].open) continue;
    const v = upgradeUiView(uu, u, uctx, i, tr);
    if (!v.open || !v.rows.length) continue;
    const R = upgradePanelRect(i, vw, v.rows.length, st), color = st.colors[i];
    ctx.save();
    ctx.fillStyle = st.back; ctx.fillRect(R.x, R.y, R.w, R.h);
    ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.strokeRect(R.x + 0.5, R.y + 0.5, R.w - 1, R.h - 1);
    ctx.textBaseline = 'top'; ctx.textAlign = 'left'; ctx.font = '12px monospace'; ctx.fillStyle = color;
    ctx.fillText(tr('upg.title'), R.x + st.pad, R.y + 6);
    v.rows.forEach((row, k) => drawRow(ctx, row, R.x + st.pad, R.y + st.titleH + k * st.rowH, st, tr, color, k === v.cursor));
    const fy = R.y + st.titleH + v.rows.length * st.rowH;
    ctx.font = '10px monospace';
    if (v.flash) { ctx.fillStyle = v.flash.ok ? st.ok : st.bad; ctx.fillText(tr(v.flash.key), R.x + st.pad, fy + 2); }
    ctx.fillStyle = st.dim; ctx.fillText(tr('upg.hint'), R.x + st.pad, fy + st.flashH + 2);
    ctx.restore();
    n++;
  }
  return n;
}
