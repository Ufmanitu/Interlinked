// S081 tesztek: póráz-rejtvények (sablonok/adat, def-ellenőrzés, DNF + elérhetőség, két helyen álló lapok, ellensúly a valódi póráz-rendszerrel, híd-építés/visszahúzás, mentés, 600 kockás smoke).
import { test, assert, eq } from './test-index.js';
import { createPlayer } from './game-player.js';
import { createTetherSystem, stepTetherSystem } from './tether-system.js';
import { collides } from './game-collision.js';
import * as T from './game-tetherpuzzle.js';
import { TETHER_PUZZLE_SPECS, buildTetherPuzzleDef, tetherPuzzleDefs } from './data-tetherpuzzles.js';

const DT = 1 / 60;
const LBIG = { x: 864, y: 444 };
const body = (x, y) => ({ x, y, w: 24, h: 24 });
const lcg = s => () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
const base = () => ({ id: 'r', switches: [], plates: [], boxes: [], gates: [], doors: [], keys: [] });
const reachDef = (plates, gates, boxes = []) => ({ ...base(), plates, gates, boxes, doors: [{ id: 'd', tx: 0, ty: 0, in: 'g' }] });
const pl = (id, tx, ty, o = {}) => ({ id, tx, ty, ...o });
const spec = id => TETHER_PUZZLE_SPECS.find(s => s.id === id);
const el = (tp, list, id) => tp.pz[list].find(e => e.id === id);
const mkRig = (def, L, p0, p1) => {
  const tp = T.createTetherPuzzle(def, 0, 0), sys = createTetherSystem({ L, k: 0.5 }), players = [createPlayer(0, ...p0), createPlayer(1, ...p1)];
  const step = (inp, tether = sys) => { sys.cfg.walls = T.tetherPuzzleColliders(tp, []); stepTetherSystem(sys, players, inp, DT); return T.stepTetherPuzzle(tp, players, inp, DT, [], tether); };
  return { tp, sys, players, step };
};

test('tetherpuzzle def: a sablonok érvényes, megoldható defet adnak, a hibás spec/def okkal elutasítva', () => {
  const defs = tetherPuzzleDefs();
  eq(defs.length, TETHER_PUZZLE_SPECS.length); eq(new Set(defs.map(d => d.id)).size, defs.length);
  for (const d of defs) { eq(T.validateTetherPuzzleDef(d).error, null, d.id); assert(T.createTetherPuzzle(d, 64, 96), d.id); eq(T.checkTetherReach(d, LBIG).ok, true, d.id); }
  for (const s of [null, {}, { kind: 'toString', id: 'x' }, { kind: 'bridge', id: 'x' }, { kind: 'two-place' }]) eq(buildTetherPuzzleDef(s), null);
  const b = buildTetherPuzzleDef(spec('tp_bridge')), bd = o => ({ ...b, bridges: [{ ...b.bridges[0], ...o }] });
  const cases = [[{ ...b, bridges: 'x' }, 'bridges'], [bd({ dir: 'z' }), 'bridge'], [bd({ in: 'nincs' }), 'bridge'], [bd({ w: 0 }), 'bridge'], [bd({ h: 99 }), 'bridge'],
    [bd({ segTime: -1 }), 'bridge'], [bd({ hold: 'igen' }), 'bridge'], [bd({ id: 'tp_bridge_a' }), 'bdup'], [{ ...b, bridges: [null] }, 'bridge'],
    [{ ...b, plates: [{ ...b.plates[0], tether: 'x' }, b.plates[1]] }, 'tflag'], [{ ...b, doors: [{ id: 'd', tx: -1, ty: 0, in: 'tp_bridge_a' }] }, 'pos'], [null, 'def']];
  for (const [d, err] of cases) { eq(T.validateTetherPuzzleDef(d).error, err); eq(T.createTetherPuzzle(d), null); }
  eq(buildTetherPuzzleDef(spec('tp_two')).bridges, undefined);
});

