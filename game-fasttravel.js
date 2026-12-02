// game-fasttravel.js – Sorsugrás: kezdeményezés és megerősítés (S085; tiszta logika, DOM nélkül; importja: game-field, game-shardfield, game-menu).
// A pár csak MEZŐBŐL (Sorskő vagy szilánk-mező) ugorhat másik mezőbe, MINDKETTEN a mezőben állva; vadonból, instance-ből, elesett társsal nem.
// Az egyik játékos a menü TÉRKÉP fülén cél-mezőt választ és kezdeményez, a másik megerősít (vagy elutasít); a kérés lejár.
// A megerősítés 'confirm' eseményt ad (cél + érkezési pont); az érkezés, az átmenet és a költség az S086.
import { fieldShare } from './game-field.js';
import { activeField, syncShardFields } from './game-shardfield.js';
import { menuDir } from './game-menu.js';

export const FASTTRAVEL_CONFIG = Object.freeze({
  requestTimeout: 15, // mp: a társ válaszideje
  minShare: 0,        // s = min(f(A), f(B)) ennél nagyobb kell (0 = a mező határán belül mindketten); S188 hangolhatja
  deadzone: 0.5, repeatDelay: 0.3, repeatRate: 0.1, visibleRows: 4, flash: 2.2, toast: 3, tile: 32, maxDt: 0.25,
});

// prefix: 'ft.' (registerTexts(FASTTRAVEL_TEXTS, 'ft.')); a paraméterek HU/EN azonosak
export const FASTTRAVEL_TEXTS = {
  hu: {
    title: 'Sorsugrás', 'dest.sorsko': 'Sorskő', 'dest.shard': 'Sorsszilánk {n}', dist: '{d} tile',
    hint1: 'Fel/le: cél · Interakció: kérés', wait: 'Várakozás a társ válaszára… {s} mp', 'wait.hint': '2. képesség: visszavon',
    ask: 'Játékos {n} Sorsugrást kér ide: {dest}', 'ask.hint': 'Interakció: elfogad · 2. képesség: elutasít ({s} mp)',
    'ev.confirmed': 'Sorsugrás megerősítve: {dest}', 'ev.declined': 'A társ elutasította a Sorsugrást', 'ev.cancel': 'A Sorsugrás visszavonva', 'ev.timeout': 'A Sorsugrás kérése lejárt',
    'r.wild': 'Csak Sorskő- vagy szilánk-mezőből lehet ugrani', 'r.instance': 'Bányából és dungeonból nem lehet ugrani', 'r.down': 'Elesett társsal nem lehet ugrani',
    'r.none': 'Nincs másik mező, ahová ugorhatnál', 'r.busy': 'Most nem lehet (függő kérés vagy csere)', 'r.target': 'A cél már nem elérhető', 'r.player': 'Hibás játékos', 'r.left': 'A pár elhagyta a mezőt',
  },
  en: {
    title: 'Fate Leap', 'dest.sorsko': 'Fate Stone', 'dest.shard': 'Fate Shard {n}', dist: '{d} tiles',
    hint1: 'Up/down: target · Interact: request', wait: 'Waiting for your partner… {s} s', 'wait.hint': 'Ability 2: cancel',
    ask: 'Player {n} asks for a Fate Leap to: {dest}', 'ask.hint': 'Interact: accept · Ability 2: decline ({s} s)',
    'ev.confirmed': 'Fate Leap confirmed: {dest}', 'ev.declined': 'Your partner declined the Fate Leap', 'ev.cancel': 'Fate Leap cancelled', 'ev.timeout': 'The Fate Leap request expired',
    'r.wild': 'You can only leap from a Fate Stone or shard field', 'r.instance': 'No leaping from mines or dungeons', 'r.down': 'No leaping with a fallen partner',
    'r.none': 'There is no other field to leap to', 'r.busy': 'Not now (pending request or trade)', 'r.target': 'That target is no longer available', 'r.player': 'Invalid player', 'r.left': 'The pair left the field',
  },
};

const fin = v => typeof v === 'number' && Number.isFinite(v);
const isObj = v => !!v && typeof v === 'object';
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const shardNumber = (id, idx) => { const m = /^s(\d+)$/.exec(String(id)); return m ? Number(m[1]) : idx + 1; };

