// game-leap.js – Sorsugrás: érkezés, átmenet és költség (S086; tiszta logika, DOM és import nélkül).
// Az S085 'confirm' eseménye indítja: a pár lefagy, a kép elsötétül, a célmezőnél egymás mellett érkeznek, majd feloldódik.
// Költség (konfigurálható): mode none | cooldown | item | both; a nyersanyag a pár két készletéből (előbb a kezdeményezőé), a hűtés közös.
// MEGNYITOTT mező = ahol a pár együtt állt (s > 0) vagy ahová ugrottak; csak megnyitott mezőre lehet ugrani. A megnyitott mezők + a hűtés mentett ('leap' szekció).
// A készlet-műveletek a ctx-ben jönnek (count/take/give), a világ-ismeret az env-ben (prepare/free/arrived): így Node-ban tesztelhető.

export const LEAP_MODES = ['none', 'cooldown', 'item', 'both'];

export const LEAP_CONFIG = Object.freeze({
  mode: 'cooldown', cooldown: 90, items: Object.freeze([Object.freeze({ item: 'stone', n: 6 })]), requireOpen: true,
  fadeOut: 0.6, hold: 0.25, fadeIn: 0.8, // mp: elsötétülés, fekete tartás (itt történik az áthelyezés), feloldódás
  pairGap: 48, gaps: Object.freeze([48, 80]), rows: Object.freeze([56, -56, 88, -88, 120, -120]), searchStep: 16, searchMax: 320, // érkezés: a pár egymás mellett a mező közepe alatt/fölött
  toast: 3, maxDt: 0.25, maxCooldown: 3600, maxOpened: 64, maxItems: 4, maxItemCount: 99,
});

// prefix: '' (registerTexts(LEAP_TEXTS, '')); a paraméterek HU/EN azonosak
export const LEAP_TEXTS = {
  hu: {
    'leap.cost': 'Költség: {items}', 'leap.cost.none': 'Költség: nincs', 'leap.item': '{n} × {name}', 'leap.cd': 'Hűtés: {s} mp', 'leap.ready': 'Kész',
    'leap.ev.arrived': 'Megérkeztetek: {dest}',
    'leap.r.busy': 'A Sorsugrás éppen folyamatban van', 'leap.r.player': 'Hibás játékos', 'leap.r.down': 'Elesett társsal nem lehet ugrani', 'leap.r.target': 'A cél már nem elérhető',
    'leap.r.closed': 'Ez a mező még nincs megnyitva', 'leap.r.cooldown': 'A Sorsugrás még hűl', 'leap.r.cost': 'Nincs elég nyersanyag a Sorsugráshoz', 'leap.r.blocked': 'Nincs szabad hely az érkezésnél',
    'save.err.leap': 'A Sorsugrás mentése hibás',
  },
  en: {
    'leap.cost': 'Cost: {items}', 'leap.cost.none': 'Cost: none', 'leap.item': '{n} × {name}', 'leap.cd': 'Cooldown: {s} s', 'leap.ready': 'Ready',
    'leap.ev.arrived': 'You have arrived: {dest}',
    'leap.r.busy': 'A Fate Leap is already under way', 'leap.r.player': 'Invalid player', 'leap.r.down': 'No leaping with a fallen partner', 'leap.r.target': 'That target is no longer available',
    'leap.r.closed': 'That field has not been opened yet', 'leap.r.cooldown': 'The Fate Leap is still cooling down', 'leap.r.cost': 'Not enough materials for a Fate Leap', 'leap.r.blocked': 'No free space at the arrival point',
    'save.err.leap': 'The Fate Leap save data is invalid',
  },
};

const fin = v => typeof v === 'number' && Number.isFinite(v);
const isObj = v => !!v && typeof v === 'object';
const ID_RE = /^[A-Za-z0-9_.-]{1,32}$/, ITEM_RE = /^[a-z][a-z0-9_]{0,31}$/;
const ease = x => { const c = fin(x) ? Math.min(Math.max(x, 0), 1) : 0; return c * c * (3 - 2 * c); };
const numList = (src, max, ok) => (Array.isArray(src) && src.length >= 1 && src.length <= max && src.every(v => fin(v) && ok(v)) ? Object.freeze(src.slice()) : null);