test('tetherpuzzle DNF és elérhetőség: VAGY/ÉS alternatívák, doboz tehermentesít, túl távoli vagy túl sok lap elutasítva', () => {
  const g = (id, op, ...i) => ({ id, op, in: i });
  const d = { ...base(), switches: [{ id: 's', tx: 0, ty: 1 }], plates: [pl('a', 0, 3), pl('b', 1, 3), pl('c', 2, 3)],
    gates: [g('o', 'or', 'a', 'b'), g('x', 'and', 'o', 'c'), g('l', 'latch', 'x'), g('n', 'not', 'a')], doors: [] };
  eq(JSON.stringify(T.holdAlternatives(d, 'x')), '[["a","c"],["b","c"]]'); eq(JSON.stringify(T.holdAlternatives(d, 'l')), '[["a","c"],["b","c"]]');
  eq(JSON.stringify(T.holdAlternatives(d, 's')), '[[]]'); eq(JSON.stringify(T.holdAlternatives(d, 'n')), '[[]]'); eq(JSON.stringify(T.holdAlternatives(d, 'a')), '[["a"]]');
  const and2 = (a, b) => reachDef([pl('a', ...a), pl('b', ...b)], [g('g', 'and', 'a', 'b')]);
  eq(T.checkTetherReach(and2([2, 3], [13, 3]), LBIG).ok, true);
  const far = T.checkTetherReach(and2([2, 3], [40, 3]), LBIG); eq(far.error, 'reach'); eq(far.id, 'd');
  eq(T.checkTetherReach(and2([2, 3], [40, 3]), 2000).ok, true); eq(T.checkTetherReach(and2([2, 3], [2, 30]), LBIG).error, 'reach');
  const three = (boxes, need) => reachDef([pl('a', 1, 1), pl('b', 3, 1), pl('c', 5, 1, need ? { need } : {})], [g('g', 'and', 'a', 'b', 'c')], boxes);
  eq(T.checkTetherReach(three([]), LBIG).error, 'holds'); eq(T.checkTetherReach(three([pl('bx', 9, 9)]), LBIG).ok, true);
  eq(T.checkTetherReach(three([pl('bx', 9, 9)], 2), LBIG).error, 'holds');
  const orFar = reachDef([pl('a', 1, 1), pl('b', 3, 1), pl('f', 60, 1)], [g('g1', 'and', 'a', 'f'), g('g2', 'and', 'a', 'b'), g('g', 'or', 'g1', 'g2')]);
  eq(T.checkTetherReach(orFar, LBIG).ok, true);
  const cw = (need, extra = []) => reachDef([pl('t', 1, 1, { tether: true, need }), ...extra], [g('g', 'and', 't', ...extra.map(e => e.id), ...(extra.length ? [] : ['t']))].slice(0, 1));
  eq(T.checkTetherReach(cw(2), LBIG).ok, true); eq(T.checkTetherReach(cw(3), LBIG).error, 'holds'); eq(T.checkTetherReach(cw(2, [pl('u', 4, 4)]), LBIG).error, 'holds');
  eq(T.checkTetherReach(and2([2, 3], [3, 3]), NaN).error, 'def'); eq(T.checkTetherReach(null, LBIG).error, 'def');
  const br = T.checkTetherReach({ ...buildTetherPuzzleDef(spec('tp_bridge')), plates: [pl('tp_bridge_a', 2, 2), pl('tp_bridge_b', 2, 40)] }, LBIG); eq(br.error, 'reach'); eq(br.id, 'tp_bridge_bridge');
});

test('tetherpuzzle két helyen álló lapok: csak egyszerre tartva nyílik az ajtó, elengedve zár', () => {
  const tp = T.createTetherPuzzle(buildTetherPuzzleDef(spec('tp_two')), 0, 0), door = () => el(tp, 'doors', 'tp_two_door').open, still = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
  const run = pls => { T.stepTetherPuzzle(tp, pls, still, DT); return door(); };
  eq(run([body(80, 112), body(300, 300)]), false); eq(run([body(300, 300), body(432, 112)]), false);
  eq(run([body(80, 112), body(432, 112)]), true); eq(run([body(80, 112), body(432, 300)]), false);
  eq(T.stepTetherPuzzle(tp, [body(80, 112), body(432, 112)], still, NaN).length, 0); eq(T.stepTetherPuzzle(tp, null, still, DT).length, 0);
});

