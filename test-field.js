import { test, assert } from './test-index.js';
import { createShardSystem, placeShard, shardState, restoreShards, shardColliders, SHARD_SECTION } from './game-shard.js';
import { SHARDFIELD_CONFIG, SHARDFIELD_TEXTS, createShardFields, syncShardFields, activeField, activeShare, shardFieldL, spawnSafeZones, respawnPoint, stepShardFields, reconcileCheckpoint, shardStationTags, shardProvider, CHECKPOINT_SECTION, registerCheckpointSave } from './game-shardfield.js';
import { createRevive } from './game-revive.js';
import { createInventory, addItem } from './game-inventory.js';
import { createItemRegistry } from './data-items.js';
import { createTetherSystem, stepTetherSystem } from './tether-system.js';
import { createPlayer } from './game-player.js';
import { createSplitView, stepSplitView } from './game-splitview.js';
import { drawSorskoRing, ringVisible } from './render-sorsko.js';
import { FIELD_CONFIG, lerp, toL, sanitizeField, setFieldRadius, fieldValue, fieldShare, fieldEffectiveL, fieldL } from './game-field.js';

const close = (a, b, e = 1e-9) => Math.abs(a - b) <= e;
const LN = { x: 864, y: 444 };
const mk = (o = {}) => sanitizeField({ id: 'sorsko', x: 1000, y: 500, radius: 600, ...o });
const P = (dx, dy = 0, f = mk()) => ({ x: f.x + dx, y: f.y + dy });

test('field: létrehozás, alapértékek, hibás definíció', () => {
  const f = mk();
  assert(f && f.band === 256 && f.inner === 344 && f.radius === 600, 'sáv 8 tile = 256 px');
  assert(f.L.x === 1200 && f.L.y === 1200 && f.autoL, 'alap L_falu = átmérő');
  assert(FIELD_CONFIG.bandTiles === 8 && FIELD_CONFIG.tile === 32);
  for (const bad of [null, undefined, 5, 'x', {}, { x: 1, y: 1 }, { x: 1, y: 1, radius: 0 }, { x: 1, y: 1, radius: -3 }, { x: NaN, y: 1, radius: 5 }, { x: 1, y: Infinity, radius: 5 }, { x: 1, y: 1, radius: 1e12 }]) {
    assert(sanitizeField(bad) === null, 'hibás -> null');
  }
  const g = mk({ L: { x: 700, y: 500 }, band: 64 });
  assert(g.L.x === 700 && g.L.y === 500 && !g.autoL && g.band === 64 && g.inner === 536);
  assert(mk({ L: -4 }).autoL && mk({ L: NaN }).autoL, 'hibás L -> alap');
  assert(mk({ band: -5 }).band === 256, 'hibás sáv -> alap');
});

test('field: f(p) belül 1, kívül 0, sávban lineáris', () => {
  const f = mk();
  assert(fieldValue(f, P(0, 0)) === 1);
  assert(fieldValue(f, P(344)) === 1, 'a sáv kezdete = 1');
  assert(fieldValue(f, P(600)) === 0, 'a határ = 0');
  assert(fieldValue(f, P(5000)) === 0);
  assert(close(fieldValue(f, P(344 + 128)), 0.5), 'sáv fele = 0,5');
  assert(close(fieldValue(f, P(344 + 64)), 0.75));
  assert(close(fieldValue(f, P(0, 472)), 0.5), 'y irányban ugyanaz (kör)');
  const d = 472 / Math.SQRT2;
  assert(close(fieldValue(f, P(d, d)), 0.5, 1e-9), 'átlósan is kör alakú');
});

test('field: f monoton, folytonos, szimmetrikus', () => {
  const f = mk();
  let prev = 2, maxStep = 0, last = null;
  for (let d = 0; d <= 800; d += 0.5) {
    const v = fieldValue(f, P(d));
    assert(v >= 0 && v <= 1 && v <= prev + 1e-12, 'nem növekvő, 0..1');
    if (last !== null) maxStep = Math.max(maxStep, Math.abs(v - last));
    prev = v; last = v;
  }
  assert(maxStep <= 0.5 / 256 + 1e-9, 'folytonos: lépésenként <= 0,5/sáv');
  for (const a of [0, 0.7, 1.9, 3.3, 5]) {
    assert(close(fieldValue(f, P(450 * Math.cos(a), 450 * Math.sin(a))), fieldValue(f, P(450))), 'körszimmetria');
  }
});