export function sanitizeLeapConfig(src) {
  const o = { ...LEAP_CONFIG };
  if (isObj(src)) {
    if (LEAP_MODES.includes(src.mode)) o.mode = src.mode;
    if (typeof src.requireOpen === 'boolean') o.requireOpen = src.requireOpen;
    for (const k of ['fadeOut', 'hold', 'fadeIn', 'pairGap', 'searchStep', 'searchMax', 'toast', 'maxDt']) if (fin(src[k]) && src[k] > 0) o[k] = src[k];
    if (fin(src.cooldown) && src.cooldown >= 0) o.cooldown = src.cooldown;
    if (Array.isArray(src.items)) {
      const items = [], seen = new Set();
      for (const it of src.items) {
        if (items.length >= o.maxItems) break;
        if (isObj(it) && typeof it.item === 'string' && ITEM_RE.test(it.item) && Number.isInteger(it.n) && it.n >= 1 && it.n <= o.maxItemCount && !seen.has(it.item)) { seen.add(it.item); items.push(Object.freeze({ item: it.item, n: it.n })); }
      }
      o.items = Object.freeze(items);
    }
    o.gaps = numList(src.gaps, 8, v => v > 0) || o.gaps;
    o.rows = numList(src.rows, 12, () => true) || o.rows;
  }
  o.cooldown = Math.min(o.cooldown, o.maxCooldown);
  return Object.freeze(o);
}

export const leapUsesCd = cfg => (cfg.mode === 'cooldown' || cfg.mode === 'both') && cfg.cooldown > 0;
export const leapUsesItems = cfg => (cfg.mode === 'item' || cfg.mode === 'both') && cfg.items.length > 0;

/** over: {cfg, home (a Sorskő mező-azonosítója: mindig megnyitott)}. phase: idle | out | hold | in. */
export function createLeap(over) {
  const home = isObj(over) && typeof over.home === 'string' && ID_RE.test(over.home) ? over.home : 'sorsko';
  return {
    cfg: sanitizeLeapConfig(over && over.cfg), home, phase: 'idle', t: 0, pulse: 0, job: null, cd: 0, opened: [home], toast: null, events: [], listeners: [], version: 0,
    stats: { started: 0, leaps: 0, aborted: 0, rejected: 0 }, lastError: null,
  };
}

export function onLeap(lp, fn) {
  if (typeof fn !== 'function') return () => {};
  lp.listeners.push(fn);
  return () => { const k = lp.listeners.indexOf(fn); if (k >= 0) lp.listeners.splice(k, 1); };
}

function emit(lp, ev) {
  lp.events.push(ev);
  if (lp.events.length > 64) lp.events.shift();
  for (const fn of lp.listeners.slice()) { try { fn(ev); } catch (e) { lp.lastError = e; } }
}

export function leapOpened(lp, id) { return !!lp && lp.opened.includes(id); }

/** Megnyit egy mezőt -> újonnan nyílt-e. */
export function openField(lp, id) {
  if (!lp || typeof id !== 'string' || !ID_RE.test(id) || lp.opened.includes(id) || lp.opened.length >= lp.cfg.maxOpened) return false;
  lp.opened.push(id); lp.version++;
  return true;
}

const countOf = (ctx, i, item) => { try { const n = typeof ctx.count === 'function' ? ctx.count(i, item) : 0; return fin(n) && n > 0 ? Math.floor(n) : 0; } catch (e) { return 0; } };
const have = (ctx, item) => countOf(ctx, 0, item) + countOf(ctx, 1, item);
const canPay = (cfg, ctx) => !leapUsesItems(cfg) || (typeof ctx.take === 'function' && cfg.items.every(c => have(ctx, c.item) >= c.n));

/** Ugorhat-e most a célra? ctx {players[2], count, take, fieldPos(id)->{x,y}|null}; opts.ignorePhase. -> {ok, reason null|busy|player|down|target|closed|cooldown|cost}. */
export function leapCheck(lp, ctx, targetId, opts) {
  const bad = reason => ({ ok: false, reason });
  if (!lp || !isObj(ctx)) return bad('player');
  if (lp.phase !== 'idle' && !(opts && opts.ignorePhase)) return bad('busy');
  const a = ctx.players && ctx.players[0], b = ctx.players && ctx.players[1];
  if (!a || !b || !fin(a.x) || !fin(a.y) || !fin(b.x) || !fin(b.y)) return bad('player');
  if (a.dead || b.dead) return bad('down');
  if (typeof targetId !== 'string') return bad('target');
  if (typeof ctx.fieldPos === 'function') {
    let p = null;
    try { p = ctx.fieldPos(targetId); } catch (e) { lp.lastError = e; }
    if (!p || !fin(p.x) || !fin(p.y)) return bad('target');
  }
  if (lp.cfg.requireOpen && !lp.opened.includes(targetId)) return bad('closed');
  if (leapUsesCd(lp.cfg) && lp.cd > 0) return bad('cooldown');
  if (!canPay(lp.cfg, ctx)) return bad('cost');
  return { ok: true, reason: null };
}

