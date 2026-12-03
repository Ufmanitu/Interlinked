// game-upgrades.js – Fejlesztések (S087; tiszta logika, DOM nélkül; importja: game-sorsko, game-shard, game-shardfield, game-menu (menuDir), game-craftui (blankRaw)).
// Négy közös (a két játékosé) fejlesztési sáv: a Sorskő (falu-mező sugara), a Sorsszilánkok (mező-sugár + kis craft-állomás TAG-jei + mentés-hűtés),
// a fonal hossza (L_normal szorzója: a korai póráz szoros, később lazul) és a fonal szilárdsága (a húzás lassítása enyhébb, a húzás-stamina olcsóbb).
// A szintek, a költség (pénz + nyersanyag) és a hatás ADAT (UPGRADE_DEFS); a fizetés közös: a vásárló pénze/készlete előbb, a maradék a társé.
// A hatás a meglévő rendszerek értékeibe megy: setSorskoLevel (FieldSystem sugár), a szilánk-mező cfg-je, a póráz L/k/húzás-költsége (main.js: scaleL, upgradeEffects).
import { SORSKO_CONFIG, setSorskoLevel, sorskoFoot, sorskoCollider } from './game-sorsko.js';
import { SHARD_CONFIG } from './game-shard.js';
import { SHARDFIELD_CONFIG, syncShardFields } from './game-shardfield.js';
import { menuDir } from './game-menu.js';
import { blankRaw } from './game-craftui.js';

export const UPGRADE_TRACKS = Object.freeze(['sorsko', 'shard', 'thread_len', 'thread_str']);
export const UPGRADE_LIMITS = Object.freeze({ maxLevels: 12, maxCoins: 1e9, maxItemN: 999, maxItems: 6, maxReq: 4, maxEvents: 64, tile: 32 });
// semleges (fejlesztetlen) hatás: ez érvényes, ha egy sáv nincs az adatban
export const UPGRADE_NEUTRAL = Object.freeze({
  sorskoLevel: 0, radiusTiles: SHARD_CONFIG.radiusTiles, stationTags: SHARDFIELD_CONFIG.stationTags, saveCooldown: SHARDFIELD_CONFIG.saveCooldown,
  lMul: 1, kMul: 1, pullCostMul: 1,
});
// állomás-TAG -> szöveg-kulcs (data-stations: obj.<id>)
export const UPGRADE_TAG_KEYS = Object.freeze({ MUNKAPAD: 'obj.workbench', KEMENCE: 'obj.furnace', 'FŐZŐHELY': 'obj.cookfire' });

