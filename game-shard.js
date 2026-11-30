// game-shard.js – Sorsszilánk felállítása (S082; tiszta logika, DOM nélkül; importja: game-inventory).
// A világ-ismeretet a hívó adja (env): regionAt(tx,ty) -> {id}|id|null, solidAt(tx,ty) -> bool (nem betöltött = true),
// walls[{x,y,w,h}], players[{x,y}], keepOut[{x,y,r}] (pl. Sorskő-mező), inInstance (bool: instance vagy beltér).
// Hiányzó/hibázó regionAt vagy solidAt -> a felállítás tiltott. A szilánk-mező (póráz nélküli kör) az S083.
import { countItem, removeItem } from './game-inventory.js';

export const SHARD_CONFIG = Object.freeze({
  tile: 32, item: 'shard', minDistTiles: 80, perRegion: 2, radiusTiles: 17,
  placeDist: 48, footW: 32, footH: 16, clearTiles: 1, bodySize: 24, maxShards: 32, maxCoord: 1e8,
});
export const SHARD_REASONS = ['item', 'pos', 'instance', 'limit', 'region', 'regionfull', 'near', 'village', 'blocked'];
export const SHARD_TEXTS = {
  hu: {
    'shard.ok': 'Felállítás: 1. képesség', 'shard.r.item': 'Nincs Sorsszilánkod', 'shard.r.pos': 'Érvénytelen hely',
    'shard.r.instance': 'Itt nem állítható fel', 'shard.r.limit': 'Nem állítható fel több szilánk',
    'shard.r.region': 'Csak régión belül állítható fel', 'shard.r.regionfull': 'Ebben a régióban nincs több hely',
    'shard.r.near': 'Túl közel egy másik szilánkhoz', 'shard.r.village': 'Túl közel a Sorskőhöz',
    'shard.r.blocked': 'A hely foglalt', 'save.err.shard': 'Hibás szilánk-adat a mentésben',
  },
  en: {
    'shard.ok': 'Place: ability 1', 'shard.r.item': 'You have no Fate Shard', 'shard.r.pos': 'Invalid spot',
    'shard.r.instance': 'Cannot be placed here', 'shard.r.limit': 'No more shards can be placed',
    'shard.r.region': 'Can only be placed inside a region', 'shard.r.regionfull': 'No room left in this region',
    'shard.r.near': 'Too close to another shard', 'shard.r.village': 'Too close to the Fatestone',
    'shard.r.blocked': 'The spot is blocked', 'save.err.shard': 'Invalid shard data in save',
  },
};

const num = v => typeof v === 'number' && Number.isFinite(v);
const coord = v => num(v) && Math.abs(v) <= SHARD_CONFIG.maxCoord;
const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

export function createShardSystem(over) {
  return { cfg: { ...SHARD_CONFIG, ...(over || {}) }, list: [], next: 1, version: 0, listeners: [], lastError: null };
}
export function onShard(sys, fn) {
  sys.listeners.push(fn);
  return () => { const i = sys.listeners.indexOf(fn); if (i >= 0) sys.listeners.splice(i, 1); };
}

// Az ütköző talp a lábpont (x,y) fölött.
export function shardFoot(x, y, cfg = SHARD_CONFIG) {
  return { x: x - cfg.footW / 2, y: y - cfg.footH, w: cfg.footW, h: cfg.footH };
}
export function shardColliders(sys, out = []) {
  for (const s of sys.list) out.push(shardFoot(s.x, s.y, sys.cfg));
  return out;
}