function reject(lp, reason) {
  lp.stats.rejected++;
  lp.toast = { key: 'leap.r.' + reason, ok: false, t: lp.cfg.toast };
  emit(lp, { type: 'reject', reason });
  return { ok: false, reason };
}

/** Az S085 'confirm' eseménye: elindítja az átmenetet (a ctx-ben a pár állapota). -> {ok, reason}. */
export function leapOnConfirm(lp, ctx, ev) {
  if (!lp) return { ok: false, reason: 'player' };
  const tg = isObj(ev) ? ev.target : null;
  if (!isObj(ev) || ev.type !== 'confirm' || !isObj(tg) || typeof tg.id !== 'string' || !(ev.from === 0 || ev.from === 1)) return reject(lp, 'target');
  const c = leapCheck(lp, ctx, tg.id);
  if (!c.ok) return reject(lp, c.reason);
  lp.job = { from: ev.from, to: 1 - ev.from, fromId: typeof ev.fromId === 'string' ? ev.fromId : null, target: { id: tg.id, kind: tg.kind, n: tg.n, x: tg.x, y: tg.y, nameKey: tg.nameKey, params: isObj(tg.params) ? { ...tg.params } : {} } };
  lp.phase = 'out'; lp.t = 0; lp.pulse = 0; lp.toast = null; lp.stats.started++; lp.version++;
  emit(lp, { type: 'start', from: ev.from, to: 1 - ev.from, fromId: lp.job.fromId, target: lp.job.target });
  return { ok: true, reason: null };
}

/** Érkezési pontok a mező közepe körül: [P1, P2] (a pár a régi bal/jobb sorrendben), vagy null. free(x,y) -> szabad-e a játékos helye. */
export function findArrival(x, y, free, cfg = LEAP_CONFIG, swap = false) {
  if (!fin(x) || !fin(y)) return null;
  const ok = (px, py) => { try { return !!free(px, py); } catch (e) { return false; } };
  const out = (l, r) => (swap ? [r, l] : [l, r]);
  for (const g of cfg.gaps) for (const dy of cfg.rows) {
    const l = { x: x - g / 2, y: y + dy }, r = { x: x + g / 2, y: y + dy };
    if (ok(l.x, l.y) && ok(r.x, r.y)) return out(l, r);
  }
  const dirs = 16;
  for (let rad = cfg.searchStep; rad <= cfg.searchMax; rad += cfg.searchStep) for (let k = 0; k < dirs; k++) {
    const a = (k / dirs) * Math.PI * 2, l = { x: x + Math.cos(a) * rad, y: y + Math.sin(a) * rad };
    if (!ok(l.x, l.y)) continue;
    for (let m = 0; m < 8; m++) {
      const b = (m / 8) * Math.PI * 2, r = { x: l.x + Math.cos(b) * cfg.pairGap, y: l.y + Math.sin(b) * cfg.pairGap };
      if (ok(r.x, r.y)) return out(l, r);
    }
  }
  return null;
}

// A nyersanyag a készletekből: előbb a kezdeményezőé, a maradék a társé; hiba esetén visszaadja, amit elvett. -> [{item,n,by:[a,b]}] | null
function payItems(lp, ctx, from) {
  const cfg = lp.cfg;
  if (!leapUsesItems(cfg)) return [];
  if (!canPay(cfg, ctx)) return null;
  const done = [], paid = [];
  const undo = () => { for (const d of done) { try { if (typeof ctx.give === 'function') ctx.give(d.i, d.item, d.n); } catch (e) { lp.lastError = e; } } return null; };
  for (const c of cfg.items) {
    const first = Math.min(c.n, countOf(ctx, from, c.item)), by = [0, 0];
    for (const [i, n] of [[from, first], [1 - from, c.n - first]]) {
      if (n <= 0) continue;
      let ok = false;
      try { ok = ctx.take(i, c.item, n) === true; } catch (e) { lp.lastError = e; }
      if (!ok) return undo();
      done.push({ i, item: c.item, n }); by[i] = n;
    }
    paid.push({ item: c.item, n: c.n, by });
  }
  return paid;
}