test('tetherpuzzle ellensúly a valódi póráz-rendszerrel: a lapon kitartó + a pórázon húzó társ nyitja, póráz-információ nélkül vagy kitartás nélkül nem', () => {
  const def = buildTetherPuzzleDef({ kind: 'counterweight', id: 'cw', plate: { tx: 8, ty: 6 }, need: 2, door: { tx: 2, ty: 0, w: 3, h: 1 } });
  const A = [272, 208], B = [272 + 196, 208], open = tp => el(tp, 'doors', 'cw_door').open;
  let r = mkRig(def, { x: 200, y: 160 }, A, B); const brace = [{ x: -1, y: 0 }, { x: 1, y: 0 }];
  for (let f = 0; f < 90; f++) { r.step(brace); if (f >= 10) { assert(open(r.tp) && el(r.tp, 'plates', 'cw_plate').on, 'nyitva f=' + f); assert(r.sys.stretch.x >= 0.98, 'feszes'); } }
  eq(el(r.tp, 'plates', 'cw_plate').need, 2, 'a küszöb visszaállt');
  r = mkRig(def, { x: 200, y: 160 }, A, B);
  for (let f = 0; f < 90; f++) { r.step(brace, null); assert(!open(r.tp), 'info nélkül zárva'); }
  r = mkRig(def, { x: 200, y: 160 }, A, B); const idle = [{ x: 0, y: 0 }, { x: 1, y: 0 }];
  for (let f = 0; f < 90; f++) r.step(idle);
  eq(el(r.tp, 'plates', 'cw_plate').on, false, 'a húzott társ lecsúszik a lapról'); eq(open(r.tp), false);
  r = mkRig(def, { x: 200, y: 160 }, A, B); for (let f = 0; f < 5; f++) r.step([{ x: 0, y: 0 }, { x: 0, y: 0 }]);
  eq(open(r.tp), false, 'laza póráz: egy játékos kevés');
  r = mkRig(def, { x: 200, y: 160 }, A, B); for (let f = 0; f < 90; f++) r.step([{ x: 1, y: 0 }, { x: 1, y: 0 }]);
  eq(open(r.tp), false, 'a lapot elhagyó játékos nem ellensúlyoz');
});

test('tetherpuzzle híd: két lap tartása alatt szakaszonként épül, a szakadék tömör, elengedve visszahúzódik, de nem a rajta álló alól', () => {
  const tp = T.createTetherPuzzle(buildTetherPuzzleDef(spec('tp_bridge')), 0, 0), b = tp.bridges[0], hold = [body(80, 80), body(80, 304)], still = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
  const types = []; let f = 0;
  const run = (pls, n, until) => { for (let i = 0; i < n && !(until && until()); i++, f++) types.push(...T.stepTetherPuzzle(tp, pls, still, DT).map(e => e.type + e.built)); };
  assert(collides(body(176, 176), T.tetherPuzzleColliders(tp)), 'a szakadék tömör'); eq(b.built, 0);
  run(hold, 60); assert(b.built >= 1 && b.built < 6, 'részben épült: ' + b.built); assert(collides(body(300, 176), T.tetherPuzzleColliders(tp)), 'a vége még tömör');
  eq(T.tetherPuzzleVersion(tp) > 0, true);
  run(hold, 400, () => b.built === 6); eq(b.built, 6); eq(types.filter(t => t.startsWith('build')).join(), 'build1,build2,build3,build4,build5,build6');
  assert(!collides(body(176, 176), T.tetherPuzzleColliders(tp)) && !collides(body(340, 176), T.tetherPuzzleColliders(tp)), 'kész híd járható'); eq(T.tetherPuzzleColliders(tp).length, 0);
  run([body(200, 176), body(600, 600)], 400); eq(b.built, 2, 'a rajta álló alól nem húzódik vissza');
  run([body(600, 176), body(600, 600)], 400); eq(b.built, 0); assert(collides(body(176, 176), T.tetherPuzzleColliders(tp)), 'újra szakadék');
  eq(types.filter(t => t.startsWith('retract')).join(), 'retract5,retract4,retract3,retract2,retract1,retract0');
  const nb = { ...buildTetherPuzzleDef(spec('tp_bridge')) }; nb.bridges = [{ ...nb.bridges[0], hold: false }];
  const t2 = T.createTetherPuzzle(nb, 0, 0); for (let i = 0; i < 300; i++) T.stepTetherPuzzle(t2, hold, still, DT);
  for (let i = 0; i < 60; i++) T.stepTetherPuzzle(t2, [body(600, 600), body(600, 700)], still, DT); eq(t2.bridges[0].built, 6, 'hold:false: a híd megmarad');
  const t3 = T.createTetherPuzzle({ ...buildTetherPuzzleDef(spec('tp_bridge')), boxes: [{ id: 'bx', tx: 3, ty: 5 }] }, 0, 0), bx = t3.pz.boxes[0], pusher = body(0, 176);
  for (let i = 0; i < 200; i++) { pusher.x = bx.x - 27; T.stepTetherPuzzle(t3, [pusher, body(600, 600)], [{ x: 1, y: 0 }, { x: 0, y: 0 }], DT); }
  assert(bx.x > 112 && bx.x + 15 <= 160 + 1e-6, 'a doboz a szakadékba nem tolható: ' + bx.x);
});