export function sanitizeFastTravelConfig(src) {
  const o = { ...FASTTRAVEL_CONFIG };
  if (isObj(src)) for (const k of Object.keys(o)) { const v = src[k]; if (fin(v) && (v > 0 || (k === 'minShare' && v >= 0))) o[k] = v; }
  o.visibleRows = Math.max(1, Math.floor(o.visibleRows));
  o.minShare = Math.min(o.minShare, 0.99);
  o.deadzone = Math.min(o.deadzone, 0.95);
  return Object.freeze(o);
}

/** Az összes mező: Sorskő elöl, aztán a szilánkok a listasorrendben -> [{id,kind 'home'|'shard',n,x,y (a mező közepe),field,nameKey,params}]. */
export function fieldList(sf) {
  const out = [];
  if (!sf || !sf.home || !sf.home.field) return out;
  syncShardFields(sf);
  const h = sf.home.field;
  out.push({ id: sf.home.id, kind: 'home', n: 0, x: h.x, y: h.y, field: h, nameKey: 'ft.dest.sorsko', params: {} });
  (sf.zones || []).forEach((z, idx) => {
    const n = shardNumber(z.id, idx);
    out.push({ id: z.id, kind: 'shard', n, x: z.field.x, y: z.field.y, field: z.field, nameKey: 'ft.dest.shard', params: { n } });
  });
  return out;
}

/** A fromId mezőn kívüli célok, a távolság a jelenlegi mező közepétől tile-ban (egy tizedesre). */
export function fastTravelDestinations(sf, fromId, tile = FASTTRAVEL_CONFIG.tile) {
  const all = fieldList(sf), cur = all.find(f => f.id === fromId);
  return all.filter(f => f.id !== fromId).map(f => ({
    id: f.id, kind: f.kind, n: f.n, x: f.x, y: f.y, nameKey: f.nameKey, params: f.params,
    dist: cur ? Math.round(Math.hypot(f.x - cur.x, f.y - cur.y) / tile * 10) / 10 : null,
  }));
}

/** Ugorhat-e a pár most? ctx {sf (shardFields), players[2], inInstance, busy}. -> {ok, reason (instance|busy|player|down|wild|none), fromId, dests}. */
export function fastTravelStatus(ft, ctx) {
  const bad = reason => ({ ok: false, reason, fromId: null, dests: [] });
  if (!isObj(ctx) || !isObj(ctx.sf) || !ctx.sf.home) return bad('none');
  if (ctx.inInstance) return bad('instance');
  if (ctx.busy) return bad('busy');
  const a = ctx.players && ctx.players[0], b = ctx.players && ctx.players[1];
  if (!a || !b || !fin(a.x) || !fin(a.y) || !fin(b.x) || !fin(b.y)) return bad('player');
  if (a.dead || b.dead) return bad('down');
  syncShardFields(ctx.sf);
  const f = activeField(ctx.sf, a, b);
  if (!f || !(fieldShare(f, a, b) > ft.cfg.minShare)) return bad('wild');
  const dests = fastTravelDestinations(ctx.sf, f.id, ft.cfg.tile);
  return dests.length ? { ok: true, reason: null, fromId: f.id, dests } : { ...bad('none'), fromId: f.id };
}

const mkPlayer = () => ({ cursor: 0, dx: 0, dy: 0, t: 0, hold: false, wasTab: false, flash: null });

/** over: {cfg}. phase: idle | request. */
export function createFastTravel(over) {
  return {
    cfg: sanitizeFastTravelConfig(over && over.cfg), phase: 'idle', from: -1, to: -1, fieldId: null, target: null, timer: 0,
    players: [mkPlayer(), mkPlayer()], lock: [false, false], toast: null, events: [], last: null, listeners: [], version: 0,
    stats: { requests: 0, confirmed: 0, declined: 0, cancelled: 0, failed: 0 }, lastError: null,
  };
}

export function onFastTravel(ft, fn) {
  if (typeof fn !== 'function') return () => {};
  ft.listeners.push(fn);
  return () => { const k = ft.listeners.indexOf(fn); if (k >= 0) ft.listeners.splice(k, 1); };
}

function emit(ft, ev) {
  ft.events.push(ev);
  if (ft.events.length > 64) ft.events.shift();
  for (const fn of ft.listeners.slice()) { try { fn(ev); } catch (e) { ft.lastError = e; } }
}
const targetCopy = d => ({ id: d.id, kind: d.kind, n: d.n, x: d.x, y: d.y, nameKey: d.nameKey, params: { ...d.params }, dist: d.dist });
const cancelKey = r => (r === 'declined' || r === 'cancel' || r === 'timeout' ? 'ft.ev.' + r : 'ft.r.' + r);
const reasonKey = r => 'ft.r.' + r;

