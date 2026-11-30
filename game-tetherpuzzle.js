// game-tetherpuzzle.js (S081) – PÓRÁZ-REJTVÉNYEK az S080 alapelemekre: két helyen álló kapcsolók (elérhetőség-ellenőrzéssel), ellensúly (a pórázon át húzó társ
// súlya a nyomólapra adódik), híd-építés (a jel alatt szakaszonként épülő/visszahúzódó híd). Tiszta logika, DOM/canvas nélkül.
// A def az S080 def + opcionális `bridges` lista + a nyomólapok `tether: true` jelzője. A hívó: a mozgás (stepTetherSystem) UTÁN stepTetherPuzzle(tp, players, inputs, dt, walls, sys).
import { collides } from './game-collision.js';
import * as P from './game-puzzle.js';

export const TP_CONFIG = Object.freeze({ taut: 0.98, transfer: 1, segTime: 0.8, maxBridges: 16, maxSegs: 32, maxAlts: 64 });
const DIRS = ['x+', 'x-', 'y+', 'y-'];
const SIGNAL_LISTS = ['switches', 'plates', 'gates'];

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const fin = v => typeof v === 'number' && Number.isFinite(v);
const posNum = (v, d) => (fin(v) && v > 0 ? v : d);
const wt = p => posNum(p && p.weight, 1);
const lim = (v, a, b) => Math.min(b, Math.max(a, v));

/** Def-ellenőrzés: az S080 szabályai + hidak + tether-jelző -> {ok, error: <S080 hiba>|bridges|bridge|bdup|tflag, order} */
export function validateTetherPuzzleDef(def, cfg = TP_CONFIG) {
  const base = P.validatePuzzleDef(def);
  if (!base.ok) return base;
  const bad = error => ({ ok: false, error, order: null });
  if (def.plates.some(p => p.tether !== undefined && typeof p.tether !== 'boolean')) return bad('tflag');
  const bridges = def.bridges === undefined ? [] : def.bridges;
  if (!Array.isArray(bridges) || bridges.length > cfg.maxBridges) return bad('bridges');
  const ids = new Set(KINDS_IDS(def)), signals = new Set(SIGNAL_LISTS.flatMap(k => def[k].map(e => e.id)));
  for (const b of bridges) {
    if (!isObj(b) || typeof b.id !== 'string' || !b.id || b.id === '__proto__') return bad('bridge');
    if (ids.has(b.id)) return bad('bdup');
    ids.add(b.id);
    const dim = v => Number.isInteger(v) && v >= 1 && v <= cfg.maxSegs;
    if (![b.tx, b.ty].every(v => Number.isInteger(v) && v >= 0 && v < 1024) || !dim(b.w) || !dim(b.h)) return bad('bridge');
    if (!DIRS.includes(b.dir) || !signals.has(b.in)) return bad('bridge');
    if (b.segTime !== undefined && !(fin(b.segTime) && b.segTime > 0 && b.segTime <= 60)) return bad('bridge');
    if (b.hold !== undefined && typeof b.hold !== 'boolean') return bad('bridge');
  }
  return base;
}
function KINDS_IDS(def) { return ['switches', 'plates', 'boxes', 'gates', 'doors', 'keys'].flatMap(k => def[k].map(e => e.id)); }

/** DNF: melyik nyomólapokat kell EGYSZERRE tartani, hogy az adott jel igaz legyen -> [[lapId,...],...] (VAGY = több alternatíva; kapcsoló/not/ismeretlen = nincs tartás). */
export function holdAlternatives(def, id, cap = TP_CONFIG.maxAlts) {
  const gates = new Map(def.gates.map(g => [g.id, g])), plates = new Set(def.plates.map(p => p.id)), memo = new Map();
  const uniq = list => { const seen = new Set(), out = []; for (const a of list) { const k = a.join('|'); if (!seen.has(k)) { seen.add(k); out.push(a); } } return out.sort((a, b) => a.length - b.length).slice(0, cap); };
  function alt(s) {
    if (memo.has(s)) return memo.get(s);
    let res = [[]];
    if (plates.has(s)) res = [[s]];
    else if (gates.has(s)) {
      const g = gates.get(s), kids = g.in.map(alt);
      if (g.op === 'and') res = kids.reduce((acc, k) => uniq(acc.flatMap(a => k.map(b => [...new Set([...a, ...b])].sort()))), [[]]);
      else if (g.op === 'or' || g.op === 'xor') res = uniq(kids.flat());
      else if (g.op === 'latch') res = kids[0];
    }
    memo.set(s, res);
    return res;
  }
  return alt(id);
}

/** Megoldható-e a rejtvény a pórázzal? Minden ajtóra/hídra kell egy alternatíva, amelyhez elég a két játékos (+ doboz), és a két tartott lap L-en belül van.
 *  L: szám|{x,y} px. -> {ok, error: null|'holds'|'reach', id (a hibás ajtó/híd)} */