test('field: sáv = 0 (éles határ) és sáv > sugár (szorítás)', () => {
  const h = mk({ band: 0 });
  assert(h.inner === 600 && fieldValue(h, P(600)) === 1 && fieldValue(h, P(600.01)) === 0);
  const w = mk({ band: 99999 });
  assert(w.band === 600 && w.inner === 0);
  assert(fieldValue(w, P(0)) === 1 && close(fieldValue(w, P(300)), 0.5) && fieldValue(w, P(600)) === 0);
});

test('field: hibás pont -> f = 0, nincs kivétel', () => {
  const f = mk();
  for (const p of [null, undefined, {}, { x: NaN, y: 0 }, { x: 0, y: Infinity }, 'a', 7, { x: '1', y: 2 }]) {
    assert(fieldValue(f, p) === 0, 'hibás pont');
  }
  assert(fieldValue(null, { x: 0, y: 0 }) === 0 && fieldValue(undefined, P(0)) === 0);
});

test('field: s = min(f(A), f(B))', () => {
  const f = mk();
  assert(fieldShare(f, P(0), P(100)) === 1, 'mindkettő bent');
  assert(fieldShare(f, P(0), P(700)) === 0, 'az egyik kívül');
  assert(close(fieldShare(f, P(0), P(344 + 128)), 0.5), 'az egyik a sáv felén');
  assert(close(fieldShare(f, P(344 + 64), P(344 + 192)), 0.25), 'a kisebb számít');
  assert(fieldShare(f, P(0), P(344 + 128)) === fieldShare(f, P(344 + 128), P(0)), 'A/B csere');
  assert(fieldShare(f, P(0), null) === 0, 'hibás társ -> 0');
});

test('field: L_eff = lerp(L_normal, L_falu, s) tengelyenként', () => {
  const f = mk({ L: { x: 1200, y: 800 } });
  let L = fieldEffectiveL(f, P(0), P(10), LN);
  assert(L.x === 1200 && L.y === 800, 'bent: L_falu');
  L = fieldEffectiveL(f, P(0), P(900), LN);
  assert(L.x === 864 && L.y === 444, 'kint: L_normal');
  L = fieldEffectiveL(f, P(0), P(344 + 128), LN);
  assert(close(L.x, 864 + (1200 - 864) * 0.5) && close(L.y, 444 + (800 - 444) * 0.5), 'félúton');
  assert(close(lerp(10, 20, 0.25), 12.5));
  L = fieldEffectiveL(f, P(0), P(344 + 128), 700);
  assert(close(L.x, 950) && close(L.y, 750), 'skalár L_normal');
});

test('field: L_normal bemenetek (szám, {x,y}, függvény, hibás)', () => {
  assert(toL(5).x === 5 && toL(5).y === 5);
  assert(toL({ x: 3, y: 4 }).y === 4);
  assert(toL(() => ({ x: 7, y: 8 })).x === 7);
  assert(toL(() => { throw new Error('x'); }) === null);
  for (const bad of [0, -1, NaN, null, undefined, {}, { x: 1 }, { x: 0, y: 1 }, 'a']) assert(toL(bad) === null, 'hibás L');
  const f = mk();
  assert(fieldEffectiveL(f, P(0), P(0), NaN) === null && fieldEffectiveL(f, P(0), P(0), null) === null);
  const L = fieldEffectiveL(null, P(0), P(0), LN);
  assert(L.x === 864 && L.y === 444, 'nincs mező -> L_normal');
  const out = fieldEffectiveL(f, P(0), P(900), LN);
  out.x = 1; assert(LN.x === 864, 'a bemenet érintetlen');
});

test('field: fieldL a cfg.L formátumában (players -> {x,y})', () => {
  const f = mk();
  const fn = fieldL(f, () => LN);
  const A = P(0), B = P(344 + 128);
  const L = fn([A, B]);
  assert(close(L.x, lerp(864, 1200, 0.5)) && close(L.y, lerp(444, 1200, 0.5)));
  const far = fn([A, P(5000)]);
  assert(far.x === 864 && far.y === 444);
  assert(fn(null).x === 864 && fn([]).y === 444 && fn([A]).x === 864, 'hibás players -> L_normal');
  assert(fieldL(f, NaN)([A, B]) === null, 'hibás L_normal -> null (a hívó dönt)');
  const live = { v: LN };
  const g = fieldL(f, () => live.v);
  assert(g([A, P(5000)]).x === 864); live.v = { x: 500, y: 300 };
  assert(g([A, P(5000)]).x === 500, 'élő L_normal követése');
});

