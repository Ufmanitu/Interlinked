// render-weather.js (S089) – az időjárás rajza nézetenként (ox,oy = a nézet bal-felső sarka világ-px-ben), kódból, asset nélkül.
// Eső/vihar: ferde csíkok, hó: lassan sodródó pelyhek, köd: világhoz horgonyzott foltok + fátyol, vihar: villám-villanás. A részecskék helye a
// VILÁG-koordinátához kötött (index-hash + idő), így az osztott képernyő két nézete varratmentes, és nincs kockánkénti foglalás.
// Sorrend a main.js-ben: a drawDayNight UTÁN (a színezés nem nyeli el), a veszély-sávok és promptok ELŐTT. Importja: game-weather (WEATHER_KINDS).
import { WEATHER_KINDS } from './game-weather.js';

export const WEATHER_STYLE = Object.freeze({
  cell: 256,                               // a részecske-rács cellája (világ-px); cellánként determinisztikus részecskék
  rainPerCell: 60, rainLen: 10, rainSpeed: 520, rainColor: 'rgba(168,190,232,0.55)', rainWidth: 1,
  snowPerCell: 40, snowSpeed: 34, snowSize: 2, snowColor: 'rgba(240,246,255,0.85)', snowSway: 14,
  fogColor: '200,206,214', fogVeil: 0.28, fogBlobs: 3, fogBlobR: 120, fogBlobAlpha: 0.10, fogDrift: 9,
  dimColor: '18,24,38', dimAlpha: 0.45,
  flashPeriod: 5, flashChance: 0.35, flashTime: 0.35, flashAlpha: 0.55, flashColor: '235,240,255',
  labelColor: '#bcd2ee', labelShadow: 'rgba(8,12,20,0.75)', labelFont: '12px monospace', labelY: 22,
  maxParticles: 1200,
});

const fin = v => typeof v === 'number' && Number.isFinite(v);
const mod = (a, n) => ((a % n) + n) % n;
// u32 hash -> [0,1)
function h01(a, b, c) {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Villám-villanás erőssége (0..1) az időben (mp): flashPeriod-onként flashChance eséllyel, flashTime alatt lecseng. Determinisztikus.
export function lightningFlash(time, strength, st = WEATHER_STYLE) {
  if (!fin(time) || !fin(strength) || strength <= 0) return 0;
  const k = Math.floor(time / st.flashPeriod), ph = time - k * st.flashPeriod;
  if (ph > st.flashTime || h01(k, 89, 7) >= st.flashChance * Math.min(1, strength)) return 0;
  return (1 - ph / st.flashTime) * Math.min(1, strength);
}

// A nézetben látható részecskék (eső vagy hó) bejárása: fn(sx, sy, i) képernyő-koordinátával. -> a darabszám
export function forEachParticle(kind, amount, ox, oy, vw, vh, time, fn, st = WEATHER_STYLE) {
  if (!(amount > 0) || ![ox, oy, vw, vh, time].every(fin)) return 0;
  const snow = kind === 'snow', C = st.cell, per = Math.round((snow ? st.snowPerCell : st.rainPerCell) * Math.min(1, amount));
  if (per <= 0) return 0;
  const speed = snow ? st.snowSpeed : st.rainSpeed;
  const cx0 = Math.floor(ox / C) - 1, cy0 = Math.floor(oy / C) - 1, cx1 = Math.floor((ox + vw) / C) + 1, cy1 = Math.floor((oy + vh) / C) + 1;
  let n = 0;
  for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) for (let i = 0; i < per; i++) {
    if (n >= st.maxParticles) return n;
    const u = h01(cx, cy, i * 2 + 1), w = h01(cx, cy, i * 2 + 2), ph = h01(cy, cx, i + 977);
    // a részecske a cellán belül esik (függőleges hurok), így a világhoz horgonyzott és ismétlődik
    const fall = mod(w * C + time * speed * (0.8 + 0.4 * ph), C);
    let x = cx * C + u * C, y = cy * C + fall;
    if (snow) x += Math.sin(time * 1.3 + ph * 6.283) * st.snowSway;
    const sx = x - ox, sy = y - oy;
    if (sx < -16 || sy < -16 || sx > vw + 16 || sy > vh + 16) continue;
    fn(sx, sy, i); n++;
  }
  return n;
}

