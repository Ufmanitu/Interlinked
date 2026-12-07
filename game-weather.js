// Időjárás (S089): tiszta, eső, vihar, köd, hóesés. Tiszta logika, DOM és canvas nélkül, import nélkül.
// Régiónként külön állapot (a makró-régió id-je, régión kívül 'wild'): {cur, prev, since, next} játékpercben (a GameClock t-je).
// Az idő a next-nél lejár -> új időjárás a régió valószínűség-táblájából (saját, mentett PRNG), az átmenet trans játékperc alatt keveredik.
// Hatás: mozgás (p.speedMul szorzó), veszély (ctx.ambient: hideg/sötét a game-hazard-nak; ctx.shelter: az eső/hó a hőséget enyhíti), rajz (render-weather.js).
// Beltér (warp-zseb, instance): nincs időjárás (regionId = null). Mentés: a 'wx' szekció (registerWeatherSave). A régi mentés 'wx' nélkül: a munkamenet időjárása marad, a stepWeather a betöltött órához szinkronizálja.

export const WEATHER_KINDS = Object.freeze(['clear', 'rain', 'storm', 'fog', 'snow']);

const fz = Object.freeze;
const FX0 = { speedMul: 1, rain: 0, snow: 0, fog: 0, dim: 0, wind: 0, lightning: 0, cold: 0, dark: 0, heatRelief: 0 };
const wdef = o => fz({ ...FX0, ...o });

// speedMul: a játékos saját sebességének szorzója; rain/snow/fog/dim/wind/lightning: rajz-erősség 0..1;
// cold/dark: környezeti veszély-intenzitás (game-hazard ambient); heatRelief: védelem a hőség ellen (game-hazard shelter)
export const WEATHER_DEFS = fz({
  clear: wdef({ order: 0 }),
  rain: wdef({ order: 1, speedMul: 0.95, rain: 0.6, dim: 0.15, wind: 0.2, cold: 0.15, heatRelief: 0.4 }),
  storm: wdef({ order: 2, speedMul: 0.85, rain: 1, dim: 0.35, wind: 0.8, lightning: 1, cold: 0.35, dark: 0.2, heatRelief: 0.6 }),
  fog: wdef({ order: 3, speedMul: 0.97, fog: 1, dim: 0.1, dark: 0.3 }),
  snow: wdef({ order: 4, speedMul: 0.85, snow: 0.8, dim: 0.1, wind: 0.3, cold: 0.5, heatRelief: 0.8 }),
});
const MIX_KEYS = Object.keys(FX0);

// Régiónkénti súlyok (nem kell 1-re összegződniük); a 'wild' a régión kívüli vadon és az ismeretlen régió tartaléka
export const WEATHER_REGIONS = fz({
  meadow: fz({ clear: 50, rain: 25, storm: 7, fog: 13, snow: 5 }),
  forest: fz({ clear: 35, rain: 30, storm: 10, fog: 20, snow: 5 }),
  wild: fz({ clear: 45, rain: 25, storm: 10, fog: 10, snow: 10 }),
});

// minDur/maxDur/trans: játékperc (1 játéknap = 1440); nightCold: éjjel (dusk/night fázis) a hideg szorzója; maxRolls: dobás/régió/lépés (nagy időugrásnál utána ugrik)
export const WEATHER_CONFIG = fz({ minDur: 120, maxDur: 480, trans: 30, start: 'clear', nightCold: 1.2, maxRolls: 64, maxRegions: 64, maxT: 1e9, seedSalt: 0x5eed089 });

export const WEATHER_TEXTS = {
  hu: { 'weather.clear': 'Derült', 'weather.rain': 'Eső', 'weather.storm': 'Vihar', 'weather.fog': 'Köd', 'weather.snow': 'Hóesés', 'weather.indoor': 'Beltér', 'save.err.weather': 'Az időjárás mentése hibás' },
  en: { 'weather.clear': 'Clear', 'weather.rain': 'Rain', 'weather.storm': 'Storm', 'weather.fog': 'Fog', 'weather.snow': 'Snowfall', 'weather.indoor': 'Indoors', 'save.err.weather': 'The weather save data is invalid' },
};