function abort(lp, reason) {
  lp.stats.aborted++;
  lp.toast = { key: 'leap.r.' + reason, ok: false, t: lp.cfg.toast };
  // folytonos alfa: a kifakuló szakasz (out) t-nél tartott fedése ugyanazt adja vissza a feloldódásban
  const u = lp.phase === 'out' ? lp.cfg.fadeIn * (1 - Math.min(lp.t / lp.cfg.fadeOut, 1)) : 0;
  emit(lp, { type: 'abort', reason, target: lp.job ? lp.job.target : null });
  lp.phase = 'in'; lp.t = u;
  if (lp.job) lp.job = { ...lp.job, aborted: true }; // a feloldódásnál nincs úti-cél felirat
}

function commit(lp, ctx, env) {
  const job = lp.job, tg = job.target;
  try { if (env && typeof env.prepare === 'function') env.prepare(tg); } catch (e) { lp.lastError = e; } // a cél chunkjai betöltve (a fekete kép alatt)
  const c = leapCheck(lp, ctx, tg.id, { ignorePhase: true });
  if (!c.ok) return abort(lp, c.reason);
  const [a, b] = ctx.players, free = env && typeof env.free === 'function' ? env.free : () => true;
  const pos = findArrival(tg.x, tg.y, free, lp.cfg, a.x > b.x);
  if (!pos) return abort(lp, 'blocked');
  const paid = payItems(lp, ctx, job.from);
  if (!paid) return abort(lp, 'cost');
  ctx.players.forEach((p, i) => { p.x = pos[i].x; p.y = pos[i].y; p.vx = 0; p.vy = 0; p.kbx = 0; p.kby = 0; });
  if (leapUsesCd(lp.cfg)) lp.cd = lp.cfg.cooldown;
  openField(lp, tg.id);
  lp.stats.leaps++; lp.version++;
  const ev = { type: 'leap', from: job.from, to: job.to, fromId: job.fromId, target: tg, positions: pos.map(p => ({ x: p.x, y: p.y })), paid, cd: lp.cd };
  lp.toast = { key: 'leap.ev.arrived', ok: true, t: lp.cfg.toast, dest: { nameKey: tg.nameKey, params: tg.params } };
  lp.phase = 'hold'; lp.t = 0;
  emit(lp, ev);
  try { if (env && typeof env.arrived === 'function') env.arrived(ev); } catch (e) { lp.lastError = e; }
}

/** Egy kocka: hűtés, megnyitás (ctx.here = az a mező, amelyben a pár együtt áll | null), az átmenet fázisai. -> a kocka eseményei. */
export function stepLeap(lp, ctx, dt, env) {
  const out = [];
  lp.events = out;
  const cfg = lp.cfg, d = fin(dt) && dt > 0 ? Math.min(dt, cfg.maxDt) : 0;
  if (lp.toast) { lp.toast.t -= d; if (lp.toast.t <= 0) lp.toast = null; }
  if (lp.cd > 0) lp.cd = Math.max(0, lp.cd - d);
  if (isObj(ctx) && typeof ctx.here === 'string') openField(lp, ctx.here);
  if (lp.phase === 'idle') return out;
  lp.t += d; lp.pulse += d * 1.2;
  if (lp.phase === 'out') {
    if (isObj(ctx) && ctx.players && ctx.players.some(p => p && p.dead)) abort(lp, 'down');
    else if (lp.t >= cfg.fadeOut) { const over = lp.t - cfg.fadeOut; commit(lp, ctx, env); if (lp.phase === 'hold') lp.t = over; }
  }
  if (lp.phase === 'hold' && lp.t >= cfg.hold) { lp.t -= cfg.hold; lp.phase = 'in'; }
  if (lp.phase === 'in' && lp.t >= cfg.fadeIn) { lp.phase = 'idle'; lp.t = 0; lp.job = null; lp.version++; emit(lp, { type: 'done' }); }
  return out;
}

/** Az átmenet alatt (és a kezdetén) mindkét játékos bemenete üres (a pár áll, a pórázon húzható). Új tömböt ad; üresjáratban az eredeti objektumokat. */
export function leapGate(lp, raws) {
  const out = [];
  for (let i = 0; i < 2; i++) {
    const raw = isObj(raws && raws[i]) ? raws[i] : {};
    if (!lp || lp.phase === 'idle') { out.push(raw); continue; }
    const z = {};
    for (const k of Object.keys(raw)) z[k] = typeof raw[k] === 'number' ? 0 : typeof raw[k] === 'boolean' ? false : raw[k];
    out.push(z);
  }
  return out;
}