export function checkTetherReach(def, L, tile = P.PUZZLE_CONFIG.tile) {
  const v = validateTetherPuzzleDef(def);
  if (!v.ok) return { ok: false, error: 'def', id: null };
  const Lx = isObj(L) ? L.x : L, Ly = isObj(L) ? L.y : L;
  if (!fin(Lx) || !fin(Ly)) return { ok: false, error: 'def', id: null };
  const plate = new Map(def.plates.map(p => [p.id, p]));
  const consumers = [...def.doors.filter(d => d.in !== undefined), ...(def.bridges || [])];
  for (const c of consumers) {
    let worst = 'holds';
    const fits = holdAlternatives(def, c.in).some(alt => {
      let boxes = def.boxes.length, demand = 0;
      const held = [];
      for (const pid of alt) {
        const p = plate.get(pid), need = posNum(p.need, 1);
        if (p.tether) { demand += need > 1 ? 2 : 1; if (need > 2) demand += 9; held.push(p); continue; } // az ellensúly a társat is leköti
        if (need <= 1 && boxes > 0) { boxes--; continue; } // egy doboz tartja
        demand += Math.ceil(need); held.push(p);
      }
      if (demand > 2) return false;
      if (held.length === 2) {
        const dx = Math.abs(held[0].tx - held[1].tx) * tile, dy = Math.abs(held[0].ty - held[1].ty) * tile;
        if (dx > Lx + 1e-9 || dy > Ly + 1e-9) { worst = 'reach'; return false; }
      }
      return true;
    });
    if (!fits) return { ok: false, error: worst, id: c.id };
  }
  return { ok: true, error: null, id: null };
}

/** Futásidejű póráz-rejtvény: {pz (S080 rejtvény), bridges, events, bridgeVer}. Hibás def -> null. */
export function createTetherPuzzle(def, ox = 0, oy = 0, cfg = TP_CONFIG) {
  if (!validateTetherPuzzleDef(def, cfg).ok) return null;
  const pz = P.createPuzzle(def, ox, oy);
  if (!pz) return null;
  const S = pz.cfg.tile;
  const bridges = (def.bridges || []).map(b => ({
    id: b.id, in: b.in, dir: b.dir, hold: b.hold === true, segTime: b.segTime || cfg.segTime,
    segs: b.dir[0] === 'x' ? b.w : b.h, progress: 0, built: 0,
    rect: { x: ox + b.tx * S, y: oy + b.ty * S, w: b.w * S, h: b.h * S },
  }));
  return { id: def.id, cfg, pz, bridges, events: [], bridgeVer: 0, tetherIds: def.plates.filter(p => p.tether === true).map(p => p.id) };
}

/** A még NEM épült (tömör) szakasz téglalapja `built` kész szakasznál; null, ha kész. */
export function unbuiltRect(b, built = b.built) {
  const S = b.rect.w / (b.dir[0] === 'x' ? b.segs : 1), T = b.rect.h / (b.dir[0] === 'y' ? b.segs : 1), left = b.segs - built;
  if (left <= 0) return null;
  const r = b.rect;
  if (b.dir === 'x+') return { x: r.x + built * S, y: r.y, w: left * S, h: r.h };
  if (b.dir === 'x-') return { x: r.x, y: r.y, w: left * S, h: r.h };
  if (b.dir === 'y+') return { x: r.x, y: r.y + built * T, w: r.w, h: left * T };
  return { x: r.x, y: r.y, w: r.w, h: left * T };
}

/** Ütköző téglalapok: S080 ajtók + dobozok + a hidak még hiányzó (szakadék) része. */
export function tetherPuzzleColliders(tp, out = [], except = null) {
  P.puzzleColliders(tp.pz, out, except);
  for (const b of tp.bridges) { const r = unbuiltRect(b); if (r) out.push(r); }
  return out;
}
/** Változás-számláló (ajtók, dobozok, hidak): ha nő, a falak listáját újra kell építeni. */
export const tetherPuzzleVersion = tp => tp.pz.version + tp.bridgeVer;

function partnerPulls(sys, i) { // a társ (1-i) a pórázon át húz: a póráz feszes valamelyik tengelyen, és a társ húz VAGY mindketten kifelé (kitartás)
  if (!sys || !isObj(sys.mode) || !isObj(sys.stretch)) return false;
  const pull = 'pull-' + (i === 0 ? 'b' : 'a');
  return ['x', 'y'].some(ax => fin(sys.stretch[ax]) && sys.stretch[ax] >= TP_CONFIG.taut && (sys.mode[ax] === 'hold' || sys.mode[ax] === pull));
}

/** Egy logikai lépés -> események (S080: press|release|expire|open|close; S081: build|retract {type,id,built}); újrahasznált tömb.
 *  sys: a póráz-rendszer (sys.mode/sys.stretch) vagy a stepTetherSystem eredménye; nélküle nincs ellensúly-hatás. */
