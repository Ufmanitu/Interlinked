// S084: több mező (átfedő mezők, két játékos különböző mezőben).
import { test, assert } from './test-index.js';
import { FIELD_CONFIG, lerp, sanitizeField, setFieldRadius, fieldShare, bestField, multiFieldEffectiveL } from './game-field.js';
import { createShardSystem, placeShard, shardColliders } from './game-shard.js';
import { createShardFields, syncShardFields, activeField, activeShare, shardFieldL, stepShardFields } from './game-shardfield.js';
import { createRevive } from './game-revive.js';
import { createInventory, addItem } from './game-inventory.js';
import { createItemRegistry } from './data-items.js';
import { createTetherSystem, stepTetherSystem } from './tether-system.js';
import { createPlayer } from './game-player.js';
import { createSplitView, stepSplitView } from './game-splitview.js';

const LN = { x: 864, y: 444 };
const close = (a, b, e = 1e-9) => Math.abs(a - b) <= e;
const F = (id, x, radius, o = {}) => sanitizeField({ id, x, y: 0, radius, band: 200, ...o });
const at = (x, y = 0) => ({ x, y });
const rnd0 = seed => { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); };

test('multifield: két játékos különböző mezőben -> s = 0, L_normal, tartalék mező', () => {
  const a = F('a', 0, 600), b = F('b', 3000, 500), home = F('h', -9000, 400);
  const r = bestField([a, b], at(0), at(3000), home);
  assert(r.field === home && r.share === 0);
  assert(bestField([a, b], at(0), at(3000)).field === null);
  const L = multiFieldEffectiveL([a, b], at(0), at(3000), LN);
  assert(L.x === LN.x && L.y === LN.y);
});

test('multifield: átfedés, de egyik mező sem tartalmazza mindkettőt -> nincs egyesítés', () => {
  const a = F('a', 0, 600), b = F('b', 900, 600), A = at(-200), B = at(1100);
  assert(fieldShare(a, A, A) === 1 && fieldShare(b, B, B) === 1);
  assert(bestField([a, b], A, B).share === 0);
  assert(multiFieldEffectiveL([a, b], A, B, LN).x === LN.x);
});

test('multifield: k* = argmax s_k, a saját d_k-jával és s_k-jával; sorrendfüggetlen', () => {
  const a = F('a', 0, 600), b = F('b', 600, 500), A = at(450), B = at(480);
  const sa = fieldShare(a, A, B), sb = fieldShare(b, A, B);
  assert(close(sa, 0.6) && sb === 1, sa + ' ' + sb);
  for (const list of [[a, b], [b, a]]) {
    const r = bestField(list, A, B);
    assert(r.field === b && r.share === 1);
    assert(multiFieldEffectiveL(list, A, B, LN).x === 1000);
  }
  const C = at(250), D = at(270);
  const r = bestField([a, b], C, D);
  assert(r.field === a && r.share === 1);
});

test('multifield: a nagyobb s nyer akkor is, ha a mező kisebb (GDD 5.3)', () => {
  const big = F('big', 0, 1200), small = F('small', 1100, 500), A = at(1090), B = at(1110);
  const r = bestField([big, small], A, B);
  assert(r.field === small && r.share === 1 && fieldShare(big, A, B) > 0);
  const L = multiFieldEffectiveL([big, small], A, B, LN);
  assert(L.x === 1000 && L.y === 1000);
});

test('multifield: egyenlő s -> a nagyobb mező, azonos méretnél a korábbi', () => {
  const small = F('s', 0, 500), big = F('b', 100, 900);
  for (const list of [[small, big], [big, small]]) assert(bestField(list, at(0), at(50)).field === big);
  const p = F('p', 0, 600), q = F('q', 0, 600);
  assert(bestField([p, q], at(0), at(10)).field === p && bestField([q, p], at(0), at(10)).field === q);
  const near = F('n', 0, 600, { L: { x: 3000, y: 3000 } });
  const half = bestField([p, near], at(500), at(500));
  assert(half.field === near && close(half.share, 0.5), 'sávban is a nagyobb L');
  assert(FIELD_CONFIG.tieEps > 0 && FIELD_CONFIG.tieEps < 1e-6);
});

test('multifield: hibás bemenet nem dob', () => {
  const a = F('a', 0, 600);
  for (const bad of [null, undefined, 5, 'x', {}]) assert(bestField(bad, at(0), at(0), a).field === a);
  assert(bestField([null, undefined, {}, a], at(0), at(0)).field === a);
  assert(bestField([a], null, at(0)).share === 0);
  assert(multiFieldEffectiveL([a], at(0), at(0), NaN) === null);
  assert(multiFieldEffectiveL([], at(0), at(0), LN).y === LN.y);
});

test('multifield: fuzz – share = max s_k, L a győztes lerp-je, A/B szimmetria', () => {
  const rnd = rnd0(84);
  for (let i = 0; i < 3000; i++) {
    const list = [];
    for (let k = 0; k < 1 + Math.floor(rnd() * 5); k++) list.push(F('f' + k, rnd() * 2000, 100 + rnd() * 1200));
    const A = at(rnd() * 2400 - 200, rnd() * 800 - 400), B = at(rnd() * 2400 - 200, rnd() * 800 - 400);
    const r = bestField(list, A, B), max = Math.max(...list.map(f => fieldShare(f, A, B)));
    assert(close(r.share, max, 2e-9), 'argmax');
    const L = multiFieldEffectiveL(list, A, B, LN);
    const want = r.field ? lerp(LN.x, r.field.L.x, r.share) : LN.x;
    assert(close(L.x, want) && Number.isFinite(L.y), 'L_eff');
    assert(bestField(list, B, A).field === r.field, 'szimmetria');
  }
});