test('field: setFieldRadius (fejlesztés)', () => {
  const f = mk();
  assert(setFieldRadius(f, 800) && f.radius === 800 && f.inner === 544 && f.L.x === 1600, 'automatikus L követ');
  const g = mk({ L: { x: 900, y: 900 } });
  assert(setFieldRadius(g, 800) && g.L.x === 900, 'megadott L marad');
  assert(!setFieldRadius(f, 0) && !setFieldRadius(f, NaN) && !setFieldRadius(null, 5) && f.radius === 800);
  assert(setFieldRadius(f, 100) && f.band === 100 && f.inner === 0, 'kis sugár: sáv szorul');
  assert(fieldValue(f, P(0, 0, f)) === 1);
});

test('field: fuzz, L_eff mindig a két L között, nincs NaN', () => {
  let s = 12026;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 3000; i++) {
    const r = 50 + rnd() * 2000, band = rnd() < 0.2 ? 0 : rnd() * 600;
    const f = sanitizeField({ x: rnd() * 1e4 - 5e3, y: rnd() * 1e4 - 5e3, radius: r, band, L: rnd() < 0.5 ? undefined : { x: 100 + rnd() * 3000, y: 100 + rnd() * 3000 } });
    const ln = { x: 100 + rnd() * 2000, y: 100 + rnd() * 2000 };
    const A = { x: f.x + (rnd() - 0.5) * 6000, y: f.y + (rnd() - 0.5) * 6000 };
    const B = { x: f.x + (rnd() - 0.5) * 6000, y: f.y + (rnd() - 0.5) * 6000 };
    const L = fieldEffectiveL(f, A, B, ln);
    const s2 = fieldShare(f, A, B);
    assert(s2 >= 0 && s2 <= 1 && Number.isFinite(L.x) && Number.isFinite(L.y), 'véges');
    assert(L.x >= Math.min(ln.x, f.L.x) - 1e-9 && L.x <= Math.max(ln.x, f.L.x) + 1e-9, 'x a két L között');
    assert(L.y >= Math.min(ln.y, f.L.y) - 1e-9 && L.y <= Math.max(ln.y, f.L.y) + 1e-9, 'y a két L között');
    const L2 = fieldEffectiveL(f, B, A, ln);
    assert(L2.x === L.x && L2.y === L.y, 'A/B szimmetria');
  }
});

test('field: sétáló pár: L_eff folytonos, kint L_normal, bent L_falu', () => {
  const f = mk();
  let prev = null, maxJump = 0;
  for (let i = 0; i <= 2400; i++) {
    const x = f.x - 700 + i * 0.5;
    const L = fieldEffectiveL(f, { x, y: f.y }, { x: x + 40, y: f.y }, LN);
    if (prev) maxJump = Math.max(maxJump, Math.abs(L.x - prev.x));
    prev = L;
    if (i === 0) assert(L.x === 864, 'kint');
    if (Math.abs(x - f.x) < 100) assert(L.x === 1200, 'bent');
  }
  assert(maxJump < 2, 'nincs ugrás az átmenetnél: ' + maxJump);
});

// --- S083: szilánk-mező (game-shardfield.js) ---
const ENV = { regionAt: () => 'r', solidAt: () => false, walls: [], players: [], keepOut: [], inInstance: false };
const SX = 5000, SY = 1000, R = 17 * 32;
function rig(spots = [[SX, SY]]) {
  const shards = createShardSystem(), inv = createInventory(createItemRegistry(), 8);
  const home = { id: 'sorsko', field: sanitizeField({ id: 'sorsko', x: 0, y: 0, radius: 640 }), x: 0, y: 0 };
  const sf = createShardFields(shards, home);
  for (const [x, y] of spots) { addItem(inv, 'shard', 1); assert(placeShard(shards, inv, x, y, ENV).ok, 'felállítás'); }
  syncShardFields(sf);
  return { shards, sf, rv: createRevive({ checkpoint: { id: 'sorsko', x: 0, y: 0 } }) };
}
const pair = (x, y, d = 60) => [{ x: x - d / 2, y }, { x: x + d / 2, y }];
const step = (r, players, dt = 1 / 60, o = {}) => stepShardFields(r.sf, { players, revival: r.rv, isFree: () => true, alive: true, ...o }, dt);