// ---- ADAT (kezdőértékek; az S100/S188 hangolja) ----
const cost = (coins, ...items) => ({ coins, items: items.map(([item, n]) => ({ item, n })) });
const lv = (c, effect, req = []) => ({ cost: c, effect, req });
const SH = (radiusTiles, stationTags, saveCooldown) => ({ radiusTiles, stationTags, saveCooldown });
const TAGS1 = ['MUNKAPAD', 'KEMENCE'], TAGS2 = ['MUNKAPAD', 'KEMENCE', 'FŐZŐHELY'];
// level 0 = a kiindulás (nincs költség); a többi szint: költség + hatás + előfeltétel [{track, level}]
export const UPGRADE_DEFS = {
  sorsko: { levels: [ // a hatás: a Sorskő szintje (a mező-sugarat SORSKO_CONFIG.levels adja)
    { effect: { sorskoLevel: 0 } },
    lv(cost(60, ['wood', 20], ['stone', 20]), { sorskoLevel: 1 }),
    lv(cost(150, ['wood', 40], ['stone', 40], ['fiber', 30]), { sorskoLevel: 2 }),
    lv(cost(350, ['stone', 60], ['copper_ore', 15], ['coal', 10]), { sorskoLevel: 3 }),
    lv(cost(800, ['iron_ore', 20], ['silver_ore', 8], ['gem', 2]), { sorskoLevel: 4 }),
  ] },
  shard: { levels: [ // ugyanaz a szint minden szilánkra (a sugár csempében; a TAG-ek a szilánk melletti kis craft-állomás)
    { effect: SH(SHARD_CONFIG.radiusTiles, SHARDFIELD_CONFIG.stationTags, SHARDFIELD_CONFIG.saveCooldown) },
    lv(cost(80, ['stone', 30], ['fiber', 20], ['herb', 10]), SH(20, TAGS1, 10), [{ track: 'sorsko', level: 1 }]),
    lv(cost(200, ['wood', 40], ['stone', 40], ['copper_ore', 10]), SH(23, TAGS2, 6), [{ track: 'sorsko', level: 2 }]),
    lv(cost(500, ['coal', 15], ['iron_ore', 12], ['gem', 1]), SH(26, TAGS2, 3), [{ track: 'sorsko', level: 3 }]),
  ] },
  thread_len: { levels: [ // lMul: az L_normal szorzója (<= 1: a játékosok a képben maradnak); 0. szint = szoros korai póráz
    { effect: { lMul: 0.85 } },
    lv(cost(100, ['fiber', 30], ['herb', 10]), { lMul: 0.9 }, [{ track: 'sorsko', level: 1 }]),
    lv(cost(250, ['fiber', 40], ['rope', 4]), { lMul: 0.95 }, [{ track: 'sorsko', level: 2 }]),
    lv(cost(600, ['rope', 6], ['silver_ore', 6]), { lMul: 1 }, [{ track: 'sorsko', level: 3 }]),
  ] },
  thread_str: { levels: [ // kMul: a bázis k szorzója (a húzás-lassítás enyhül, 1-re vágva); pullCostMul: a húzás-stamina költségének szorzója
    { effect: { kMul: 1, pullCostMul: 1 } },
    lv(cost(120, ['fiber', 40], ['wood', 20]), { kMul: 1.2, pullCostMul: 0.9 }, [{ track: 'thread_len', level: 1 }]),
    lv(cost(300, ['rope', 5], ['copper_ore', 10]), { kMul: 1.4, pullCostMul: 0.8 }, [{ track: 'thread_len', level: 2 }]),
    lv(cost(700, ['silver_ore', 8], ['gem', 2]), { kMul: 1.6, pullCostMul: 0.7 }, [{ track: 'thread_len', level: 3 }]),
  ] },
};

export const UPGRADE_TEXTS = {
  hu: {
    'upg.title': 'Fejlesztések', 'upg.track.sorsko': 'Sorskő', 'upg.track.shard': 'Sorsszilánk', 'upg.track.thread_len': 'Fonal hossza', 'upg.track.thread_str': 'Fonal szilárdsága',
    'upg.eff.sorsko': 'Falu-mező: {r} csempe sugár', 'upg.eff.shard': 'Mező: {r} csempe · mentés {s} mp · {st}',
    'upg.eff.thread_len': 'A fonal hossza: {p}%', 'upg.eff.thread_str': 'Húzás-lassítás ×{k} · húzás-költség {c}%',
    'upg.lvl': 'Szint {n}/{max}', 'upg.max': 'Legmagasabb szint', 'upg.coins': '{have}/{need} érme', 'upg.item': '{name} {have}/{need}', 'upg.req': 'Kell: {name} {n}. szint',
    'upg.hint': 'Fel/le: választ · Interakció: fejleszt · 2. képesség: bezár', 'upg.ev.bought': 'Fejlesztve!',
    'upg.r.track': 'Ismeretlen fejlesztés', 'upg.r.player': 'Hibás játékos', 'upg.r.max': 'Már a legmagasabb szinten', 'upg.r.req': 'Előbb egy másik fejlesztés kell',
    'upg.r.coins': 'Nincs elég érme', 'upg.r.items': 'Nincs elég nyersanyag', 'upg.r.pay': 'A fizetés nem sikerült',
    'act.upgrade': 'Fejleszt', 'save.err.upgrades': 'Hibás fejlesztés-adat a mentésben',
  },
  en: {
    'upg.title': 'Upgrades', 'upg.track.sorsko': 'Fatestone', 'upg.track.shard': 'Fate Shard', 'upg.track.thread_len': 'Thread length', 'upg.track.thread_str': 'Thread strength',
    'upg.eff.sorsko': 'Village field: {r} tile radius', 'upg.eff.shard': 'Field: {r} tiles · save {s} s · {st}',
    'upg.eff.thread_len': 'Thread length: {p}%', 'upg.eff.thread_str': 'Pull slowdown ×{k} · pull cost {c}%',
    'upg.lvl': 'Level {n}/{max}', 'upg.max': 'Highest level', 'upg.coins': '{have}/{need} coins', 'upg.item': '{name} {have}/{need}', 'upg.req': 'Needs: {name} level {n}',
    'upg.hint': 'Up/down: select · Interact: upgrade · Ability 2: close', 'upg.ev.bought': 'Upgraded!',
    'upg.r.track': 'Unknown upgrade', 'upg.r.player': 'Invalid player', 'upg.r.max': 'Already at the highest level', 'upg.r.req': 'Another upgrade is needed first',
    'upg.r.coins': 'Not enough coins', 'upg.r.items': 'Not enough materials', 'upg.r.pay': 'The payment failed',
    'act.upgrade': 'Upgrade', 'save.err.upgrades': 'Invalid upgrade data in save',
  },
};

