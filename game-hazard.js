// Környezeti veszélyek (S088): hideg, sötét, méreg, hőség. Tiszta logika, DOM és canvas nélkül; importja: game-health, game-status, game-tools.
// Modell: a veszély-FORRÁS (zóna a világban VAGY a ctx.ambient horog: az S089 időjárás, S151 hőmérséklet, S181 évszak köt rá) intenzitást (0..1) ad a játékos helyén;
// a VÉDELEM (tag a tárgyban/fajban, fény, képesség-horog, menedék) csökkenti: net = intenzitás · (1 − védelem). A játékosonként/fajtánként tartott KITETTSÉG (0..1)
// a net felé emelkedik (rate/mp), és ha a net kisebb, csökken (decay/mp): a gyenge zóna vagy a jó védelem a küszöb alatt tartja. Szintek: 0 nincs, 1 figyelmeztetés (warn),
// 2 kár (harm), hiszterézissel. Hatás pulzusonként (cfg.pulse mp): 1. szinttől státusz (game-status), 2. szinttől sebzés a Health-en át (ellenállás érvényes, i-frame NEM véd,
// source 'hazard:<fajta>', tag 'hazard'); a fagy/méreg/sötétség-sebzés a connectStatuses-en át a saját státuszát is adja. A kitettség NINCS mentve (rövid életű); halál/visszatérés: clearHazards.
// A tag-források (MELEG, HŐTŰRÉS, MASZK, ANTIDÓTUM) tárgyai az S142/S149/S151-ben jönnek; addig a FÁKLYA, a faj SÖTÉTLÁTÁS-a, a varázsló fénye és a hook-ok védenek.
import { applyDamage, isHealth } from './game-health.js';
import { applyStatus, statusOf } from './game-status.js';
import { heldTags } from './game-tools.js';

export const HAZARD_KINDS = Object.freeze(['cold', 'dark', 'poison', 'heat']);

const fz = Object.freeze;
const hdef = o => { const { protect = [], status = null, dmg = null, ...rest } = o; return fz({ lit: false, ...rest, protect: fz(protect.map(p => fz({ ...p }))), status: status ? fz({ ...status }) : null, dmg: dmg ? fz({ ...dmg }) : null }); };

// warn/harm: kitettség-küszöb; rate/decay: kitettség/mp; status {id, secs, warn, harm: a kívánt stack-szám a szinten}; dmg {type, dps}; protect [{tag, value 0..1}]; lit: a fény teljes védelem
export const HAZARD_DEFS = fz({
  cold: hdef({ order: 1, warn: 0.3, harm: 0.65, rate: 0.12, decay: 0.25, color: '#7fd8ff', status: { id: 'slow', secs: 4, warn: 1, harm: 2 }, dmg: { type: 'frost', dps: 2 }, protect: [{ tag: 'MELEG', value: 0.6 }, { tag: 'FÁKLYA', value: 0.2 }] }),
  dark: hdef({ order: 2, warn: 0.4, harm: 0.8, rate: 0.25, decay: 0.5, color: '#8a7bd6', status: { id: 'darkness', secs: 4, warn: 1, harm: 1 }, dmg: { type: 'dark', dps: 1.5 }, lit: true, protect: [{ tag: 'SÖTÉTLÁTÁS', value: 1 }, { tag: 'FÁKLYA', value: 1 }, { tag: 'FÉNY', value: 1 }] }),
  poison: hdef({ order: 3, warn: 0.25, harm: 0.6, rate: 0.2, decay: 0.15, color: '#6fd35a', status: { id: 'poison', secs: 6, warn: 1, harm: 3 }, dmg: null, protect: [{ tag: 'MASZK', value: 0.7 }, { tag: 'ANTIDÓTUM', value: 0.6 }] }),
  heat: hdef({ order: 4, warn: 0.35, harm: 0.7, rate: 0.1, decay: 0.2, color: '#ff8a3d', status: { id: 'slow', secs: 4, warn: 1, harm: 2 }, dmg: { type: 'heat', dps: 2.5 }, protect: [{ tag: 'HŐTŰRÉS', value: 0.6 }] }),
});

export const HAZARD_CONFIG = fz({ pulse: 1, maxDt: 0.25, hyst: 0.05, maxZones: 64, maxEvents: 64, maxRadius: 100000, maxAmount: 50 });