export function stepTetherPuzzle(tp, players, inputs, dt, walls = [], sys = null) {
  const pz = tp.pz, ev = tp.events;
  ev.length = 0;
  if (!fin(dt) || dt <= 0 || !Array.isArray(players)) return ev;
  const step = Math.min(dt, pz.cfg.maxStep);
  const pits = tp.bridges.map(unbuiltRect).filter(Boolean);
  // ellensúly: a lapon álló játékos mellé a pórázon át húzó társ súlya adódik (a lap küszöbét ideiglenesen csökkentjük)
  const saved = new Map();
  for (const pl of pz.plates) {
    if (!tp.tetherIds.includes(pl.id)) continue;
    const over = e => !!e && fin(e.x) && fin(e.y) && Math.abs(e.x - pl.x) < pl.w / 2 && Math.abs(e.y - pl.y) < pl.h / 2;
    let bonus = 0;
    for (let i = 0; i < 2; i++) {
      const me = players[i], other = players[1 - i];
      if (over(me) && other && !over(other) && partnerPulls(sys, i)) bonus += wt(other) * tp.cfg.transfer;
    }
    if (bonus > 0) { saved.set(pl, pl.need); pl.need = Math.max(pl.need - bonus, 1e-6); }
  }
  for (const e of P.stepPuzzle(pz, players, inputs, dt, walls.concat(pits))) ev.push(e);
  for (const [pl, need] of saved) pl.need = need;
  // hidak: a jel alatt szakaszonként épül; `hold` hídnál elengedve visszahúzódik, de nem a rajta/benne álló alól
  const bodies = players.filter(Boolean).map(p => ({ x: p.x, y: p.y, w: posNum(p.w, pz.cfg.bodySize), h: posNum(p.h, pz.cfg.bodySize) })).concat(pz.boxes);
  for (const b of tp.bridges) {
    const on = pz.signals.get(b.in) === true;
    if (on) b.progress = Math.min(b.segs, b.progress + step / b.segTime);
    else if (b.hold) b.progress = Math.max(0, b.progress - step / b.segTime);
    const want = Math.floor(b.progress + 1e-9);
    while (b.built < want) { b.built++; tp.bridgeVer++; ev.push({ type: 'build', id: b.id, built: b.built }); }
    while (b.built > want) {
      const r = unbuiltRect(b, b.built - 1);
      if (bodies.some(e => collides(e, [r]))) { b.progress = b.built; break; }
      b.built--; tp.bridgeVer++; ev.push({ type: 'retract', id: b.id, built: b.built });
    }
  }
  return ev;
}

export const tetherPuzzleProvider = get => P.puzzleProvider(() => { const tp = get(); return tp ? tp.pz : null; });
export const handleTetherPuzzleEvent = (tp, players, ev) => (tp ? P.handlePuzzleEvent(tp.pz, players, ev) : null);

/** Mentés-kompatibilis JSON: az S080 állapot + a hidak [id, built, progress]. */
export function tetherPuzzleState(tp) {
  return { v: 1, base: P.puzzleState(tp.pz), bridges: tp.bridges.map(b => [b.id, b.built, b.progress]) };
}
/** ATOMI visszatöltés (hibás adat -> false, semmi nem változik); ismeretlen híd kimarad, hiányzó híd 0-ról indul. */
export function restoreTetherPuzzle(tp, st) {
  if (!tp || !isObj(st) || st.v !== 1 || !isObj(st.base) || !Array.isArray(st.bridges)) return false;
  if (!st.bridges.every(e => Array.isArray(e) && fin(e[1]) && fin(e[2]) && e[1] >= 0 && e[2] >= 0)) return false;
  if (!P.restorePuzzle(tp.pz, st.base)) return false;
  const m = new Map(st.bridges.map(e => [e[0], e]));
  for (const b of tp.bridges) {
    const e = m.get(b.id);
    b.built = e ? lim(Math.floor(e[1]), 0, b.segs) : 0;
    b.progress = e ? lim(e[2], b.built, b.segs) : 0;
  }
  tp.bridgeVer++; tp.events.length = 0;
  return true;
}
export function storeTetherPuzzle(tp, bag) {
  if (!tp || !isObj(bag)) return false;
  if (!isObj(bag.tpuzzle)) bag.tpuzzle = {};
  bag.tpuzzle[tp.id] = tetherPuzzleState(tp);
  return true;
}
export function loadTetherPuzzle(tp, bag) {
  const m = isObj(bag) && isObj(bag.tpuzzle) ? bag.tpuzzle : null;
  return !!tp && !!m && Object.prototype.hasOwnProperty.call(m, tp.id) && restoreTetherPuzzle(tp, m[tp.id]);
}