const num = v => typeof v === 'number' && Number.isFinite(v);
const int = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
const TAG_RE = /^[A-ZÁÉÍÓÖŐÚÜŰ_]{2,24}$/;
const EFFECT_SCHEMA = {
  sorsko: { sorskoLevel: v => int(v, 0, 20) },
  shard: { radiusTiles: v => num(v) && v >= 4 && v <= 64, stationTags: v => Array.isArray(v) && v.length <= 8 && v.every(x => typeof x === 'string' && TAG_RE.test(x)), saveCooldown: v => num(v) && v >= 0 && v <= 600 },
  thread_len: { lMul: v => num(v) && v >= 0.25 && v <= 1 },
  thread_str: { kMul: v => num(v) && v >= 0.25 && v <= 4, pullCostMul: v => num(v) && v >= 0.1 && v <= 2 },
};

function levelError(track, L, idx) {
  if (!L || typeof L !== 'object') return 'level';
  const sch = EFFECT_SCHEMA[track], e = L.effect;
  if (!e || typeof e !== 'object' || Object.keys(e).length !== Object.keys(sch).length) return 'effect';
  for (const k of Object.keys(sch)) if (!own(e, k) || !sch[k](e[k])) return 'effect:' + k;
  if (idx === 0) return null;
  const c = L.cost;
  if (!c || typeof c !== 'object' || !int(c.coins, 0, UPGRADE_LIMITS.maxCoins) || !Array.isArray(c.items) || c.items.length > UPGRADE_LIMITS.maxItems) return 'cost';
  const seen = new Set();
  for (const it of c.items) {
    if (!it || typeof it.item !== 'string' || !/^[a-z][a-z0-9_]{1,31}$/.test(it.item) || seen.has(it.item) || !int(it.n, 1, UPGRADE_LIMITS.maxItemN)) return 'cost:item';
    seen.add(it.item);
  }
  if (L.req !== undefined && (!Array.isArray(L.req) || L.req.length > UPGRADE_LIMITS.maxReq || L.req.some(q => !q || !own(EFFECT_SCHEMA, q.track) || q.track === track || !int(q.level, 1, UPGRADE_LIMITS.maxLevels)))) return 'req';
  return null;
}

// validateUpgradeDefs(src) -> {defs (fagyasztott mély másolat), errors ['sáv:szint:mező'|'sáv']}; hibás sáv kiesik, sosem dob
export function validateUpgradeDefs(src) {
  const defs = {}, errors = [];
  if (!src || typeof src !== 'object') return { defs: Object.freeze(defs), errors: ['defs'] };
  for (const track of Object.keys(src)) {
    const d = src[track];
    if (!own(EFFECT_SCHEMA, track)) { errors.push(track); continue; }
    if (!d || !Array.isArray(d.levels) || d.levels.length < 1 || d.levels.length > UPGRADE_LIMITS.maxLevels) { errors.push(track + ':levels'); continue; }
    let bad = null;
    d.levels.forEach((L, i) => { const er = bad ? null : levelError(track, L, i); if (er) bad = track + ':' + i + ':' + er; });
    if (bad) { errors.push(bad); continue; }
    defs[track] = Object.freeze({ levels: Object.freeze(d.levels.map((L, i) => Object.freeze({
      effect: Object.freeze({ ...L.effect, ...(L.effect.stationTags ? { stationTags: Object.freeze([...L.effect.stationTags]) } : {}) }),
      cost: i === 0 ? null : Object.freeze({ coins: L.cost.coins, items: Object.freeze(L.cost.items.map(x => Object.freeze({ item: x.item, n: x.n }))) }),
      req: Object.freeze((L.req || []).map(q => Object.freeze({ track: q.track, level: q.level }))),
    }))) });
  }
  return { defs: Object.freeze(defs), errors };
}

