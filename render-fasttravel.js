// render-fasttravel.js (S085, S086) – a Sorsugrás cél-választója (a menü TÉRKÉP fülén, a térkép-adatok alatt), a kérés/üzenet sáv (felül, középen),
// S086: költség/hűtés sor a választóban, az átmenet elsötétítése (drawLeapFade) és a Sorsugrás-üzenet (drawLeapToast; a nézet-modell: game-leap leapView).
// Importja: i18n (t), render-menu (menuPanelLayout, MENU_STYLE), game-fasttravel (fastTravelView). Nincs measureText: a szélesség becsült (monospace).
import { t as defaultT } from './i18n.js';
import { menuPanelLayout, MENU_STYLE } from './render-menu.js';
import { fastTravelView } from './game-fasttravel.js';

export const FT_STYLE = Object.freeze({
  top: 96,       // a panelen belül: a választó teteje (a térkép 3 adat-sora fölötte marad)
  titleDy: 4, rowsDy: 18, rowH: 16, hintDy: 86, charW: 6, // 10 px-es monospace ≈ 6 px/kar.
  bannerY: 88, bannerH: 40, toastH: 26, bannerPad: 14, costDy: 98, // S086: a költség-sor a súgó alatt
  fade: '#05060c', ring: '#7fd8ff', ringMax: 0.45, nameY: 0.5,
  ok: '#6fdc8c', bad: '#ff7a7a', warn: '#ffb45a', text: '#dfe8f5', dim: '#7f93b0', back: 'rgba(8,12,20,0.9)',
});

/** Szóhatáros tördelés (a túl hosszú szó darabolva, a levágott vég '…'). */
export function wrapLines(text, maxChars, maxLines = 2) {
  const words = String(text == null ? '' : text).split(/\s+/).filter(Boolean), lines = [];
  let cur = '';
  for (let w of words) {
    while (w.length > maxChars) { if (cur) { lines.push(cur); cur = ''; } lines.push(w.slice(0, maxChars)); w = w.slice(maxChars); }
    if (!cur) cur = w; else if ((cur + ' ' + w).length <= maxChars) cur += ' ' + w; else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = lines[maxLines - 1].slice(0, Math.max(0, maxChars - 1)) + '…'; }
  return lines;
}

const destName = (tr, x) => tr(x.nameKey, x.params);

// S086: a költség/hűtés sor szövege és színe (lv = leapView) -> {text, ok}|null
export function leapCostLine(lv, tr = defaultT) {
  if (!lv || typeof lv !== 'object') return null;
  const items = Array.isArray(lv.items) ? lv.items : [];
  const cost = items.length ? tr('leap.cost', { items: items.map(x => tr('leap.item', { n: x.n, name: tr('item.' + x.item) })).join(', ') }) : tr('leap.cost.none');
  const cd = lv.useCd ? (lv.cdLeft > 0 ? tr('leap.cd', { s: Math.ceil(lv.cdLeft) }) : tr('leap.ready')) : '';
  return { text: cd ? cost + ' · ' + cd : cost, ok: lv.ready !== false };
}

function drawChooser(ctx, L, view, color, tr, st, ms, lv) {
  const x = L.x + ms.pad, w = L.w - 2 * ms.pad, y0 = L.y + st.top, chars = Math.floor(w / st.charW);
  ctx.fillStyle = ms.back; ctx.fillRect(L.x + 2, y0 - 2, L.w - 4, st.hintDy + 38);
  ctx.fillStyle = ms.edge; ctx.fillRect(x, y0, w, 1);
  ctx.font = '10px monospace'; ctx.textBaseline = 'top'; ctx.textAlign = 'left';
  ctx.fillStyle = color; ctx.fillText(tr('ft.title'), x, y0 + st.titleDy);
  const ry = y0 + st.rowsDy;
  let hint = tr('ft.hint1'), hintColor = ms.dim;
  const req = view.request;
  if (req) {
    const s = Math.ceil(req.secs);
    const msg = req.mine ? tr('ft.wait', { s }) : tr('ft.ask', { n: req.from + 1, dest: destName(tr, req.target) });
    ctx.fillStyle = ms.text;
    wrapLines(msg, chars, 3).forEach((l, k) => ctx.fillText(l, x, ry + k * 13));
    hint = req.mine ? tr('ft.wait.hint') : tr('ft.ask.hint', { s });
  } else if (!view.ok) {
    ctx.fillStyle = ms.warn;
    wrapLines(tr(view.reasonKey), chars, 3).forEach((l, k) => ctx.fillText(l, x, ry + k * 13));
    hint = '';
  } else {
    for (let k = 0; k < view.visible && view.first + k < view.total; k++) {
      const row = view.rows[view.first + k], y = ry + k * st.rowH, sel = view.first + k === view.cursor;
      if (sel) { ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.strokeRect(x, y, w, st.rowH - 2); }
      ctx.fillStyle = ms.text; ctx.textAlign = 'left'; ctx.fillText(destName(tr, row), x + 4, y + 2);
      ctx.fillStyle = ms.dim; ctx.textAlign = 'right'; ctx.fillText(tr('ft.dist', { d: row.dist == null ? '?' : row.dist }), x + w - 4, y + 2);
      ctx.textAlign = 'left';
    }
  }
  if (view.flash) { hint = tr(view.flash.key); hintColor = ms.bad; }
  if (hint) { ctx.fillStyle = hintColor; ctx.fillText(wrapLines(hint, chars, 1)[0], x, y0 + st.hintDy); }
  const cl = view.ok || view.request ? leapCostLine(lv, tr) : null; // S086
  if (cl) { ctx.fillStyle = cl.ok ? ms.dim : ms.bad; wrapLines(cl.text, chars, 2).forEach((l, k) => ctx.fillText(l, x, y0 + st.costDy + k * 11)); }
}