function finish(ft) { ft.phase = 'idle'; ft.lock[0] = ft.lock[1] = true; ft.version++; }

function cancel(ft, reason, by = -1) {
  if (ft.phase !== 'request') return false;
  const ev = { type: 'cancel', reason, by, from: ft.from, to: ft.to, fromId: ft.fieldId, target: ft.target };
  if (reason === 'declined') ft.stats.declined++; else ft.stats.cancelled++;
  ft.toast = { key: cancelKey(reason), ok: false, t: ft.cfg.toast };
  finish(ft);
  emit(ft, ev);
  return true;
}

/** A kezdeményező visszavonja a kérést. */
export function ftCancel(ft, p, reason = 'cancel') { return ft.phase === 'request' && p === ft.from ? cancel(ft, reason, p) : false; }

/** A játékos kérést indít a célra (a pár mezőben áll). -> {ok, reason null|busy|player|instance|down|wild|none|target}. */
export function ftRequest(ft, ctx, from, targetId) {
  const fail = reason => { ft.stats.failed++; emit(ft, { type: 'fail', player: from, reason }); return { ok: false, reason }; };
  if (ft.phase !== 'idle') return fail('busy');
  if (from !== 0 && from !== 1) return fail('player');
  const st = fastTravelStatus(ft, ctx);
  if (!st.ok) return fail(st.reason);
  const d = st.dests.find(x => x.id === targetId);
  if (!d) return fail('target');
  ft.phase = 'request'; ft.from = from; ft.to = 1 - from; ft.fieldId = st.fromId; ft.target = targetCopy(d); ft.timer = ft.cfg.requestTimeout;
  ft.stats.requests++; ft.version++;
  emit(ft, { type: 'request', from, to: ft.to, fromId: st.fromId, target: ft.target });
  return { ok: true, reason: null };
}

/** A megkeresett játékos válaszol. Igen: a feltételek újraellenőrzése, majd 'confirm'. -> {ok, reason, done, event}. */
export function ftRespond(ft, ctx, p, yes) {
  if (ft.phase !== 'request') return { ok: false, reason: 'phase', done: false };
  if (p !== ft.to) return { ok: false, reason: 'player', done: false };
  if (!yes) { cancel(ft, 'declined', p); return { ok: true, reason: 'declined', done: false }; }
  const st = fastTravelStatus(ft, ctx);
  const why = !st.ok ? st.reason : st.fromId !== ft.fieldId ? 'left' : !st.dests.some(x => x.id === ft.target.id) ? 'target' : null;
  if (why) { cancel(ft, why, p); return { ok: false, reason: why, done: false }; }
  const ev = { type: 'confirm', from: ft.from, to: ft.to, fromId: ft.fieldId, target: ft.target, x: ft.target.x, y: ft.target.y };
  ft.stats.confirmed++; ft.last = ev;
  ft.toast = { key: 'ft.ev.confirmed', ok: true, t: ft.cfg.toast, dest: { nameKey: ft.target.nameKey, params: ft.target.params } };
  finish(ft);
  emit(ft, ev);
  return { ok: true, reason: null, done: true, event: ev };
}

/** A NYERS bemenet kapuja (a lánc ELEJÉN): kérés alatt és a kérés vége után a gombok elengedéséig az interakció és a 2. képesség üres (a mozgás marad). Új tömböt ad. */
export function fastTravelGate(ft, raws) {
  const out = [];
  for (let i = 0; i < 2; i++) {
    const raw = isObj(raws && raws[i]) ? raws[i] : {};
    if (ft.phase === 'idle' && ft.lock[i] && !raw.interact && !raw.ability2 && !raw.interactPressed && !raw.ability2Pressed) ft.lock[i] = false;
    if (ft.phase === 'request' || ft.lock[i]) out.push({ ...raw, interact: false, interactPressed: false, ability2: false, ability2Pressed: false });
    else out.push(raw);
  }
  return out;
}

function navStep(ps, dir, d, cfg) {
  if (!dir.dx && !dir.dy) { ps.hold = false; ps.dx = 0; ps.dy = 0; ps.t = 0; return null; }
  if (ps.hold) return null;
  if (dir.dx !== ps.dx || dir.dy !== ps.dy) { ps.dx = dir.dx; ps.dy = dir.dy; ps.t = cfg.repeatDelay; return dir; }
  ps.t -= d;
  if (ps.t <= 0) { ps.t = cfg.repeatRate; return dir; }
  return null;
}