test('tetherpuzzle mentés: JSON-körút azonos állapotot ad (eltolt origóval is), hibás adat atomikusan elutasítva', () => {
  const def = buildTetherPuzzleDef(spec('tp_bridge')), tp = T.createTetherPuzzle(def, 0, 0), still = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
  for (let i = 0; i < 100; i++) T.stepTetherPuzzle(tp, [body(80, 80), body(80, 304)], still, DT);
  assert(tp.bridges[0].built >= 1); const bag = {}; assert(T.storeTetherPuzzle(tp, bag));
  const q = T.createTetherPuzzle(def, 500, 700); assert(T.loadTetherPuzzle(q, JSON.parse(JSON.stringify(bag))));
  eq(JSON.stringify(T.tetherPuzzleState(q)), JSON.stringify(T.tetherPuzzleState(tp))); eq(q.bridges[0].built, tp.bridges[0].built);
  const before = JSON.stringify(T.tetherPuzzleState(q)), good = T.tetherPuzzleState(tp);
  for (const bad of [null, {}, { ...good, v: 2 }, { ...good, bridges: 'x' }, { ...good, bridges: [['tp_bridge_bridge', -1, 0]] }, { ...good, bridges: [['tp_bridge_bridge', 1, NaN]] }, { ...good, base: { v: 9 } }]) eq(T.restoreTetherPuzzle(q, bad), false);
  eq(JSON.stringify(T.tetherPuzzleState(q)), before); eq(T.loadTetherPuzzle(q, {}), false); eq(T.loadTetherPuzzle(null, bag), false); eq(T.storeTetherPuzzle(tp, null), false);
  assert(T.restoreTetherPuzzle(q, { ...good, bridges: [['ismeretlen', 3, 3]] })); eq(q.bridges[0].built, 0);
  assert(T.restoreTetherPuzzle(q, { ...good, bridges: [['tp_bridge_bridge', 99, 99]] })); eq(q.bridges[0].built, 6);
});

test('tetherpuzzle smoke: 600 kocka két szkriptelt játékossal, póráz + falak + az összes példa-rejtvény; nincs NaN/átfedés, póráz <= L, determinizmus és mentés-körút', () => {
  const L = { x: 200, y: 160 };
  const run = (def, seed) => {
    const rnd = lcg(seed), r = mkRig(def, L, [144, 272], [190, 272]), walls = [{ x: -32, y: -32, w: 544, h: 32 }, { x: -32, y: 352, w: 544, h: 32 }, { x: -32, y: 0, w: 32, h: 352 }, { x: 480, y: 0, w: 32, h: 352 }];
    let inp = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
    for (let f = 0; f < 600; f++) {
      if (f % 25 === 0) inp = [0, 1].map(() => ({ x: Math.floor(rnd() * 3) - 1, y: Math.floor(rnd() * 3) - 1 }));
      r.sys.cfg.walls = T.tetherPuzzleColliders(r.tp, walls.slice());
      stepTetherSystem(r.sys, r.players, inp, DT); T.stepTetherPuzzle(r.tp, r.players, inp, DT, walls, r.sys);
      for (const p of r.players) assert(Number.isFinite(p.x + p.y) && !collides(p, T.tetherPuzzleColliders(r.tp, walls.slice())), def.id + ' átfedés f=' + f);
      for (const b of r.tp.bridges) assert(b.built >= 0 && b.built <= b.segs && Number.isFinite(b.progress), 'híd f=' + f);
      assert(Math.abs(r.players[0].x - r.players[1].x) <= L.x + 1e-6 && Math.abs(r.players[0].y - r.players[1].y) <= L.y + 1e-6, 'póráz f=' + f);
      if (f % 100 === 99) assert(T.restoreTetherPuzzle(r.tp, JSON.parse(JSON.stringify(T.tetherPuzzleState(r.tp)))), 'körút');
    }
    return JSON.stringify([T.tetherPuzzleState(r.tp), r.players.map(p => [p.x, p.y])]);
  };
  for (const d of tetherPuzzleDefs()) for (let s = 1; s <= 8; s++) eq(run(d, s), run(d, s));
});