// IDEIGLENES példa-zónák a kezdőhelytől távol (px a horgonyhoz képest); a valódi helyek a régiókkal jönnek (S098, S118+, S148+)
export const HAZARD_ZONES = fz([
  fz({ id: 'demo_cold', kind: 'cold', shape: 'circle', x: 2400, y: 0, r: 256, band: 96, intensity: 0.9 }),
  fz({ id: 'demo_dark', kind: 'dark', shape: 'circle', x: -2400, y: 0, r: 224, band: 64, intensity: 1 }),
  fz({ id: 'demo_poison', kind: 'poison', shape: 'circle', x: 0, y: 2400, r: 256, band: 96, intensity: 0.8 }),
  fz({ id: 'demo_heat', kind: 'heat', shape: 'rect', x: -128, y: -2528, w: 256, h: 192, intensity: 0.9 }),
]);

export const HAZARD_TEXTS = {
  hu: {
    'hazard.cold': 'Hideg', 'hazard.dark': 'Sötét', 'hazard.poison': 'Méreg', 'hazard.heat': 'Hőség',
    'hazard.warn.cold': 'Fázol', 'hazard.warn.dark': 'Nem látsz a sötétben', 'hazard.warn.poison': 'Mérgező levegő', 'hazard.warn.heat': 'Elviselhetetlen hőség',
  },
  en: {
    'hazard.cold': 'Cold', 'hazard.dark': 'Dark', 'hazard.poison': 'Poison', 'hazard.heat': 'Heat',
    'hazard.warn.cold': 'You are freezing', 'hazard.warn.dark': 'You cannot see in the dark', 'hazard.warn.poison': 'Toxic air', 'hazard.warn.heat': 'Unbearable heat',
  },
};

const fin = v => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const okPlayer = i => i === 0 || i === 1;
const ID_RE = /^[a-z][a-z0-9_]{1,31}$/;

// -> fagyasztott zóna (világ-px; x,y = a horgonyhoz képest + anchor) | null. circle: {x,y,r,band 0..r (a határtól befelé csökken az intenzitás)}, rect: {x,y,w,h} (bal-felső)
export function sanitizeZone(src, anchor) {
  if (!src || typeof src !== 'object' || !ID_RE.test(String(src.id)) || !HAZARD_KINDS.includes(src.kind)) return null;
  const ax = anchor && fin(anchor.x) ? anchor.x : 0, ay = anchor && fin(anchor.y) ? anchor.y : 0;
  if (!fin(src.x) || !fin(src.y) || Math.abs(src.x) > 1e8 || Math.abs(src.y) > 1e8) return null;
  const intensity = src.intensity === undefined ? 1 : src.intensity;
  if (!fin(intensity) || intensity <= 0 || intensity > 1) return null;
  const base = { id: src.id, kind: src.kind, x: src.x + ax, y: src.y + ay, intensity };
  if (src.shape === 'rect') {
    if (!fin(src.w) || !fin(src.h) || src.w <= 0 || src.h <= 0 || src.w > 1e6 || src.h > 1e6) return null;
    return fz({ ...base, shape: 'rect', w: src.w, h: src.h });
  }
  if (src.shape !== undefined && src.shape !== 'circle') return null;
  if (!fin(src.r) || src.r <= 0 || src.r > HAZARD_CONFIG.maxRadius) return null;
  const band = src.band === undefined ? 0 : src.band;
  if (!fin(band) || band < 0) return null;
  return fz({ ...base, shape: 'circle', r: src.r, band: Math.min(band, src.r) });
}

export function zoneIntensity(z, x, y) {
  if (!z || !fin(x) || !fin(y)) return 0;
  if (z.shape === 'rect') return x >= z.x && x < z.x + z.w && y >= z.y && y < z.y + z.h ? z.intensity : 0;
  const d = Math.hypot(x - z.x, y - z.y);
  if (!(d < z.r)) return 0;
  return z.band > 0 && d > z.r - z.band ? z.intensity * ((z.r - d) / z.band) : z.intensity;
}

// opts: {zones (alap: HAZARD_ZONES), anchor {x,y}, healths [Health,Health], statuses (game-status), cfg}
export function createHazards(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const src = Array.isArray(o.zones) ? o.zones : HAZARD_ZONES, zones = [], seen = new Set(), errors = [];
  for (const z of src) {
    const c = zones.length < HAZARD_CONFIG.maxZones ? sanitizeZone(z, o.anchor) : null;
    if (c && !seen.has(c.id)) { seen.add(c.id); zones.push(c); } else errors.push(z && z.id !== undefined ? String(z.id) : '?');
  }
  const per = v => [0, 1].map(() => Object.fromEntries(HAZARD_KINDS.map(k => [k, v])));
  return { cfg: HAZARD_CONFIG, zones, errors, healths: Array.isArray(o.healths) ? o.healths : [], statuses: o.statuses || null,
    exposure: per(0), stage: per(0), inside: per(false), pulseT: per(0), listeners: new Set(), events: [], lastError: null,
    stats: { pulses: 0, statuses: 0, damage: 0, entered: 0, stages: 0 } };
}

