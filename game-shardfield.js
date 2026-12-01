// game-shardfield.js – Szilánk-mező (S083; tiszta logika, DOM nélkül; importja: game-field, game-sorsko, game-shard, game-revive).
// Minden felállított Sorsszilánk egy kis póráz nélküli kör ugyanazzal a FieldSystem-mel (game-field.js).
// Az aktív mező az, amelyikben a PÁR közös értéke s = min(f(A), f(B)) a legnagyobb (egyenlőnél / mindenhol 0-nál a Sorskő).
// A mezők a felállítás szabályai miatt nem fedik egymást; az átfedés általános esete és tesztjei az S084.
// A mezőbe lépő pár checkpointot kap (game-revive setCheckpoint), szilánk-mezőnél 'save' esemény (automata mentés) is jön.
// A szilánk mellett kis craft-állomás van (állomás-TAG, 'use' interakció).
import { sanitizeField, fieldShare, fieldEffectiveL } from './game-field.js';
import { SORSKO_CONFIG } from './game-sorsko.js';
import { shardFoot } from './game-shard.js';
import { setCheckpoint } from './game-revive.js';

export const SHARDFIELD_CONFIG = Object.freeze({
  bandTiles: 6,                             // határsáv (tile); a sugár: SHARD_CONFIG.radiusTiles
  stationTags: Object.freeze(['MUNKAPAD']), // a kis craft-állomás TAG-jei (bővítés: S087)
  stationRange: 72,                         // px a szilánk talpától
  saveCooldown: 10,                         // mp két automata mentés között
  spread: 70,                               // px: visszatéréskor a pár a pont két oldalán áll (REVIVE_CONFIG.spread)
  body: 24,                                 // px: a játékos mérete az érkezési hely ellenőrzéséhez
  safeMargin: 160,                          // px: a mező körül ennyivel nagyobb körben nincs ellenfél-spawn
});

// érkezési pont jelöltek a szilánk lábpontjához képest (először alatta)
const SPOTS = [];
for (const dy of [48, 80, -56, 112, -96, 160, -144]) for (const dx of [0, -64, 64]) SPOTS.push([dx, dy]);

export const SHARDFIELD_TEXTS = {
  hu: { 'save.err.checkpoint': 'Hibás visszatérési pont a mentésben' },
  en: { 'save.err.checkpoint': 'Invalid checkpoint data in save' },
};

const num = v => typeof v === 'number' && Number.isFinite(v);

// home: {id, field (a Sorskő mezője), x, y (a visszatérési pontja)}
export function createShardFields(shards, home, over) {
  const sf = {
    shards, home, cfg: { ...SHARDFIELD_CONFIG, ...(over || {}) }, zones: [], list: null, version: -1,
    saveWait: 0, savePending: false,
  };
  syncShardFields(sf);
  return sf;
}

// A zónák a szilánk-listát követik (felállítás, betöltés). -> újraépült-e
export function syncShardFields(sf) {
  const sys = sf.shards;
  if (sf.version === sys.version && sf.list === sys.list) return false;
  const old = new Map(sf.zones.map(z => [z.id, z]));
  const tile = sys.cfg.tile, radius = sys.cfg.radiusTiles * tile;
  sf.zones = [];
  for (const s of sys.list) {
    const id = s.id;
    const field = sanitizeField({ id, x: s.x, y: s.y, radius, band: sf.cfg.bandTiles * tile });
    // a {field, cfg, t} alak a drawSorskoRing / ringStrength / ringAlpha függvényekhez illik
    if (field) sf.zones.push({ id, shard: s, field, cfg: SORSKO_CONFIG, t: old.has(id) ? old.get(id).t : 0 });
  }
  sf.version = sys.version;
  sf.list = sys.list;
  return true;
}

export function activeField(sf, a, b) {
  let best = sf.home.field, share = fieldShare(best, a, b);
  for (const z of sf.zones) {
    const s = fieldShare(z.field, a, b);
    if (s > share) { best = z.field; share = s; }
  }
  return best;
}
export function activeShare(sf, a, b) { return fieldShare(activeField(sf, a, b), a, b); }

// cfg.L-be köthető függvény (players -> L_eff)
export function shardFieldL(sf, lNormal) {
  return players => {
    const a = players && players[0], b = players && players[1];
    return fieldEffectiveL(activeField(sf, a, b), a, b, lNormal);
  };
}

export function spawnSafeZones(sf, out = []) {
  for (const f of [sf.home.field, ...sf.zones.map(z => z.field)]) out.push({ x: f.x, y: f.y, r: f.radius + sf.cfg.safeMargin });
  return out;
}

// isFree(x, y) -> bool: egy játékos-méretű test elfér-e ott. -> {x,y} | null
export function respawnPoint(sf, shard, isFree) {
  for (const [dx, dy] of SPOTS) {
    const x = shard.x + dx, y = shard.y + dy;
    if (isFree(x - sf.cfg.spread, y) === true && isFree(x + sf.cfg.spread, y) === true) return { x, y };
  }
  return null;
}