// audit: ismeretlen tárgy a költségben / a Sorskő-sáv nem egyezik a SORSKO_CONFIG szintjeivel / ismeretlen előfeltétel-sáv. -> ['sáv:szint:tárgy'|'sorsko:levels'|'sáv:szint:req']
export function auditUpgrades(u, itemReg) {
  const out = [];
  for (const [track, d] of Object.entries(u.defs)) {
    d.levels.forEach((L, i) => {
      for (const c of L.cost ? L.cost.items : []) if (!(itemReg && itemReg.items && itemReg.items.has(c.item))) out.push(track + ':' + i + ':' + c.item);
      for (const q of L.req) if (!own(u.defs, q.track) || q.level > u.defs[q.track].levels.length - 1) out.push(track + ':' + i + ':req');
    });
  }
  if (own(u.defs, 'sorsko') && u.defs.sorsko.levels.length !== SORSKO_CONFIG.levels.length) out.push('sorsko:levels');
  return out;
}

export function createUpgrades(o) {
  const v = validateUpgradeDefs(o && o.defs ? o.defs : UPGRADE_DEFS), levels = {};
  for (const k of Object.keys(v.defs)) levels[k] = 0;
  return { defs: v.defs, errors: v.errors, levels, version: 0, fx: null, fxVer: -1, listeners: [], events: [], stats: { bought: 0, rejected: 0 }, lastError: null };
}
export function onUpgrade(u, fn) {
  u.listeners.push(fn);
  return () => { const i = u.listeners.indexOf(fn); if (i >= 0) u.listeners.splice(i, 1); };
}
export const upgradeLevel = (u, track) => (u && own(u.levels, track) ? u.levels[track] : 0);
export const upgradeMax = (u, track) => (u && own(u.defs, track) ? u.defs[track].levels.length - 1 : 0);

// A jelenlegi szintek együttes hatása (gyorsítótárazva az u.version-höz; a visszaadott objektum fagyasztott, ne módosítsd).
export function upgradeEffects(u) {
  if (u && u.fx && u.fxVer === u.version) return u.fx;
  const e = { ...UPGRADE_NEUTRAL };
  if (u && u.defs) for (const k of Object.keys(u.defs)) Object.assign(e, u.defs[k].levels[u.levels[k]].effect);
  e.stationTags = Object.freeze([...e.stationTags]);
  Object.freeze(e);
  if (u) { u.fx = e; u.fxVer = u.version; }
  return e;
}

// ---- költség: közös fizetés (a vásárló előbb, a maradék a társ) ----
const amt = (f, ...a) => { try { const n = typeof f === 'function' ? f(...a) : 0; return Number.isSafeInteger(n) && n > 0 ? n : 0; } catch (e) { return 0; } };
const haveItem = (ctx, item) => amt(ctx.count, 0, item) + amt(ctx.count, 1, item);
const haveCoins = ctx => amt(ctx.coins, 0) + amt(ctx.coins, 1);

/** Megvehető-e a következő szint? ctx {count(i,id), coins(i)}. -> {ok, reason null|track|player|max|req|coins|items, level, next, coins{have,need}, items[{item,have,need}], reqs[{track,level,have,ok}]} (nem módosít) */
export function upgradeCheck(u, ctx, track, payer = 0) {
  const r = { ok: false, reason: null, track, level: 0, next: null, coins: { have: 0, need: 0 }, items: [], reqs: [] };
  if (!u || !u.defs || !own(u.defs, track)) { r.reason = 'track'; return r; }
  r.level = u.levels[track];
  if (payer !== 0 && payer !== 1) { r.reason = 'player'; return r; }
  const next = u.defs[track].levels[r.level + 1], c = ctx && typeof ctx === 'object' ? ctx : {};
  if (!next) { r.reason = 'max'; return r; }
  r.next = next;
  r.reqs = next.req.map(q => { const have = upgradeLevel(u, q.track); return { track: q.track, level: q.level, have, ok: have >= q.level }; });
  r.coins = { have: haveCoins(c), need: next.cost.coins };
  r.items = next.cost.items.map(x => ({ item: x.item, have: haveItem(c, x.item), need: x.n }));
  r.reason = r.reqs.some(q => !q.ok) ? 'req' : r.coins.have < r.coins.need ? 'coins' : r.items.some(x => x.have < x.need) ? 'items' : null;
  r.ok = r.reason === null;
  return r;
}