export function onHazard(hz, fn) {
  if (!hz || !(hz.listeners instanceof Set) || typeof fn !== 'function') return () => {};
  hz.listeners.add(fn);
  return () => { hz.listeners.delete(fn); };
}

function emit(hz, ev, out) {
  hz.events.push(ev); if (hz.events.length > hz.cfg.maxEvents) hz.events.shift();
  out.push(ev);
  for (const fn of [...hz.listeners]) { try { fn(ev); } catch (e) { hz.lastError = String(e && e.message ? e.message : e); } }
}
const safe = (hz, fn, dflt) => { try { const v = fn(); return v === undefined ? dflt : v; } catch (e) { hz.lastError = String(e && e.message ? e.message : e); return dflt; } };

// A forrás intenzitása a (x,y) ponton: a zónák és az ambient horog ({fajta: 0..1}, pl. időjárás) maximuma. -> 0..1
export function hazardIntensity(hz, x, y, kind, ambient) {
  if (!hz || !Array.isArray(hz.zones) || !HAZARD_KINDS.includes(kind)) return 0;
  let v = 0;
  for (const z of hz.zones) if (z.kind === kind) v = Math.max(v, zoneIntensity(z, x, y));
  const a = ambient && typeof ambient === 'object' && fin(ambient[kind]) ? clamp(ambient[kind], 0, 1) : 0;
  return Math.max(v, a);
}

// Védelem 0..1 = 1 − Π(1 − vᵢ): tag-ek (tárgyak, p.tags, ctx.tagsOf), fény (ctx.lit), képesség/ital (ctx.guard), menedék (ctx.shelter). Hibás horog-érték = nincs védelem.
export function hazardProtection(hz, i, kind, p, ctx) {
  const d = HAZARD_DEFS[kind], c = ctx && typeof ctx === 'object' ? ctx : {};
  if (!d || !okPlayer(i) || !p) return 0;
  const tags = new Set(Array.isArray(p.tags) ? p.tags : []);
  if (c.inventories) for (const t of safe(hz, () => heldTags(c.inventories[i]), new Set())) tags.add(t);
  if (typeof c.tagsOf === 'function') for (const t of safe(hz, () => c.tagsOf(i), [])) tags.add(t);
  let rest = 1;
  const add = v => { if (fin(v)) rest *= 1 - clamp(v, 0, 1); };
  for (const pr of d.protect) if (tags.has(pr.tag)) add(pr.value);
  if (d.lit && typeof c.lit === 'function' && safe(hz, () => c.lit(p.x, p.y), false) === true) add(1);
  if (typeof c.guard === 'function') add(safe(hz, () => c.guard(i, kind), 0));
  if (typeof c.shelter === 'function') add(safe(hz, () => c.shelter(p.x, p.y, kind), 0));
  return clamp(1 - rest, 0, 1);
}

function pulse(hz, i, kind, e, out) {
  const d = HAZARD_DEFS[kind], st = hz.stage[i][kind], ss = hz.statuses, h = isHealth(hz.healths[i]) ? hz.healths[i] : null;
  hz.stats.pulses++;
  if (d.status && ss) {
    const want = st >= 2 ? d.status.harm : d.status.warn, cur = statusOf(ss, i, d.status.id);
    if (!cur || cur.stacks < want || cur.left < 2 * hz.cfg.pulse) {
      const r = applyStatus(ss, i, d.status.id, { secs: d.status.secs, stacks: 1, source: 'hazard:' + kind });
      if (r.ok) { hz.stats.statuses++; emit(hz, { type: 'status', player: i, kind, id: d.status.id, stacks: r.stacks }, out); }
    }
  }
  if (st >= 2 && d.dmg && h) {
    const amount = Math.min(hz.cfg.maxAmount, d.dmg.dps * hz.cfg.pulse * (0.5 + 0.5 * e));
    const r = applyDamage(h, { amount, type: d.dmg.type, source: 'hazard:' + kind, tag: 'hazard', ignoreInvuln: true });
    if (r.ok && r.dealt > 0) { hz.stats.damage += r.dealt; emit(hz, { type: 'damage', player: i, kind, amount: r.dealt, killed: r.killed }, out); }
  }
}