// facing: 'up'|'down'|'left'|'right' vagy {x,y}; hibás -> le
export function facingVec(f) {
  if (f === 'up') return { x: 0, y: -1 };
  if (f === 'left') return { x: -1, y: 0 };
  if (f === 'right') return { x: 1, y: 0 };
  if (f && typeof f === 'object' && num(f.x) && num(f.y) && (f.x || f.y)) {
    return Math.abs(f.x) > Math.abs(f.y) ? { x: Math.sign(f.x), y: 0 } : { x: 0, y: Math.sign(f.y) };
  }
  return { x: 0, y: 1 };
}
export function shardSpot(p, facing, cfg = SHARD_CONFIG) {
  if (!p || !num(p.x) || !num(p.y)) return null;
  const d = facingVec(facing);
  return { x: p.x + d.x * cfg.placeDist, y: p.y + d.y * cfg.placeDist + cfg.footH / 2 };
}

function regionId(sys, env, x, y) {
  try {
    const r = env.regionAt(Math.floor(x / sys.cfg.tile), Math.floor(y / sys.cfg.tile));
    const id = r && typeof r === 'object' ? r.id : r;
    return typeof id === 'string' && id ? id : null;
  } catch (e) { sys.lastError = e; return null; }
}

function blocked(sys, env, x, y) {
  const c = sys.cfg, foot = shardFoot(x, y, c);
  const t = c.tile, m = c.clearTiles;
  const x0 = Math.floor(foot.x / t) - m, x1 = Math.floor((foot.x + foot.w - 1) / t) + m;
  const y0 = Math.floor(foot.y / t) - m, y1 = Math.floor((foot.y + foot.h - 1) / t) + m;
  try {
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (env.solidAt(tx, ty) !== false) return true;
  } catch (e) { sys.lastError = e; return true; }
  for (const w of env.walls || []) if (w && overlap(foot, w)) return true;
  const b = c.bodySize;
  for (const p of env.players || []) {
    if (p && overlap(foot, { x: p.x - b / 2, y: p.y - b / 2, w: b, h: b })) return true;
  }
  return false;
}

// -> {ok, reason (SHARD_REASONS)|null, region|null}
export function canPlaceShard(sys, x, y, env) {
  const no = (reason, region = null) => ({ ok: false, reason, region });
  const c = sys.cfg;
  if (!coord(x) || !coord(y)) return no('pos');
  if (!env || env.inInstance) return no('instance');
  if (sys.list.length >= c.maxShards) return no('limit');
  const region = regionId(sys, env, x, y);
  if (!region) return no('region');
  if (sys.list.filter(s => s.region === region).length >= c.perRegion) return no('regionfull', region);
  const min = c.minDistTiles * c.tile;
  if (sys.list.some(s => Math.hypot(s.x - x, s.y - y) < min)) return no('near', region);
  const own = c.radiusTiles * c.tile;
  for (const k of env.keepOut || []) if (k && Math.hypot(k.x - x, k.y - y) < k.r + own) return no('village', region);
  if (blocked(sys, env, x, y)) return no('blocked', region);
  return { ok: true, reason: null, region };
}

// ATOMI: hibánál sem az inventory, sem a rendszer nem változik. -> {ok, reason, shard|null}
export function placeShard(sys, inv, x, y, env) {
  if (!inv || !Array.isArray(inv.slots) || countItem(inv, sys.cfg.item) < 1) return { ok: false, reason: 'item', shard: null };
  const c = canPlaceShard(sys, x, y, env);
  if (!c.ok) return { ok: false, reason: c.reason, shard: null };
  if (!removeItem(inv, sys.cfg.item, 1)) return { ok: false, reason: 'item', shard: null };
  const shard = { id: 's' + sys.next++, x, y, region: c.region };
  sys.list.push(shard);
  sys.version++;
  for (const fn of sys.listeners.slice()) {
    try { fn({ type: 'placed', shard: { ...shard } }); } catch (e) { sys.lastError = e; }
  }
  return { ok: true, reason: null, shard };
}

// Az előnézet aktív, ha a játékos inventory-menüje nyitva, nincs fogott tárgy, és a kurzor a szilánkon áll.
function selected(sys, ui, menus, inventories, i) {
  const ps = ui && ui.players && ui.players[i];
  const inv = inventories && inventories[i];
  if (!ps || !inv || !menus || !menus.open || !menus.open[i] || ps.mark >= 0) return false;
  const slot = inv.slots[ps.cursor];
  return !!slot && slot.id === sys.cfg.item;
}