const fin = v => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ID_RE = /^[a-z][a-z0-9_]{0,31}$/;
const isKind = k => WEATHER_KINDS.includes(k);

// -> {clean: {régió: {fajta: súly}}, errors: [id]} (hibás súly kiesik; üres/hibás régió kiesik; a 'wild' mindig van)
export function sanitizeWeatherTable(src) {
  const clean = {}, errors = [];
  const s = src && typeof src === 'object' ? src : {};
  for (const id of Object.keys(s)) {
    const row = s[id], out = {};
    if (Object.keys(clean).length >= WEATHER_CONFIG.maxRegions || !ID_RE.test(id) || !row || typeof row !== 'object') { errors.push(id); continue; }
    for (const k of WEATHER_KINDS) if (fin(row[k]) && row[k] > 0) out[k] = Math.min(row[k], 1e6);
    if (Object.keys(out).length) clean[id] = fz(out); else errors.push(id);
  }
  if (!clean.wild) clean.wild = WEATHER_REGIONS.wild;
  return { clean: fz(clean), errors };
}

// PRNG (mulberry32), az állapota (u32) mentett
function rnd(ws) {
  let s = ws.rng = (ws.rng + 0x6d2b79f5) >>> 0;
  s = Math.imul(s ^ (s >>> 15), s | 1);
  s ^= s + Math.imul(s ^ (s >>> 7), s | 61);
  return ((s ^ (s >>> 14)) >>> 0) / 4294967296;
}
function pick(ws, id) {
  const row = ws.table[id] || ws.table.wild;
  let sum = 0;
  for (const k of WEATHER_KINDS) sum += row[k] || 0;
  let r = rnd(ws) * sum;
  for (const k of WEATHER_KINDS) { r -= row[k] || 0; if (r < 0) return k; }
  return 'clear';
}
const duration = ws => ws.cfg.minDur + rnd(ws) * (ws.cfg.maxDur - ws.cfg.minDur);

// opts: {seed (szám), regions (tábla, alap WEATHER_REGIONS), cfg (részleges felülírás)}
export function createWeather(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const cfg = { ...WEATHER_CONFIG };
  if (o.cfg && typeof o.cfg === 'object') {
    for (const k of ['minDur', 'maxDur', 'trans']) if (fin(o.cfg[k]) && o.cfg[k] > 0 && o.cfg[k] <= 1e6) cfg[k] = o.cfg[k];
    if (isKind(o.cfg.start)) cfg.start = o.cfg.start;
    if (fin(o.cfg.nightCold) && o.cfg.nightCold >= 0 && o.cfg.nightCold <= 4) cfg.nightCold = o.cfg.nightCold;
  }
  if (cfg.maxDur < cfg.minDur) cfg.maxDur = cfg.minDur;
  const tb = sanitizeWeatherTable(o.regions === undefined ? WEATHER_REGIONS : o.regions);
  const seed = fin(o.seed) ? Math.floor(Math.abs(o.seed)) : 0;
  return { cfg: fz(cfg), table: tb.clean, errors: tb.errors, rng: ((seed ^ cfg.seedSalt) >>> 0), regions: new Map(), t: null,
    listeners: new Set(), events: [], forced: null, version: 0, lastError: null, stats: { rolls: 0, changes: 0, skips: 0 } };
}

export function onWeather(ws, fn) {
  if (!ws || !(ws.listeners instanceof Set) || typeof fn !== 'function') return () => {};
  ws.listeners.add(fn);
  return () => { ws.listeners.delete(fn); };
}
function emit(ws, ev, out) {
  out.push(ev); ws.events.push(ev); if (ws.events.length > 32) ws.events.shift();
  for (const fn of [...ws.listeners]) { try { fn(ev); } catch (e) { ws.lastError = String(e && e.message ? e.message : e); } }
}

const regionKey = (ws, id) => (typeof id === 'string' && ws.table[id] ? id : 'wild');
function initRegion(ws, id, t) {
  const r = { cur: ws.cfg.start, prev: ws.cfg.start, since: t - ws.cfg.trans, next: t + duration(ws) };
  ws.regions.set(id, r);
  return r;
}