/** Megveszi a következő szintet. ctx {count, take(i,id,n)->bool, give(i,id,n), coins(i), spend(i,n)->bool, refund(i,n)}. ATOMI: hibánál mindent visszaad.
 *  -> {ok, reason (upgradeCheck okai | 'pay'), check, event?} ; esemény: {type 'upgrade', track, from, level, payer, paid{coins[a,b], items[{item,n,by[a,b]}]}} */
export function buyUpgrade(u, ctx, track, payer = 0) {
  const c = upgradeCheck(u, ctx, track, payer);
  if (!c.ok) { if (u && u.stats) u.stats.rejected++; return { ok: false, reason: c.reason, check: c }; }
  const other = 1 - payer, done = [];
  const undo = () => {
    for (const d of done.reverse()) { try { if (d.kind === 'coins') ctx.refund(d.i, d.n); else ctx.give(d.i, d.item, d.n); } catch (e) { u.lastError = e; } }
    u.stats.rejected++;
    return { ok: false, reason: 'pay', check: c };
  };
  const grab = (kind, item, n) => {
    const a = Math.min(n, kind === 'coins' ? amt(ctx.coins, payer) : amt(ctx.count, payer, item)), by = [0, 0];
    for (const [i, q] of [[payer, a], [other, n - a]]) {
      if (!q) continue;
      let ok = false;
      try { ok = (kind === 'coins' ? ctx.spend(i, q) : ctx.take(i, item, q)) === true; } catch (e) { u.lastError = e; }
      if (!ok) return null;
      done.push({ kind, i, item, n: q }); by[i] = q;
    }
    return by;
  };
  const paid = { coins: [0, 0], items: [] };
  if (c.next.cost.coins > 0) { paid.coins = grab('coins', null, c.next.cost.coins); if (!paid.coins) return undo(); }
  for (const x of c.next.cost.items) { const by = grab('item', x.item, x.n); if (!by) return undo(); paid.items.push({ item: x.item, n: x.n, by }); }
  const from = u.levels[track];
  u.levels[track] = from + 1; u.version++; u.stats.bought++;
  const event = { type: 'upgrade', track, from, level: from + 1, payer, paid };
  u.events.push(event); if (u.events.length > UPGRADE_LIMITS.maxEvents) u.events.shift();
  for (const fn of u.listeners.slice()) { try { fn(event); } catch (e) { u.lastError = e; } }
  return { ok: true, reason: null, check: c, event };
}

// ---- hatás a rendszerekre ----
/** A Sorskő-szint és a szilánk-mezők beállítása a hatás szerint. tg {sorsko, shardFields}. -> {sorsko, shard} (változott-e) */
export function applyUpgrades(u, tg = {}) {
  const eff = upgradeEffects(u), out = { sorsko: false, shard: false };
  if (tg.sorsko && own(u.defs, 'sorsko') && eff.sorskoLevel !== tg.sorsko.level) out.sorsko = setSorskoLevel(tg.sorsko, eff.sorskoLevel);
  const sf = tg.shardFields;
  if (sf && sf.shards && sf.shards.cfg && sf.cfg && own(u.defs, 'shard')) {
    const c = sf.shards.cfg;
    if (c.radiusTiles !== eff.radiusTiles || sf.cfg.saveCooldown !== eff.saveCooldown || sf.cfg.stationTags.join() !== eff.stationTags.join()) {
      c.radiusTiles = eff.radiusTiles; sf.cfg.saveCooldown = eff.saveCooldown; sf.cfg.stationTags = eff.stationTags;
      sf.version = -1; syncShardFields(sf); // a zónák az új sugárral újraépülnek (a lüktetés-óra megmarad)
      out.shard = true;
    }
  }
  return out;
}
/** Betöltés után: a mentett (régi) Sorskő-szint nem eshet vissza (régi mentés 'upg' szekció nélkül). -> változott-e */
export function syncUpgradesFromWorld(u, tg = {}) {
  const s = tg.sorsko;
  if (!u || !s || !own(u.levels, 'sorsko') || !int(s.level, 0, upgradeMax(u, 'sorsko')) || s.level <= u.levels.sorsko) return false;
  u.levels.sorsko = s.level; u.version++;
  return true;
}
/** A póráz-hossz szorzása (L: {x,y}); hibás bemenetnél az eredeti. */
export function scaleL(L, mul) { return L && num(L.x) && num(L.y) && num(mul) ? { x: L.x * mul, y: L.y * mul } : L; }
/** A húzás-stamina konfig a fonal szilárdsága szerint ({max,cost,regen,resume}). */
export function pullStaminaFor(base, eff) { return base && eff && num(eff.pullCostMul) ? { ...base, cost: base.cost * eff.pullCostMul } : base; }