/** A térkép fülön lévő játékosok választója (a drawMenuPanels UTÁN) -> rajzolt panelek száma. fctx = {sf, players, inInstance, busy}; tabOf(i) -> térkép fül aktív; lv = leapView (költség/hűtés sor; nélküle nincs sor). */
export function drawFastTravelPanels(ctx, ft, fctx, tabOf, vw, vh, tr = defaultT, st = FT_STYLE, ms = MENU_STYLE, lv = null) {
  let n = 0;
  for (let i = 0; i < 2; i++) {
    if (typeof tabOf !== 'function' || !tabOf(i)) continue;
    const L = menuPanelLayout(i, vw, vh, ms), view = fastTravelView(ft, fctx, i);
    ctx.save();
    drawChooser(ctx, L, view, ms.colors[i], tr, st, ms, lv);
    ctx.restore();
    n++;
  }
  return n;
}

function banner(ctx, lines, h, color, vw, st) {
  const need = Math.max(...lines.map(l => l.text.length * (l.size === 10 ? 6.1 : 7.3)));
  const w = Math.min(vw - 24, Math.ceil(need) + 2 * st.bannerPad), x = Math.round(vw / 2 - w / 2);
  ctx.fillStyle = st.back; ctx.fillRect(x, st.bannerY, w, h);
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.strokeRect(x + 1, st.bannerY + 1, w - 2, h - 2);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const l of lines) { ctx.font = l.size + 'px monospace'; ctx.fillStyle = l.color; ctx.fillText(l.text, vw / 2, st.bannerY + l.y); }
  ctx.textAlign = 'left';
}

/** Kérés-sáv (a társnak: elfogad/elutasít) vagy üzenet (megerősítve/elutasítva/lejárt) felül középen -> 1 vagy 0. */
export function drawFastTravelBanner(ctx, ft, vw, vh, tr = defaultT, st = FT_STYLE, ms = MENU_STYLE) {
  ctx.save();
  let n = 0;
  if (ft.phase === 'request' && ft.target) {
    const s = Math.ceil(Math.max(0, ft.timer));
    banner(ctx, [
      { text: tr('ft.ask', { n: ft.from + 1, dest: destName(tr, ft.target) }), size: 12, y: 13, color: st.text },
      { text: tr('ft.ask.hint', { s }), size: 10, y: 29, color: st.dim },
    ], st.bannerH, ms.colors[ft.from] || ms.colors[0], vw, st);
    n = 1;
  } else if (ft.toast) {
    const k = ft.toast, params = k.dest ? { dest: destName(tr, k.dest) } : undefined;
    banner(ctx, [{ text: tr(k.key, params), size: 12, y: st.toastH / 2, color: '#ffffff' }], st.toastH, k.ok ? st.ok : st.bad, vw, st);
    n = 1;
  }
  ctx.restore();
  return n;
}

/** Az átmenet elsötétítése a teljes képen (a nézetek kompozíciója UTÁN, a HUD ELŐTT): fedés + kitáguló fonal-gyűrűk + a cél neve -> 1 vagy 0. */
export function drawLeapFade(ctx, lv, vw, vh, tr = defaultT, st = FT_STYLE) {
  if (!lv || !(lv.alpha > 0)) return 0;
  const a = Math.min(lv.alpha, 1);
  ctx.save();
  ctx.globalAlpha = a; ctx.fillStyle = st.fade; ctx.fillRect(0, 0, vw, vh);
  ctx.strokeStyle = st.ring; ctx.lineWidth = 2;
  for (let k = 0; k < 3; k++) {
    const q = ((lv.pulse || 0) + k / 3) % 1;
    ctx.globalAlpha = a * (1 - q) * 0.6;
    ctx.beginPath(); ctx.arc(vw / 2, vh / 2, 8 + q * Math.min(vw, vh) * st.ringMax, 0, Math.PI * 2); ctx.stroke();
  }
  if (lv.dest && a > 0.3) {
    ctx.globalAlpha = a; ctx.font = '14px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#ffffff';
    ctx.fillText(tr(lv.dest.nameKey, lv.dest.params), vw / 2, vh * st.nameY);
  }
  ctx.restore();
  return 1;
}

/** A Sorsugrás üzenete (megérkezés / elutasítás oka) felül középen -> 1 vagy 0. */
export function drawLeapToast(ctx, lv, vw, vh, tr = defaultT, st = FT_STYLE) {
  const k = lv && lv.toast;
  if (!k || !k.key) return 0;
  ctx.save();
  banner(ctx, [{ text: tr(k.key, k.dest ? { dest: destName(tr, k.dest) } : undefined), size: 12, y: st.toastH / 2, color: '#ffffff' }], st.toastH, k.ok ? st.ok : st.bad, vw, st);
  ctx.restore();
  return 1;
}