// Egy lépés a játékidő (clock.t, játékperc) szerint. -> események [{type:'change', region, from, to, t}]; sosem dob.
// Az összes tábla-régió lép (a nem látott is), így a régió-váltáskor nincs ugrás. Visszafelé ugró idő (setClockTime): a régió újraszinkronizál (az időjárás marad).
export function stepWeather(ws, t) {
  const out = [];
  if (!ws || !(ws.regions instanceof Map) || !fin(t) || Math.abs(t) > ws.cfg.maxT) return out;
  for (const id of Object.keys(ws.table)) {
    const r = ws.regions.get(id) || initRegion(ws, id, t);
    if (r.since > t || r.next - t > ws.cfg.maxDur + 1e-6) { r.since = Math.min(r.since, t - ws.cfg.trans); r.next = t + duration(ws); }
    let n = 0;
    while (t >= r.next && n < ws.cfg.maxRolls) {
      const to = pick(ws, id); n++; ws.stats.rolls++;
      const at = r.next;
      r.next = at + duration(ws);
      if (to !== r.cur) { r.prev = r.cur; r.cur = to; r.since = at; ws.stats.changes++; ws.version++; emit(ws, { type: 'change', region: id, from: r.prev, to, t: at }, out); }
    }
    if (t >= r.next) { r.next = t + duration(ws); r.since = Math.min(r.since, t - ws.cfg.trans); ws.stats.skips++; }
  }
  ws.t = t;
  return out;
}

// Kényszerített időjárás (fejlesztői segéd / esemény / küldetés): a régió t-től átmenettel vált, a következő dobás dur (alap: véletlen) múlva. -> bool
export function setWeather(ws, regionId, kind, t, dur) {
  if (!ws || !(ws.regions instanceof Map) || !isKind(kind) || !fin(t) || Math.abs(t) > ws.cfg.maxT) return false;
  const id = regionKey(ws, regionId);
  const r = ws.regions.get(id) || initRegion(ws, id, t);
  if (r.cur !== kind) { r.prev = r.cur; r.cur = kind; r.since = t; ws.stats.changes++; ws.version++; emit(ws, { type: 'change', region: id, from: r.prev, to: kind, t, forced: true }, []); }
  r.next = t + (fin(dur) && dur > 0 ? Math.min(dur, ws.cfg.maxDur) : duration(ws)); // a stepWeather a maxDur-nál hosszabbat úgyis visszavágná
  return true;
}

const smooth = x => x * x * (3 - 2 * x);

// A régió (null = beltér) nézete t-kor: {region, kind, prev, blend 0..1, indoor, speedMul, fx{rain,snow,fog,dim,wind,lightning}, ambient{cold,dark}, heatRelief}
export function weatherView(ws, regionId, t) {
  const v = { region: null, kind: 'clear', prev: 'clear', blend: 1, indoor: regionId === null, speedMul: 1, fx: { rain: 0, snow: 0, fog: 0, dim: 0, wind: 0, lightning: 0 }, ambient: { cold: 0, dark: 0 }, heatRelief: 0 };
  if (!ws || !(ws.regions instanceof Map) || regionId === null) return v;
  const id = regionKey(ws, regionId), r = ws.regions.get(id);
  v.region = id;
  if (!r) return v;
  const tt = fin(t) ? t : fin(ws.t) ? ws.t : r.since + ws.cfg.trans;
  const b = smooth(clamp((tt - r.since) / ws.cfg.trans, 0, 1));
  const A = WEATHER_DEFS[r.prev] || WEATHER_DEFS.clear, B = WEATHER_DEFS[r.cur] || WEATHER_DEFS.clear;
  const m = {};
  for (const k of MIX_KEYS) m[k] = A[k] + (B[k] - A[k]) * b;
  v.kind = r.cur; v.prev = r.prev; v.blend = b; v.speedMul = m.speedMul; v.heatRelief = m.heatRelief;
  for (const k of Object.keys(v.fx)) v.fx[k] = m[k];
  v.ambient.cold = m.cold; v.ambient.dark = m.dark;
  return v;
}