// ---- mentés: {v:1, levels:{sáv:szint}} (a game-save SECTIONS-ébe; ctx.upgrades) ----
export function upgradesState(u) { return { v: 1, levels: { ...u.levels } }; }
const shapeOk = d => !!d && typeof d === 'object' && d.v === 1 && !!d.levels && typeof d.levels === 'object' && !Array.isArray(d.levels) && Object.values(d.levels).every(x => int(x, 0, UPGRADE_LIMITS.maxLevels));
export function restoreUpgrades(u, st) { // ATOMI, csendes; ismeretlen sáv kimarad, hiányzó = 0
  if (!u || !shapeOk(st)) return false;
  const next = {};
  for (const k of Object.keys(u.levels)) {
    const v = own(st.levels, k) ? st.levels[k] : 0;
    if (v > upgradeMax(u, k)) return false;
    next[k] = v;
  }
  Object.assign(u.levels, next); u.version++;
  return true;
}
export const UPGRADE_SECTION = { key: 'upg', err: 'upgrades', has: ctx => !!(ctx && ctx.upgrades), cap: ctx => upgradesState(ctx.upgrades), ok: shapeOk, put: (ctx, d) => restoreUpgrades(ctx.upgrades, d) };
export function registerUpgradesSave(sections) {
  if (!Array.isArray(sections) || sections.some(s => s && s.key === UPGRADE_SECTION.key)) return false;
  sections.push(UPGRADE_SECTION);
  return true;
}

// ---- interakció: a Sorskő 'upgrade' célpont (kind 'upgrade'); addProvider(interact, upgradeProvider(() => sorsko)) ----
export function upgradeProvider(getSorsko) {
  return (zone, out, cfg) => {
    const s = typeof getSorsko === 'function' ? getSorsko() : null;
    if (!s || !zone) return out;
    const r = sorskoCollider(s), f = sorskoFoot(s), m = cfg && cfg.prefilter > 0 ? cfg.prefilter : 96;
    if (r.x > zone.x + zone.w + m || r.x + r.w < zone.x - m || r.y > zone.y + zone.h + m || r.y + r.h < zone.y - m) return out;
    out.push({ key: 'upgrade:sorsko', kind: 'upgrade', ref: { id: 'sorsko' }, action: 'upgrade', rect: r, ax: f.x, ay: f.y - 64 });
    return out;
  };
}

// ---- UI-állapot: játékosonként panel (fel/le kurzor, interakció = vásárlás, 2. képesség = bezár) ----
export const UPGRADE_UI_CONFIG = Object.freeze({ deadzone: 0.5, range: 200, flash: 2.2 });
const mkPs = () => ({ open: false, cursor: 0, hold: 0, fresh: false, flash: null });
export function createUpgradeUi(o) { return { cfg: { ...UPGRADE_UI_CONFIG, ...(o || {}) }, players: [mkPs(), mkPs()], events: [] }; }
export function openUpgradeUi(uu, i) {
  const ps = uu && uu.players && uu.players[i];
  if (!ps) return false;
  Object.assign(ps, { open: true, fresh: true, hold: 0, flash: null });
  return true;
}
export function closeUpgradeUi(uu, i) { const ps = uu && uu.players && uu.players[i]; if (ps) ps.open = false; return !!ps; }
/** Az (egyik) játékos panelje nyitva: a láncnak üres bemenet (áll, de a pórázon húzható). Másolat. */
export function upgradeGate(uu, raws) {
  if (!Array.isArray(raws)) return [];
  return raws.map((r, i) => (uu && uu.players[i] && uu.players[i].open ? blankRaw(r) : r));
}
const trackOrder = u => UPGRADE_TRACKS.filter(k => own(u.defs, k));