// A teljes időjárás-réteg egy nézetre. view: weatherView (game-weather). time: valós mp (game.time). -> {particles, flash}
export function drawWeather(ctx, view, ox, oy, vw, vh, time, st = WEATHER_STYLE) {
  const res = { particles: 0, flash: 0 };
  if (!ctx || !view || view.indoor || !view.fx || ![ox, oy, vw, vh].every(fin)) return res;
  const fx = view.fx, tm = fin(time) ? time : 0;
  ctx.save();
  if (fx.dim > 0.001) { ctx.fillStyle = `rgba(${st.dimColor},${(st.dimAlpha * Math.min(1, fx.dim)).toFixed(3)})`; ctx.fillRect(0, 0, vw, vh); }
  if (fx.fog > 0.001) {
    ctx.fillStyle = `rgba(${st.fogColor},${(st.fogVeil * Math.min(1, fx.fog)).toFixed(3)})`; ctx.fillRect(0, 0, vw, vh);
    if (typeof ctx.arc === 'function' && typeof ctx.beginPath === 'function') {
      const C = st.cell * 2, drift = tm * st.fogDrift;
      ctx.fillStyle = `rgba(${st.fogColor},${(st.fogBlobAlpha * Math.min(1, fx.fog)).toFixed(3)})`;
      for (let cy = Math.floor(oy / C) - 1; cy <= Math.floor((oy + vh) / C) + 1; cy++) for (let cx = Math.floor((ox - drift) / C) - 1; cx <= Math.floor((ox + vw - drift) / C) + 1; cx++) {
        for (let i = 0; i < st.fogBlobs; i++) {
          const x = cx * C + h01(cx, cy, 300 + i) * C + drift - ox, y = cy * C + h01(cy, cx, 400 + i) * C - oy, r = st.fogBlobR * (0.6 + 0.8 * h01(cx, cy, 500 + i));
          if (x + r < 0 || y + r < 0 || x - r > vw || y - r > vh) continue;
          ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
        }
      }
    }
  }
  if (fx.rain > 0.001) {
    const len = st.rainLen, slant = len * (0.15 + 0.6 * Math.min(1, fx.wind));
    ctx.fillStyle = st.rainColor; ctx.strokeStyle = st.rainColor; ctx.lineWidth = st.rainWidth;
    const path = typeof ctx.beginPath === 'function' && typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function' && typeof ctx.stroke === 'function';
    if (path) ctx.beginPath();
    res.particles += forEachParticle('rain', fx.rain, ox, oy, vw, vh, tm, (sx, sy) => {
      if (path) { ctx.moveTo(Math.round(sx), Math.round(sy)); ctx.lineTo(Math.round(sx - slant), Math.round(sy + len)); } else ctx.fillRect(Math.round(sx), Math.round(sy), 1, len);
    }, st);
    if (path) ctx.stroke();
  }
  if (fx.snow > 0.001) {
    ctx.fillStyle = st.snowColor;
    res.particles += forEachParticle('snow', fx.snow, ox, oy, vw, vh, tm, (sx, sy, i) => { const s = i % 3 === 0 ? st.snowSize + 1 : st.snowSize; ctx.fillRect(Math.round(sx), Math.round(sy), s, s); }, st);
  }
  const fl = lightningFlash(tm, fx.lightning, st);
  if (fl > 0) { ctx.fillStyle = `rgba(${st.flashColor},${(st.flashAlpha * fl).toFixed(3)})`; ctx.fillRect(0, 0, vw, vh); res.flash = fl; }
  ctx.restore();
  return res;
}

// Az időjárás-felirat szövegkulcsa a két játékos nézetéből: azonos -> 'weather.<fajta>'; eltérő -> két kulcs (P1 / P2). -> [kulcs] (1 vagy 2)
export function weatherLabelKeys(views) {
  const k = v => (!v ? null : v.indoor ? 'weather.indoor' : WEATHER_KINDS.includes(v.kind) ? 'weather.' + v.kind : null);
  const a = k(views && views[0]), b = k(views && views[1]);
  if (!a && !b) return [];
  if (!a || !b || a === b) return [a || b];
  return [a, b];
}

// A felirat a jobb felső sarokban, az óra alatt (a drawClockLabel stílusában)
export function drawWeatherLabel(ctx, text, vw, st = WEATHER_STYLE) {
  if (!ctx || !text || !fin(vw)) return false;
  ctx.save();
  ctx.font = st.labelFont; ctx.textBaseline = 'top'; ctx.textAlign = 'right';
  ctx.fillStyle = st.labelShadow; ctx.fillText(text, vw - 7, st.labelY + 1);
  ctx.fillStyle = st.labelColor; ctx.fillText(text, vw - 8, st.labelY);
  ctx.restore();
  return true;
}