// ctx: {players, revival, isFree, alive (mindketten talpon)} -> események:
// {type 'checkpoint', id} és {type 'save', id} (a hívó menti el a játékot)
export function stepShardFields(sf, ctx, dt) {
  const events = [];
  syncShardFields(sf);
  if (num(dt) && dt > 0) {
    for (const z of sf.zones) z.t += dt;
    if (sf.saveWait > 0) sf.saveWait = Math.max(0, sf.saveWait - dt);
  }
  if (!ctx.alive) return events;
  const [a, b] = ctx.players, f = activeField(sf, a, b), rv = ctx.revival;
  if (fieldShare(f, a, b) <= 0) return events; // vadonban a legutóbbi pont marad
  const isHome = f === sf.home.field, id = isHome ? sf.home.id : f.id;
  if (rv.checkpoint.id !== id) {
    const zone = isHome ? null : sf.zones.find(z => z.field === f);
    const p = isHome ? sf.home : respawnPoint(sf, zone.shard, ctx.isFree);
    if (p && setCheckpoint(rv, id, p.x, p.y)) {
      events.push({ type: 'checkpoint', id });
      sf.savePending = !isHome;
    }
  }
  if (sf.savePending && sf.saveWait <= 0 && rv.checkpoint.id === id && !isHome) {
    sf.savePending = false;
    sf.saveWait = sf.cfg.saveCooldown;
    events.push({ type: 'save', id });
  }
  return events;
}

// Betöltés után: ha a checkpoint szilánkja nincs meg, vissza a Sorskőhöz. -> módosult-e
export function reconcileCheckpoint(sf, rv) {
  syncShardFields(sf);
  sf.savePending = false;
  const id = rv.checkpoint.id;
  if (id === sf.home.id || sf.zones.some(z => z.id === id)) return false;
  return setCheckpoint(rv, sf.home.id, sf.home.x, sf.home.y);
}

// Kis craft-állomás: a (p) játékos közelében lévő szilánk TAG-jeit a tags Set-be teszi.
export function shardStationTags(sf, p, tags = new Set()) {
  if (!p || !num(p.x) || !num(p.y)) return tags;
  for (const s of sf.shards.list) {
    const r = shardFoot(s.x, s.y, sf.shards.cfg);
    const dx = Math.max(r.x - p.x, 0, p.x - r.x - r.w), dy = Math.max(r.y - p.y, 0, p.y - r.y - r.h);
    if (Math.hypot(dx, dy) <= sf.cfg.stationRange) for (const t of sf.cfg.stationTags) tags.add(t);
  }
  return tags;
}

// Interakció-forrás (addProvider): a szilánk 'use' célpont (kind 'shard') -> a craft fül nyílik.
export function shardProvider(sf) {
  return (zone, out, cfg) => {
    const m = cfg && cfg.prefilter > 0 ? cfg.prefilter : 96;
    for (const s of sf.shards.list) {
      if (!(s.x >= zone.x - m && s.x <= zone.x + zone.w + m && s.y >= zone.y - m && s.y <= zone.y + zone.h + m)) continue;
      out.push({ key: 'shard:' + s.id, kind: 'shard', ref: s, action: 'use', rect: shardFoot(s.x, s.y, sf.shards.cfg), ax: s.x, ay: s.y - 36 });
    }
    return out;
  };
}

// Mentés: a visszatérési pont. A 'shd' szekció UTÁN kell regisztrálni (a szilánk-azonosítót ellenőrzi).
const parseCp = d => !!d && d.v === 1 && typeof d.id === 'string' && /^(sorsko|s[1-9]\d{0,8})$/.test(d.id)
  && num(d.x) && num(d.y) && Math.abs(d.x) <= 1e8 && Math.abs(d.y) <= 1e8;
export const CHECKPOINT_SECTION = Object.freeze({
  key: 'cp', err: 'checkpoint',
  has: ctx => !!(ctx && ctx.revival),
  cap: ctx => ({ v: 1, id: ctx.revival.checkpoint.id, x: ctx.revival.checkpoint.x, y: ctx.revival.checkpoint.y }),
  ok: parseCp,
  put: (ctx, d) => {
    if (!parseCp(d)) return false;
    if (d.id !== 'sorsko' && !(ctx.shards && ctx.shards.list.some(s => s.id === d.id))) return false;
    return setCheckpoint(ctx.revival, d.id, d.x, d.y);
  },
});
export function registerCheckpointSave(sections) {
  if (!Array.isArray(sections)) return false;
  if (!sections.some(s => s && s.key === CHECKPOINT_SECTION.key)) sections.push(CHECKPOINT_SECTION);
  return true;
}