const ENV = { regionAt: () => 'r', solidAt: () => false, walls: [], players: [], keepOut: [], inInstance: false };
// Fejlesztett Sorskő (r 1280), amely részben lefedi az s1 szilánk-mezőt (közép 1500, r 544)
function rig(homeR = 640) {
  const shards = createShardSystem(), inv = createInventory(createItemRegistry(), 4);
  const home = { id: 'sorsko', field: sanitizeField({ id: 'sorsko', x: 0, y: 0, radius: 640 }), x: 0, y: 0 };
  addItem(inv, 'shard', 1);
  assert(placeShard(shards, inv, 1500, 0, ENV).ok, 'felállítás');
  const sf = createShardFields(shards, home);
  syncShardFields(sf);
  assert(setFieldRadius(home.field, homeR));
  return { shards, sf, home, rv: createRevive({ checkpoint: { id: 'sorsko', x: 0, y: 0 } }) };
}
const step = (r, players, dt = 1 / 60) => stepShardFields(r.sf, { players, revival: r.rv, isFree: () => true, alive: true }, dt);

test('multifield: Sorskő és szilánk-mező külön-külön a pár egy-egy tagjával -> póráz aktív, nincs checkpoint', () => {
  const r = rig(), P = [at(0), at(1500)];
  assert(activeShare(r.sf, ...P) === 0 && activeField(r.sf, ...P) === r.home.field);
  assert(shardFieldL(r.sf, () => LN)(P).x === LN.x);
  assert(step(r, P).length === 0 && r.rv.checkpoint.id === 'sorsko');
});

test('multifield: Sorskő-fejlesztés utáni átfedés – a jobb közös mező és a checkpoint', () => {
  const r = rig(1280), z = r.sf.zones[0].field;
  const both = [at(1020), at(1040)];
  assert(fieldShare(r.home.field, ...both) > 0 && fieldShare(z, ...both) > 0);
  const deep = [at(990), at(1000)];
  assert(activeField(r.sf, ...deep) === r.home.field, 'a Sorskő mélyén a Sorskő');
  const inShard = [at(1350), at(1360)];
  assert(activeField(r.sf, ...inShard) === z && activeShare(r.sf, ...inShard) === 1);
  assert(shardFieldL(r.sf, () => LN)(inShard).x === z.L.x);
  assert(step(r, inShard).some(e => e.type === 'checkpoint' && e.id === 's1'));
  step(r, [at(0), at(20)]);
  assert(r.rv.checkpoint.id === 'sorsko');
  setFieldRadius(r.home.field, 2400);
  assert(activeField(r.sf, ...inShard) === r.home.field, 'mindkettő s = 1 -> a nagyobb');
});

test('multifield: határon ingázó pár – az automata mentés a várakozási időn belül nem ismétlődik', () => {
  const r = rig(1280);
  let saves = 0;
  for (let i = 0; i < 540; i++) {
    const x = i % 2 ? 1000 : 1350;
    saves += step(r, [at(x), at(x + 10)]).filter(e => e.type === 'save').length;
  }
  assert(saves === 1, 'mentések: ' + saves);
});

test('multifield: 600+600 kocka átfedő mezőkön – póráz-invariáns L váltáskor, nincs NaN, determinizmus', () => {
  const run = () => {
    const r = rig(1280), P = [createPlayer(0, 700, 120), createPlayer(1, 760, 120)];
    const sys = createTetherSystem({ walls: shardColliders(r.shards), L: shardFieldL(r.sf, () => LN), k: 0.5 });
    const split = createSplitView(P), rnd = rnd0(8400), seen = new Set();
    let inp = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
    for (let f = 0; f < 1200; f++) {
      if (f % 45 === 0) inp = [0, 1].map(() => ({ x: Math.floor(rnd() * 3) - 1, y: Math.floor(rnd() * 3) - 1 }));
      const cur = f < 300 ? [{ x: 1, y: 0 }, { x: 1, y: 0 }] : f < 600 ? [{ x: -1, y: 0 }, { x: 1, y: 0 }] : inp;
      const dx = Math.abs(P[0].x - P[1].x), dy = Math.abs(P[0].y - P[1].y), L = sys.cfg.L(P);
      stepTetherSystem(sys, P, cur, 1 / 60);
      step(r, P);
      stepSplitView(split, P, 1 / 60, undefined, LN, activeShare(r.sf, ...P) <= 0);
      for (const p of P) assert(Number.isFinite(p.x) && Number.isFinite(p.y), 'NaN');
      assert(Math.abs(P[0].x - P[1].x) <= Math.max(L.x, dx) + 1e-6, 'x @' + f);
      assert(Math.abs(P[0].y - P[1].y) <= Math.max(L.y, dy) + 1e-6, 'y @' + f);
      if (activeShare(r.sf, ...P) > 0) seen.add(activeField(r.sf, ...P).id);
    }
    assert(seen.has('sorsko') && seen.has('s1'), 'mindkét mező aktív volt: ' + [...seen]);
    return JSON.stringify(P.map(p => [p.x, p.y]));
  };
  assert(run() === run(), 'determinisztikus');
});