// ctx: {ui (invUi), menus, inventories, players, facings[2], env}
// -> [{player, x, y, ok, reason, region, radius}] (a zöld/piros rajzhoz)
export function shardPreviews(sys, ctx) {
  const out = [];
  for (let i = 0; i < ctx.players.length; i++) {
    if (!selected(sys, ctx.ui, ctx.menus, ctx.inventories, i)) continue;
    const spot = shardSpot(ctx.players[i], ctx.facings && ctx.facings[i], sys.cfg);
    if (!spot) continue;
    const env = ctx.env ? { ...ctx.env, players: ctx.players } : null;
    const c = canPlaceShard(sys, spot.x, spot.y, env);
    out.push({ player: i, x: spot.x, y: spot.y, ok: c.ok, reason: c.reason, region: c.region, radius: sys.cfg.radiusTiles * sys.cfg.tile });
  }
  return out;
}

// A stepPlaceInput és a stepInvUi ELŐTT, a nyers bemenettel. A kezelt gombnyomás a visszaadott raws-ban hamis.
export function stepShardInput(sys, ctx, raws) {
  const events = [], out = raws.slice();
  for (let i = 0; i < ctx.players.length; i++) {
    const raw = raws[i];
    if (!raw || !raw.ability1Pressed || !selected(sys, ctx.ui, ctx.menus, ctx.inventories, i)) continue;
    out[i] = { ...raw, ability1: false, ability1Pressed: false };
    if (!ctx.ui.players[i].wasOpen) continue; // a megnyitás kockájában nincs művelet
    const spot = shardSpot(ctx.players[i], ctx.facings && ctx.facings[i], sys.cfg);
    const env = ctx.env ? { ...ctx.env, players: ctx.players } : null;
    const r = spot ? placeShard(sys, ctx.inventories[i], spot.x, spot.y, env) : { ok: false, reason: 'pos', shard: null };
    events.push(r.ok ? { type: 'place', player: i, shard: r.shard } : { type: 'place-fail', player: i, reason: r.reason });
  }
  return { events, raws: out };
}

export function shardState(sys) {
  return { v: 1, next: sys.next, list: sys.list.map(s => [s.id, s.x, s.y, s.region]) };
}
function parseState(st, max) {
  if (!st || st.v !== 1 || !Number.isSafeInteger(st.next) || st.next < 1 || !Array.isArray(st.list) || st.list.length > max) return null;
  const list = [], seen = new Set();
  for (const e of st.list) {
    if (!Array.isArray(e) || e.length !== 4) return null;
    const [id, x, y, region] = e;
    const m = typeof id === 'string' ? /^s([1-9]\d{0,8})$/.exec(id) : null;
    if (!m || Number(m[1]) >= st.next || seen.has(id) || !coord(x) || !coord(y) || typeof region !== 'string' || !region) return null;
    seen.add(id);
    list.push({ id, x, y, region });
  }
  return list;
}
// ATOMI, csendes. A távolság-szabályt nem ellenőrzi újra (a hangolás nem teheti tönkre a régi mentést).
export function restoreShards(sys, st) {
  const list = parseState(st, sys.cfg.maxShards);
  if (!list) return false;
  sys.list = list;
  sys.next = st.next;
  sys.version++;
  return true;
}
export const SHARD_SECTION = Object.freeze({
  key: 'shd', err: 'shard',
  has: ctx => !!(ctx && ctx.shards),
  cap: ctx => shardState(ctx.shards),
  ok: d => !!parseState(d, SHARD_CONFIG.maxShards),
  put: (ctx, d) => restoreShards(ctx.shards, d),
});
export function registerShardSave(sections) {
  if (!Array.isArray(sections)) return false;
  if (!sections.some(s => s && s.key === SHARD_SECTION.key)) sections.push(SHARD_SECTION);
  return true;
}