export function leapAlpha(lp) {
  if (!lp) return 0;
  const c = lp.cfg;
  return lp.phase === 'out' ? ease(lp.t / c.fadeOut) : lp.phase === 'hold' ? 1 : lp.phase === 'in' ? 1 - ease(lp.t / c.fadeIn) : 0;
}

/** Nézet-modell a rajzhoz (ctx: a költség-sorhoz). */
export function leapView(lp, ctx) {
  const c = isObj(ctx) ? ctx : {}, cfg = lp.cfg, items = leapUsesItems(cfg) ? cfg.items.map(x => ({ item: x.item, n: x.n, have: have(c, x.item), ok: have(c, x.item) >= x.n })) : [];
  const useCd = leapUsesCd(cfg), cdLeft = useCd ? lp.cd : 0;
  return {
    phase: lp.phase, alpha: leapAlpha(lp), pulse: lp.pulse % 1, dest: lp.job && !lp.job.aborted ? { nameKey: lp.job.target.nameKey, params: lp.job.target.params } : null,
    mode: cfg.mode, useCd, cdLeft, items, ready: items.every(x => x.ok) && cdLeft <= 0, toast: lp.toast,
  };
}

/** Az S085-tel összekötés: a kérésnél azonnali elutasítás (hűtés/nyersanyag/nincs megnyitva), a megerősítésnél indul az átmenet. api = {onFastTravel, ftCancel} (game-fasttravel). -> leválasztó. */
export function connectLeap(lp, ft, ctxFn, api) {
  if (!lp || !isObj(ft) || typeof ctxFn !== 'function' || !isObj(api) || typeof api.onFastTravel !== 'function' || typeof api.ftCancel !== 'function') return () => {};
  return api.onFastTravel(ft, ev => {
    if (!isObj(ev)) return;
    if (ev.type === 'request' && isObj(ev.target)) {
      const c = leapCheck(lp, ctxFn(), ev.target.id);
      if (c.ok) return;
      lp.stats.rejected++;
      api.ftCancel(ft, ev.from, 'cancel');
      ft.toast = null;
      if (ft.players[ev.from]) ft.players[ev.from].flash = { key: 'leap.r.' + c.reason, t: ft.cfg.flash };
    } else if (ev.type === 'confirm') {
      leapOnConfirm(lp, ctxFn(), ev);
      ft.toast = null; // a Sorsugrás saját üzenetet ad (megérkezés / ok)
    }
  });
}

export function validLeapState(st) {
  return isObj(st) && st.v === 1 && Array.isArray(st.opened) && st.opened.length <= LEAP_CONFIG.maxOpened && st.opened.every(id => typeof id === 'string' && ID_RE.test(id)) && fin(st.cd) && st.cd >= 0 && st.cd <= LEAP_CONFIG.maxCooldown;
}

/** Mentés: a megnyitott mezők + a hátralévő hűtés (az átmenet NEM mentett). */
export function leapState(lp) { return { v: 1, opened: lp.opened.slice(), cd: Math.round(lp.cd * 1000) / 1000 }; }

/** Visszatöltés (ATOMI, csendes): a folyamatban lévő átmenet megszakad; a Sorskő mindig megnyitott. -> bool. */
export function restoreLeap(lp, st) {
  if (!lp || !validLeapState(st)) return false;
  const set = [lp.home];
  for (const id of st.opened) if (!set.includes(id)) set.push(id);
  lp.opened = set.slice(0, lp.cfg.maxOpened); lp.cd = Math.min(st.cd, lp.cfg.maxCooldown);
  lp.phase = 'idle'; lp.t = 0; lp.job = null; lp.toast = null; lp.version++;
  return true;
}

// A game-save SECTIONS bejegyzése (idempotens regisztráció; a ctx.leap a mentés-kontextusban).
export const LEAP_SECTION = { key: 'leap', err: 'leap', has: ctx => !!(ctx && ctx.leap), cap: ctx => leapState(ctx.leap), ok: d => validLeapState(d), put: (ctx, d) => restoreLeap(ctx.leap, d) };
export function registerLeapSave(sections) {
  if (!Array.isArray(sections) || sections.some(s => s && s.key === LEAP_SECTION.key)) return false;
  sections.push(LEAP_SECTION);
  return true;
}