test('shardfield: zóna = kis kör 15–20 tile sugárral a FieldSystemben; követi a listát', () => {
  const r = rig([]);
  assert(r.sf.zones.length === 0);
  const inv = createInventory(createItemRegistry(), 4); addItem(inv, 'shard', 1); placeShard(r.shards, inv, SX, SY, ENV);
  assert(syncShardFields(r.sf) === true && syncShardFields(r.sf) === false);
  const f = r.sf.zones[0].field;
  assert(f.radius === R && R >= 15 * 32 && R <= 20 * 32 && f.band === SHARDFIELD_CONFIG.bandTiles * 32 && f.L.x === 2 * R && f.x === SX && f.y === SY);
  assert(restoreShards(r.shards, { v: 1, next: 1, list: [] })); syncShardFields(r.sf);
  assert(r.sf.zones.length === 0, 'betöltés után is követi');
});
test('shardfield: L_eff a zónában = átmérő, kint L_normal, egy játékos kint = L_normal; Sorskő marad', () => {
  const r = rig(), L = shardFieldL(r.sf, () => LN);
  assert(L(pair(SX, SY)).x === 2 * R && L(pair(SX, SY)).y === 2 * R, 'bent');
  assert(L(pair(3000, 3000)).x === LN.x && L(pair(3000, 3000)).y === LN.y, 'vadon');
  assert(L([{ x: SX, y: SY }, { x: SX + 900, y: SY }]).y === LN.y, 'a társ kint');
  assert(L(pair(0, 0)).x === 1280 && activeField(r.sf, ...pair(0, 0)) === r.sf.home.field, 'Sorskő');
  assert(activeField(r.sf, ...pair(SX, SY)).id === 's1' && activeShare(r.sf, ...pair(SX, SY)) === 1 && activeShare(r.sf, ...pair(3000, 3000)) === 0);
  const band = activeShare(r.sf, ...pair(SX, SY + R - 96, 0));
  assert(close(band, 0.5), 'sáv közepe: ' + band);
  const z = spawnSafeZones(r.sf);
  assert(z.length === 2 && z[1].x === SX && z[1].r === R + SHARDFIELD_CONFIG.safeMargin, 'spawn-tiltás');
});
test('shardfield: checkpoint a mezőbe lépő párnak, automata mentés várakozási idővel', () => {
  const r = rig([[SX, SY], [SX + 3000, SY]]);
  assert(step(r, pair(0, 0)).length === 0, 'a Sorskő már a pont');
  assert(step(r, [{ x: SX, y: SY }, { x: SX + 900, y: SY }]).length === 0, 'egyedül nem');
  assert(step(r, pair(SX, SY), 1 / 60, { alive: false }).length === 0, 'elesett párnál nem');
  let ev = step(r, pair(SX, SY));
  assert(ev.map(e => e.type + ':' + e.id).join() === 'checkpoint:s1,save:s1', JSON.stringify(ev));
  assert(r.rv.checkpoint.id === 's1' && r.rv.checkpoint.x === SX && r.rv.checkpoint.y === SY + 48);
  assert(step(r, pair(SX, SY)).length === 0, 'nem ismétlődik');
  assert(step(r, pair(3000, 3000)).length === 0 && r.rv.checkpoint.id === 's1', 'vadonban marad');
  ev = step(r, pair(SX + 3000, SY));
  assert(ev.length === 1 && ev[0].id === 's2', 'a mentés várakozik');
  let saves = 0;
  for (let i = 0; i < 660; i++) saves += step(r, pair(SX + 3000, SY)).filter(e => e.type === 'save').length;
  assert(saves === 1, 'a várakozás után egyszer: ' + saves);
  ev = step(r, pair(0, 0));
  assert(ev.length === 1 && ev[0].id === 'sorsko' && r.rv.checkpoint.x === 0, 'vissza a Sorskőhöz, mentés nélkül');
});
test('shardfield: érkezési pont – foglalt helynél másik jelölt, ha nincs, a régi pont marad', () => {
  const r = rig(), s = r.shards.list[0];
  const p = respawnPoint(r.sf, s, (x, y) => y < SY);
  assert(p && p.y < SY, 'a szilánk fölött');
  assert(respawnPoint(r.sf, s, () => false) === null);
  assert(respawnPoint(r.sf, s, (x, y) => !(x > SX && y > SY)).y < SY, 'a jobb oldali helyet is ellenőrzi');
  assert(step(r, pair(SX, SY), 1, { isFree: () => false }).length === 0 && r.rv.checkpoint.id === 'sorsko');
  assert(step(r, pair(SX, SY)).length === 2, 'később sikerül');
});
test('shardfield: kis craft-állomás – TAG a szilánk mellett, interakció-forrás', () => {
  const r = rig();
  assert(shardStationTags(r.sf, { x: SX, y: SY + 60 }).has('MUNKAPAD'));
  assert(shardStationTags(r.sf, { x: SX, y: SY + 90 }).size === 0 && shardStationTags(r.sf, null).size === 0);
  const keep = shardStationTags(r.sf, { x: 0, y: 0 }, new Set(['KEMENCE']));
  assert(keep.size === 1 && keep.has('KEMENCE'));
  const out = shardProvider(r.sf)({ x: SX - 10, y: SY, w: 20, h: 20 }, [], {});
  assert(out.length === 1 && out[0].kind === 'shard' && out[0].action === 'use' && out[0].key === 'shard:s1' && out[0].rect.w === 32);
  assert(shardProvider(r.sf)({ x: 0, y: 0, w: 10, h: 10 }, [], {}).length === 0);
});
test('shardfield: mentés – checkpoint-szekció, atomi, egyeztetés, HU/EN, gyűrű-rajz', () => {
  const r = rig(); step(r, pair(SX, SY));
  const ctx = { shards: r.shards, revival: r.rv };
  const d = JSON.parse(JSON.stringify(CHECKPOINT_SECTION.cap(ctx))), sd = JSON.parse(JSON.stringify(shardState(r.shards)));
  const n = { shards: createShardSystem(), revival: createRevive({ checkpoint: { id: 'sorsko', x: 0, y: 0 } }) };
  assert(CHECKPOINT_SECTION.put(n, d) === false && n.revival.checkpoint.id === 'sorsko', 'szilánk nélkül nem');
  assert(SHARD_SECTION.put(n, sd) && CHECKPOINT_SECTION.put(n, d) && n.revival.checkpoint.id === 's1' && n.revival.checkpoint.y === d.y);
  for (const bad of [null, {}, { ...d, v: 2 }, { ...d, id: 'x' }, { ...d, id: 's9' }, { ...d, x: NaN }, { ...d, y: 1e12 }]) assert(CHECKPOINT_SECTION.put(n, bad) === false && n.revival.checkpoint.id === 's1', JSON.stringify(bad));
  assert(CHECKPOINT_SECTION.has(ctx) && !CHECKPOINT_SECTION.has({}));
  const sec = []; registerCheckpointSave(sec); registerCheckpointSave(sec); assert(sec.length === 1);
  assert(reconcileCheckpoint(r.sf, r.rv) === false);
  restoreShards(r.shards, { v: 1, next: 2, list: [] });
  assert(reconcileCheckpoint(r.sf, r.rv) === true && r.rv.checkpoint.id === 'sorsko' && r.sf.savePending === false);
  for (const l of ['hu', 'en']) assert(SHARDFIELD_TEXTS[l]['save.err.checkpoint']);
  const z = rig().sf.zones[0], ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => {}) });
  assert(ringVisible(z, SX - 480, SY - 270 - R, 960, 540) && drawSorskoRing(ctx2d, z, 0.5, SX - 480, SY - 270 - R, 960, 540) === true);
});
test('shardfield: 600 kocka két játékossal – póráz a zónában/kint, osztott kép, nincs NaN, determinizmus', () => {
  const run = () => {
    const r = rig(), P = [createPlayer(0, SX - 40, SY + 60), createPlayer(1, SX + 40, SY + 60)];
    const walls = shardColliders(r.shards), sys = createTetherSystem({ walls, L: shardFieldL(r.sf, () => LN), k: 0.5 });
    const split = createSplitView(P);
    let wide = false, split2 = false;
    for (let f = 0; f < 600; f++) {
      const d = f < 150 ? 1 : f < 300 ? 0 : -1;
      const before = Math.abs(P[0].y - P[1].y), lb = sys.cfg.L(P);
      stepTetherSystem(sys, P, [{ x: 0, y: -d }, { x: 0, y: d }], 1 / 60);
      stepShardFields(r.sf, { players: P, revival: r.rv, isFree: () => true, alive: true }, 1 / 60);
      stepSplitView(split, P, 1 / 60, undefined, LN, activeShare(r.sf, ...P) <= 0);
      for (const p of P) assert(Number.isFinite(p.x) && Number.isFinite(p.y), 'NaN');
      const dy = Math.abs(P[0].y - P[1].y);
      assert(dy <= Math.max(lb.y, sys.L.y, before) + 1e-6, 'táv > L_eff @' + f + ' ' + dy);
      if (dy > LN.y + 20) { wide = true; if (!split.merge.on) split2 = true; }
    }
    assert(wide && split2, 'a zónában L_normal-nál messzebb, osztott képpel');
    assert(r.rv.checkpoint.id === 's1');
    return JSON.stringify(P.map(p => [p.x, p.y]));
  };
  assert(run() === run(), 'determinisztikus');
});