/**
 * Egy kocka: időtúllépés/érvényesség, a térkép-fül cél-választója és a kérés-válaszok. raws = a NYERS bemenet, tabOf(i) -> a játékos a menü TÉRKÉP fülén van-e.
 * -> a kocka eseményei [{type request|confirm|cancel|fail, ...}].
 */
export function stepFastTravel(ft, ctx, raws, tabOf, dt) {
  const out = [];
  ft.events = out;
  const cfg = ft.cfg, d = fin(dt) && dt > 0 ? Math.min(dt, cfg.maxDt) : 0;
  for (const ps of ft.players) if (ps.flash) { ps.flash.t -= d; if (ps.flash.t <= 0) ps.flash = null; }
  if (ft.toast) { ft.toast.t -= d; if (ft.toast.t <= 0) ft.toast = null; }
  const wasRequest = ft.phase === 'request';
  if (wasRequest) {
    ft.timer -= d;
    const st = fastTravelStatus(ft, ctx);
    if (ft.timer <= 0) cancel(ft, 'timeout');
    else if (!st.ok) cancel(ft, st.reason === 'wild' ? 'left' : st.reason);
    else if (st.fromId !== ft.fieldId) cancel(ft, 'left');
    else if (!st.dests.some(x => x.id === ft.target.id)) cancel(ft, 'target');
  }
  const rw = i => (isObj(raws && raws[i]) ? raws[i] : {});
  if (wasRequest && ft.phase === 'request') {
    if (rw(ft.to).interactPressed) ftRespond(ft, ctx, ft.to, true);
    else if (rw(ft.to).ability2Pressed) ftRespond(ft, ctx, ft.to, false);
    else if (rw(ft.from).ability2Pressed) ftCancel(ft, ft.from);
  }
  for (let i = 0; i < 2; i++) {
    const ps = ft.players[i], on = typeof tabOf === 'function' && !!tabOf(i), fresh = on && !ps.wasTab;
    ps.wasTab = on;
    if (!on) { ps.hold = false; ps.dx = 0; ps.dy = 0; ps.t = 0; continue; }
    if (fresh) { ps.hold = true; ps.dx = 0; ps.dy = 0; ps.t = 0; continue; } // a fülre lépés kockájában és a tartott iránynál nincs művelet
    if (wasRequest || ft.phase !== 'idle') continue;
    const st = fastTravelStatus(ft, ctx), n = st.ok ? st.dests.length : 0, raw = rw(i);
    ps.cursor = clamp(ps.cursor, 0, Math.max(0, n - 1));
    const mv = navStep(ps, menuDir(raw.x, raw.y, cfg.deadzone), d, cfg);
    if (mv && mv.dy && n) ps.cursor = clamp(ps.cursor + mv.dy, 0, n - 1);
    if (!raw.interactPressed) continue;
    const r = ftRequest(ft, ctx, i, st.ok ? st.dests[ps.cursor].id : null);
    if (!r.ok) ps.flash = { key: reasonKey(r.reason), t: cfg.flash };
  }
  return out;
}

function firstRow(cursor, total, visible) {
  if (!(total > visible)) return 0;
  return Math.min(Math.max(0, Math.floor(cursor - visible / 2 + 0.5)), total - visible);
}

/** Nézet-modell a rajzhoz (i = a játékos). */
export function fastTravelView(ft, ctx, i) {
  const ps = ft.players[i] || ft.players[0], st = fastTravelStatus(ft, ctx);
  const rows = st.ok ? st.dests.map(x => ({ id: x.id, kind: x.kind, nameKey: x.nameKey, params: x.params, dist: x.dist })) : [];
  const cursor = clamp(ps.cursor, 0, Math.max(0, rows.length - 1)), visible = ft.cfg.visibleRows;
  const request = ft.phase === 'request'
    ? { from: ft.from, to: ft.to, mine: i === ft.from, theirs: i === ft.to, secs: Math.max(0, ft.timer), target: { nameKey: ft.target.nameKey, params: ft.target.params } } : null;
  return { phase: ft.phase, ok: st.ok, reason: st.reason, reasonKey: st.ok ? null : reasonKey(st.reason), rows, total: rows.length, cursor, visible, first: firstRow(cursor, rows.length, visible), flash: ps.flash, request, toast: ft.toast };
}