// Egy kocka: kitettség, szintek, pulzus. players[i] {x,y}; ctx {inventories, tagsOf(i), lit(x,y), guard(i,kind), shelter(x,y,kind), ambient(x,y,i)} (mind opcionális). -> a kocka eseményei
// (enter|leave {player,kind,zone?}, stage {player,kind,from,to,exposure}, status, damage); sosem dob; a halott játékos kitettsége nullázódik
export function stepHazards(hz, players, dt, ctx) {
  const out = [];
  if (!hz || !Array.isArray(hz.zones) || !Array.isArray(players) || !fin(dt) || dt <= 0) return out;
  const t = Math.min(dt, hz.cfg.maxDt), c = ctx && typeof ctx === 'object' ? ctx : {};
  for (let i = 0; i < 2; i++) {
    const p = players[i], h = isHealth(hz.healths[i]) ? hz.healths[i] : null;
    if (!p || !fin(p.x) || !fin(p.y)) continue;
    if ((h && h.dead) || p.dead) { clearHazards(hz, i); continue; }
    const amb = typeof c.ambient === 'function' ? safe(hz, () => c.ambient(p.x, p.y, i), null) : null;
    for (const kind of HAZARD_KINDS) {
      const d = HAZARD_DEFS[kind], src = hazardIntensity(hz, p.x, p.y, kind, amb);
      const was = hz.inside[i][kind], now = src > 0;
      if (now !== was) { hz.inside[i][kind] = now; if (now) hz.stats.entered++; emit(hz, { type: now ? 'enter' : 'leave', player: i, kind }, out); }
      const net = now ? src * (1 - hazardProtection(hz, i, kind, p, c)) : 0;
      let e = hz.exposure[i][kind];
      e = e < net ? Math.min(net, e + d.rate * t) : Math.max(net, e - d.decay * t);
      hz.exposure[i][kind] = e = clamp(e, 0, 1);
      const from = hz.stage[i][kind];
      let to = from;
      if (e >= d.harm) to = 2; else if (e >= d.warn) to = from === 2 && e >= d.harm - hz.cfg.hyst ? 2 : 1;
      else to = from >= 1 && e >= d.warn - hz.cfg.hyst ? 1 : 0;
      if (to !== from) { hz.stage[i][kind] = to; hz.stats.stages++; emit(hz, { type: 'stage', player: i, kind, from, to, exposure: e }, out); }
      if (hz.stage[i][kind] >= 1) {
        hz.pulseT[i][kind] += t;
        if (hz.pulseT[i][kind] >= hz.cfg.pulse - 1e-9) { hz.pulseT[i][kind] = 0; pulse(hz, i, kind, e, out); if (isHealth(hz.healths[i]) && hz.healths[i].dead) { clearHazards(hz, i); break; } }
      } else hz.pulseT[i][kind] = 0;
    }
  }
  return out;
}

// Kitettség csökkentése (healer tisztítás, ital): amount 0..1, kinds alap = mind. -> az érintett fajták száma
export function relieveHazards(hz, i, amount, kinds) {
  if (!hz || !okPlayer(i) || !fin(amount) || amount <= 0) return 0;
  const list = Array.isArray(kinds) ? kinds.filter(k => HAZARD_KINDS.includes(k)) : HAZARD_KINDS;
  let n = 0;
  for (const k of list) { const e = hz.exposure[i][k]; if (e > 0) { hz.exposure[i][k] = Math.max(0, e - amount); n++; } }
  return n;
}

// Halál/visszatérés: minden kitettség, szint, pulzus nullázva (i nélkül mindkét játékos). -> a törölt fajták száma
export function clearHazards(hz, i) {
  if (!hz || !Array.isArray(hz.exposure)) return 0;
  let n = 0;
  for (const j of i === undefined || i === null ? [0, 1] : okPlayer(i) ? [i] : []) {
    for (const k of HAZARD_KINDS) { if (hz.exposure[j][k] > 0 || hz.stage[j][k] > 0) n++; hz.exposure[j][k] = 0; hz.stage[j][k] = 0; hz.pulseT[j][k] = 0; hz.inside[j][k] = false; }
  }
  return n;
}

// A HUD/rajz nézete: [{kind, exposure, stage, color, nameKey, warnKey}] a def.order szerint, csak a látható (>0,005) kitettségek
export function hazardView(hz, i) {
  if (!hz || !Array.isArray(hz.exposure) || !okPlayer(i)) return [];
  return HAZARD_KINDS.filter(k => hz.exposure[i][k] > 0.005).sort((a, b) => HAZARD_DEFS[a].order - HAZARD_DEFS[b].order)
    .map(k => ({ kind: k, exposure: hz.exposure[i][k], stage: hz.stage[i][k], color: HAZARD_DEFS[k].color, nameKey: 'hazard.' + k, warnKey: 'hazard.warn.' + k }));
}