/** NYERS bemenettel (a kapu ELŐTTI). ctx: payment-ctx + {players, anchor{x,y}}. -> események {type 'buy'|'buy-fail'|'close', player, ...} */
export function stepUpgradeUi(uu, u, ctx, raws, dt) {
  const evs = [], order = trackOrder(u), c = ctx || {};
  for (let i = 0; i < 2; i++) {
    const ps = uu.players[i];
    if (!ps.open) continue;
    if (ps.flash && num(dt) && dt > 0) { ps.flash.t -= dt; if (ps.flash.t <= 0) ps.flash = null; }
    const p = c.players && c.players[i], raw = (raws && raws[i]) || {}, a = c.anchor;
    const far = !p || !a || !num(p.x) || !num(p.y) || Math.hypot(p.x - a.x, p.y - a.y) > uu.cfg.range;
    if (far || p.dead || (!ps.fresh && (raw.ability2Pressed || raw.menuPressed))) {
      ps.open = false; evs.push({ type: 'close', player: i, reason: far ? 'far' : p.dead ? 'down' : 'user' });
      continue;
    }
    if (ps.fresh) { ps.fresh = false; continue; } // a megnyitó gombnyomás kockájában nincs művelet
    const d = menuDir(raw.x, raw.y, uu.cfg.deadzone);
    if (d.dy && d.dy !== ps.hold) ps.cursor = Math.max(0, Math.min(order.length - 1, ps.cursor + d.dy));
    ps.hold = d.dy;
    if ((raw.interactPressed || raw.ability1Pressed) && order.length) {
      const track = order[ps.cursor], r = buyUpgrade(u, c, track, i);
      ps.flash = { key: r.ok ? 'upg.ev.bought' : 'upg.r.' + r.reason, ok: r.ok, t: uu.cfg.flash };
      evs.push({ type: r.ok ? 'buy' : 'buy-fail', player: i, track, reason: r.reason });
    }
  }
  uu.events = evs;
  return evs;
}

const ident = (k, p) => (p ? k + JSON.stringify(p) : k);
/** Egy hatás szövege ('upg.eff.<sáv>') a tr fordítóval. */
export function effectText(track, e, tr = ident) {
  if (!e) return '';
  if (track === 'sorsko') { const px = SORSKO_CONFIG.levels[e.sorskoLevel]; return tr('upg.eff.sorsko', { r: num(px) ? Math.round(px / UPGRADE_LIMITS.tile) : '?' }); }
  if (track === 'shard') return tr('upg.eff.shard', { r: e.radiusTiles, s: e.saveCooldown, st: e.stationTags.map(g => (own(UPGRADE_TAG_KEYS, g) ? tr(UPGRADE_TAG_KEYS[g]) : g)).join(', ') });
  if (track === 'thread_len') return tr('upg.eff.thread_len', { p: Math.round(e.lMul * 100) });
  if (track === 'thread_str') return tr('upg.eff.thread_str', { k: e.kMul.toFixed(1), c: Math.round(e.pullCostMul * 100) });
  return '';
}
/** Nézet-modell a rajzhoz: {open, cursor, flash{key,ok}|null, rows[{track, nameKey, level, max, maxed, ready, reason, nowText, nextText, parts[{text,ok}]}]}; sosem dob. */
export function upgradeUiView(uu, u, ctx, i, tr = ident) {
  const ps = uu && uu.players && uu.players[i];
  if (!ps || !u || !u.defs) return { open: false, cursor: 0, flash: null, rows: [] };
  const rows = trackOrder(u).map(track => {
    const c = upgradeCheck(u, ctx, track, i), maxed = c.reason === 'max', parts = [];
    if (c.next) {
      for (const q of c.reqs) if (!q.ok) parts.push({ text: tr('upg.req', { name: tr('upg.track.' + q.track), n: q.level }), ok: false });
      if (c.coins.need > 0) parts.push({ text: tr('upg.coins', { have: c.coins.have, need: c.coins.need }), ok: c.coins.have >= c.coins.need });
      for (const x of c.items) parts.push({ text: tr('upg.item', { name: tr('item.' + x.item), have: x.have, need: x.need }), ok: x.have >= x.need });
    }
    return { track, nameKey: 'upg.track.' + track, level: c.level, max: upgradeMax(u, track), maxed, ready: c.ok, reason: c.reason, nowText: effectText(track, u.defs[track].levels[c.level].effect, tr), nextText: c.next ? effectText(track, c.next.effect, tr) : null, parts };
  });
  return { open: ps.open, cursor: ps.cursor, flash: ps.flash ? { key: ps.flash.key, ok: ps.flash.ok } : null, rows };
}
