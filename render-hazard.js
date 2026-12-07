// render-hazard.js (S088) – a veszély-zónák halvány színezése a talajon + a kitettség-sávok a játékos lába alatt. Kódból rajzolt, nézetenként (ox,oy = a nézet bal-felső sarka).
// Importja: i18n (t), game-hazard (HAZARD_DEFS, hazardView). A zóna-színezés a drawDayNight ELŐTT, a sávok UTÁNA kerülnek (nincs színezve).
import { t } from './i18n.js';
import { HAZARD_DEFS, hazardView } from './game-hazard.js';

export const HAZARD_STYLE = Object.freeze({
  zoneAlpha: 0.18, edgeAlpha: 0.35,       // a zóna kitöltése (az intenzitással szorozva) és a határ-vonal
  barW: 26, barH: 3, gap: 2, dy: 6,       // kitettség-sáv: szélesség, magasság, köz, a lábtól lefelé
  back: 'rgba(8,12,20,0.7)', font: '9px monospace', text: '#ffffff', textDy: 14, // a figyelmeztető felirat a fej fölött
  margin: 8,
});

const fin = v => typeof v === 'number' && Number.isFinite(v);

// A látható zónák: kör (kitöltés + határ) vagy téglalap, az intenzitás szerinti alfával. -> a kirajzolt zónák száma
export function drawHazardZones(ctx, hz, ox, oy, vw, vh, st = HAZARD_STYLE) {
  if (!ctx || !hz || !Array.isArray(hz.zones) || ![ox, oy, vw, vh].every(fin)) return 0;
  let n = 0;
  ctx.save();
  for (const z of hz.zones) {
    const r = z.shape === 'rect' ? { x0: z.x, y0: z.y, x1: z.x + z.w, y1: z.y + z.h } : { x0: z.x - z.r, y0: z.y - z.r, x1: z.x + z.r, y1: z.y + z.r };
    if (r.x1 < ox || r.x0 > ox + vw || r.y1 < oy || r.y0 > oy + vh) continue;
    const col = HAZARD_DEFS[z.kind].color;
    ctx.fillStyle = col; ctx.strokeStyle = col; ctx.globalAlpha = st.zoneAlpha * z.intensity;
    if (z.shape === 'rect') ctx.fillRect(Math.round(z.x - ox), Math.round(z.y - oy), z.w, z.h);
    else if (typeof ctx.arc === 'function') { ctx.beginPath(); ctx.arc(z.x - ox, z.y - oy, z.r, 0, Math.PI * 2); ctx.fill(); }
    n++;
  }
  ctx.restore();
  return n;
}

// Az i. játékos sávjai: [{x,y,w,h,ratio,kind,color,stage}] a láb alatt (játékos-középpont + h/2), fajtánként egy sor
export function hazardBarRects(hz, p, i, ox, oy, st = HAZARD_STYLE) {
  const out = [];
  if (!p || ![p.x, p.y, ox, oy].every(fin)) return out;
  const x = Math.round(p.x - ox - st.barW / 2), y0 = Math.round(p.y + (fin(p.h) ? p.h : 24) / 2 - oy + st.dy);
  hazardView(hz, i).forEach((v, k) => out.push({ x, y: y0 + k * (st.barH + st.gap), w: st.barW, h: st.barH, ratio: Math.min(1, v.exposure), kind: v.kind, color: v.color, stage: v.stage, warnKey: v.warnKey }));
  return out;
}

// Sávok + a legsúlyosabb szint figyelmeztető felirata a játékos fölött. -> a kirajzolt sávok száma; tr = fordító (alap: t)
export function drawHazardMeters(ctx, hz, players, ox, oy, vw, vh, tr = t, st = HAZARD_STYLE) {
  if (!ctx || !hz || !Array.isArray(players) || ![ox, oy, vw, vh].every(fin)) return 0;
  let n = 0;
  ctx.save();
  ctx.font = st.font; ctx.textBaseline = 'top';
  for (let i = 0; i < 2; i++) {
    const p = players[i];
    if (!p || !fin(p.x) || !fin(p.y) || p.x < ox - 64 || p.x > ox + vw + 64 || p.y < oy - 64 || p.y > oy + vh + 64) continue;
    const bars = hazardBarRects(hz, p, i, ox, oy, st);
    let worst = null;
    for (const b of bars) {
      ctx.globalAlpha = 1; ctx.fillStyle = st.back; ctx.fillRect(b.x - 1, b.y - 1, b.w + 2, b.h + 2);
      ctx.fillStyle = b.color; ctx.fillRect(b.x, b.y, Math.round(b.w * b.ratio), b.h);
      n++;
      if (b.stage >= 1 && (!worst || b.stage > worst.stage)) worst = b;
    }
    if (worst && typeof ctx.fillText === 'function') {
      const s = String(tr(worst.warnKey)), x = Math.round(p.x - ox - s.length * 2.7), y = Math.round(p.y - oy - (fin(p.h) ? p.h : 24) / 2 - st.textDy);
      ctx.fillStyle = '#000'; ctx.fillText(s, x + 1, y + 1);
      ctx.fillStyle = worst.stage >= 2 ? '#ff6b6b' : worst.color; ctx.fillText(s, x, y);
    }
  }
  ctx.restore();
  return n;
}