// A game-hazard ctx.ambient értéke a nézetből (phase: a GameClock fázisa; éjjel/alkonyatkor a hideg erősebb). -> {cold, dark} 0..1
export function weatherAmbient(view, phase, cfg = WEATHER_CONFIG) {
  if (!view || !view.ambient || view.indoor) return { cold: 0, dark: 0 };
  const night = phase === 'night' || phase === 'dusk';
  const c = fin(view.ambient.cold) ? view.ambient.cold : 0, d = fin(view.ambient.dark) ? view.ambient.dark : 0;
  return { cold: clamp(c * (night ? cfg.nightCold : 1), 0, 1), dark: clamp(d, 0, 1) };
}

// A game-hazard ctx.shelter értéke: az eső/hó hűt (csak a hőség ellen). -> 0..1
export function weatherRelief(view, kind) {
  if (!view || view.indoor || kind !== 'heat' || !fin(view.heatRelief)) return 0;
  return clamp(view.heatRelief, 0, 1);
}

// Mozgás: p.speedMul *= a saját nézet speedMul-ja (a syncEncumbrance + applyStatusSpeed UTÁN, kockánként). -> a módosított játékosok száma
export function applyWeatherSpeed(players, views) {
  if (!Array.isArray(players) || !Array.isArray(views)) return 0;
  let n = 0;
  for (let i = 0; i < 2; i++) {
    const p = players[i], v = views[i];
    if (!p || typeof p !== 'object' || !v || !fin(v.speedMul) || v.speedMul === 1) continue;
    p.speedMul = (fin(p.speedMul) ? p.speedMul : 1) * clamp(v.speedMul, 0.1, 1); n++;
  }
  return n;
}

// Mentés: {v:1, rng (u32), regions {id: {cur, prev, since, next}}}
export function weatherState(ws) {
  const regions = {};
  if (ws && ws.regions instanceof Map) for (const [id, r] of ws.regions) regions[id] = { cur: r.cur, prev: r.prev, since: r.since, next: r.next };
  return { v: 1, rng: ws ? ws.rng >>> 0 : 0, regions };
}
export function validWeatherState(d) {
  if (!d || typeof d !== 'object' || d.v !== 1 || !Number.isInteger(d.rng) || d.rng < 0 || d.rng > 0xffffffff) return false;
  if (!d.regions || typeof d.regions !== 'object' || Array.isArray(d.regions)) return false;
  const ids = Object.keys(d.regions);
  if (ids.length > WEATHER_CONFIG.maxRegions) return false;
  return ids.every(id => {
    const r = d.regions[id];
    return ID_RE.test(id) && r && typeof r === 'object' && isKind(r.cur) && isKind(r.prev) && fin(r.since) && fin(r.next) && r.since <= r.next
      && Math.abs(r.since) <= WEATHER_CONFIG.maxT && Math.abs(r.next) <= WEATHER_CONFIG.maxT;
  });
}
// d === undefined: alaphelyzet (a következő stepWeather a betöltött órától indít). Hibás -> false, érintetlen.
export function restoreWeather(ws, d) {
  if (!ws || !(ws.regions instanceof Map)) return false;
  if (d === undefined) { ws.regions.clear(); ws.t = null; ws.version++; return true; }
  if (!validWeatherState(d)) return false;
  ws.regions.clear();
  for (const id of Object.keys(d.regions)) if (ws.table[id]) { const r = d.regions[id]; ws.regions.set(id, { cur: r.cur, prev: r.prev, since: r.since, next: r.next }); }
  ws.rng = d.rng >>> 0; ws.t = null; ws.version++;
  return true;
}

export const WEATHER_SECTION = { key: 'wx', err: 'weather', has: ctx => !!(ctx && ctx.weather), cap: ctx => weatherState(ctx.weather), ok: d => validWeatherState(d), put: (ctx, d) => restoreWeather(ctx.weather, d) };
export function registerWeatherSave(sections) {
  if (!Array.isArray(sections) || sections.some(s => s && s.key === WEATHER_SECTION.key)) return false;
  sections.push(WEATHER_SECTION);
  return true;
}
