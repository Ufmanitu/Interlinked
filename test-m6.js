// S090 – M6 playteszt (automata): instance-belépés/kilépés, rejtvények, szilánk-építés, Sorsugrás, a póráz-feszültség megmarad-e.
// Valódi modulokkal, szkriptelt játékosokkal; a felhasználó nem játszik (S185-ig csak feltölt).
import { test, assert, eq } from './test-index.js';
import { createPlayer } from './game-player.js';
import { createTetherSystem, stepTetherSystem } from './tether-system.js';
import { collides } from './game-collision.js';
import { MACRO_MAP } from './data-macro.js';
import { loadMacroMap } from './world-macro.js';
import { createInteractSystem, addProvider, onInteract, stepInteraction } from './game-interact.js';
import { createGameClock } from './game-clock.js';
import { SECTIONS, captureSave, applySave } from './game-save.js';
import { SORSKO_CONFIG, createSorsko } from './game-sorsko.js';
import { sanitizeField, fieldValue } from './game-field.js';
import * as I from './game-instance.js';
import * as P from './game-puzzle.js';
import * as TP from './game-tetherpuzzle.js';
import { dungeonPuzzleDef } from './data-puzzles.js';
import { TETHER_PUZZLE_SPECS, buildTetherPuzzleDef } from './data-tetherpuzzles.js';
import { dungeonSolve } from './world-dungeon.js';
import { createInventory, addItem, countItem } from './game-inventory.js';
import { createItemRegistry } from './data-items.js';
import { createRecipeRegistry, getRecipe, craft } from './game-crafting.js';
import { RECIPE_DEFS } from './data-recipes.js';
import { createShardSystem, canPlaceShard, placeShard, registerShardSave } from './game-shard.js';
import { createShardFields, syncShardFields, activeField, activeShare, shardFieldL, stepShardFields, registerCheckpointSave } from './game-shardfield.js';
import { createRevive } from './game-revive.js';
import { createFastTravel, fastTravelStatus, ftRequest, ftRespond, onFastTravel, ftCancel, fieldList } from './game-fasttravel.js';
import { createLeap, connectLeap, stepLeap, leapGate, openField, registerLeapSave } from './game-leap.js';

const DT = 1 / 60, LN = { x: 864, y: 444 }, IREG = createItemRegistry(), RREG = createRecipeRegistry(RECIPE_DEFS, IREG);
const lcg = s => () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
const mm = loadMacroMap(MACRO_MAP), EN = mm.entrances[0];
const ENV = (o = {}) => ({ regionAt: tx => 'r' + Math.floor(tx / 90), solidAt: () => false, walls: [], players: [], keepOut: [], inInstance: false, ...o });
const steer = (p, x, y) => { const dx = x - p.x, dy = y - p.y, d = Math.hypot(dx, dy); return d < 5 ? { x: 0, y: 0 } : { x: dx / d, y: dy / d }; };
const dist = (a, b) => ({ x: Math.abs(a.x - b.x), y: Math.abs(a.y - b.y) });
const finite = ps => ps.every(p => [p.x, p.y, p.vx, p.vy].every(Number.isFinite));

// ---- 1. Instance-belépés/kilépés (bánya + dungeon): valódi interakció-rendszer, páros átlépés, póráz bent, mentés bent ----
function instanceRun(target, entrance) {
  const ins = I.createInstanceManager(), ps = [createPlayer(0, 0, 0), createPlayer(1, 0, 0)], sys = createInteractSystem(), R = I.entranceRect(entrance); let last = null;
  addProvider(sys, I.instanceProvider(ins, [entrance]));
  onInteract(sys, ev => { last = I.handleInstanceEvent(ins, ps, ev, { entrances: [entrance] }); });
  const press = i => ps.map((_, j) => ({ x: 0, y: 0, interactPressed: j === i })), idle = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
  ps[0].x = R.x + R.w / 2 - 24; ps[1].x = R.x + R.w / 2 + 24; ps[0].y = ps[1].y = R.y + R.h / 2;
  stepInteraction(sys, ps, idle, DT); stepInteraction(sys, ps, press(0), DT);
  assert(last && last.ok && last.type === 'enter', target + ': belépés: ' + (last && last.reason)); eq(I.instanceWhere(ins), target);
  const w = I.instanceWorld(ins), walls = I.instanceColliders(ins), L = { x: 200, y: 150 }, tether = createTetherSystem({ walls, L, k: 0.5 }), rnd = lcg(31); let maxS = 0, dir = [[0, 0], [0, 0]];
  assert(ps.every(p => p.x >= w.bounds.x && p.x < w.bounds.x + w.bounds.w), 'mindkét játékos bent'); eq(Math.abs(ps[1].x - ps[0].x), 48, 'a pár egymás mellett érkezik');
  for (let f = 0; f < 700; f++) {
    if (f % 40 === 0) dir = dir.map(() => [Math.round(rnd() * 2 - 1), Math.round(rnd() * 2 - 1)]);
    stepTetherSystem(tether, ps, dir.map(([x, y]) => ({ x, y })), DT); I.stepInstance(ins, DT);
    assert(finite(ps) && ps.every(p => !collides(p, walls)), target + ': NaN/fal ' + f);
    const d = dist(ps[0], ps[1]); assert(d.x <= L.x + 1 && d.y <= L.y + 1, target + ': a fonal elszakadt ' + f); maxS = Math.max(maxS, tether.stretch.x, tether.stretch.y);
  }
  assert(maxS > 0.9, target + ': bent a póráz megfeszül: ' + maxS.toFixed(2));
  I.instanceData(ins, target).m6 = 1; const snap = JSON.parse(JSON.stringify(I.instanceState(ins))), ins2 = I.createInstanceManager();
  assert(I.restoreInstances(ins2, snap) && I.instanceWhere(ins2) === target && I.instanceData(ins2, target).m6 === 1, target + ': mentés bent');
  ps[0].x = w.exit.x + w.exit.w / 2 - 20; ps[1].x = ps[0].x + 40; ps[0].y = ps[1].y = w.exit.y + 8; I.stepInstance(ins, 1); last = null;
  stepInteraction(sys, ps, idle, DT); stepInteraction(sys, ps, press(1), DT);
  assert(last && last.ok && last.type === 'exit', target + ': kilépés: ' + (last && last.reason)); eq(I.instanceWhere(ins), null);
  assert(ps.every(p => Math.abs(p.y - (R.y + R.h + 48)) < 1 && Math.abs(p.x - (R.x + R.w / 2)) <= 25), target + ': a bejárat elé tér vissza');
  return { maxS, entered: ins.stats.entered, exited: ins.stats.exited };
}
test('m6: instance – bánya és dungeon: páros belépés a valódi interakció-rendszeren, bent a póráz megfeszül és nem szakad, mentés bent, páros kilépés a bejárat elé', () => {
  const a = instanceRun('mine_meadow', EN), b = instanceRun('dungeon_ruin', { id: 'm6_dungeon', kind: 'dungeon', target: 'dungeon_ruin', tx: 40, ty: 30, w: 2, h: 1 });
  eq(a.entered, 1); eq(a.exited, 1); eq(b.entered, 1); eq(b.exited, 1);
});

// ---- 2. Rejtvények a valódi pórázzal ----
const body = (x, y) => ({ x, y, w: 24, h: 24 }), spec = id => TETHER_PUZZLE_SPECS.find(s => s.id === id);
function puzzleRig(def, L, a, b) {
  const tp = TP.createTetherPuzzle(def, 0, 0), sys = createTetherSystem({ L, k: 0.5 }), ps = [createPlayer(0, ...a), createPlayer(1, ...b)];
  return { tp, sys, ps, step: inp => { sys.cfg.walls = TP.tetherPuzzleColliders(tp, []); stepTetherSystem(sys, ps, inp, DT); const ev = TP.stepTetherPuzzle(tp, ps, inp, DT, [], sys); assert(finite(ps), 'NaN'); return ev; } };
}
const plate = (tx, ty) => [tx * 32 + 16, ty * 32 + 16];
test('m6: rejtvények – két helyen álló lapok és az ajtó, ellensúly a pórázon át, híd-építés és átkelés, mind a valódi póráz-rendszerrel', () => {
  const two = buildTetherPuzzleDef(spec('tp_two')), r = puzzleRig(two, LN, [300, 300], [330, 300]), door = () => r.tp.pz.doors[0].open, ta = plate(2, 3), tb = plate(13, 3);
  for (let f = 0; f < 600 && !door(); f++) r.step([steer(r.ps[0], ...ta), steer(r.ps[1], ...tb)]);
  assert(door(), 'a két lap együtt nyitja'); for (let f = 0; f < 120; f++) r.step([{ x: 0, y: 0 }, steer(r.ps[1], 20, 600)]); assert(!door(), 'az egyik elengedi: zár');
  assert(TP.checkTetherReach(two, LN).ok, 'elérhető az L-en belül');
  const cw = buildTetherPuzzleDef({ kind: 'counterweight', id: 'cw', plate: { tx: 8, ty: 6 }, need: 2, door: { tx: 2, ty: 0, w: 3, h: 1 } }), c = puzzleRig(cw, { x: 200, y: 160 }, [272, 208], [468, 208]);
  for (let f = 0; f < 90; f++) c.step([{ x: -1, y: 0 }, { x: 1, y: 0 }]); assert(c.tp.pz.doors[0].open && c.sys.stretch.x >= 0.98, 'az ellensúly feszes fonállal nyit');
  const br = { ...buildTetherPuzzleDef(spec('tp_bridge')) }; br.bridges = [{ ...br.bridges[0], hold: false }]; // a híd megmarad: át lehet kelni
  const b = puzzleRig(br, LN, [200, 200], [230, 200]), pa = plate(2, 2), pb = plate(2, 9), bridge = b.tp.bridges[0]; let crossed = false;
  assert(collides(body(176, 176), TP.tetherPuzzleColliders(b.tp, [])), 'a szakadék tömör');
  for (let f = 0; f < 900 && bridge.built < 6; f++) b.step([steer(b.ps[0], ...pa), steer(b.ps[1], ...pb)]); eq(bridge.built, 6, 'felépült a híd');
  for (let f = 0; f < 900 && !crossed; f++) { b.step([steer(b.ps[0], 480, 176), steer(b.ps[1], 480, 176)]); crossed = b.ps[0].x > 400 && b.ps[1].x > 400; }
  assert(crossed, 'mindkét játékos átkelt a hídon: ' + JSON.stringify(b.ps.map(p => [Math.round(p.x), Math.round(p.y)])));
  const d = dist(b.ps[0], b.ps[1]); assert(d.x <= LN.x + 1 && d.y <= LN.y + 1, 'a fonal nem szakadt el');
});
test('m6: rejtvények – dungeon kulcs-lánc: a meta ajtói és kulcsai sorrendben nyitnak, az állapot az instance-mentésben megmarad', () => {
  const mgr = I.createInstanceManager(), ps = [createPlayer(0, 100, 100), createPlayer(1, 140, 100)];
  assert(I.enterInstance(mgr, ps, { id: 'e', target: 'dungeon_ruin', tx: 3, ty: 2, w: 2, h: 1 }, { force: true }).ok);
  const w = I.instanceWorld(mgr), def = dungeonPuzzleDef(w.id, w.meta), pz = P.createPuzzle(def, w.ox, w.oy), sol = dungeonSolve(w.meta), use = (role, id) => P.handlePuzzleEvent(pz, ps, { kind: 'puzzle', target: { puzzle: pz.id, role, id } });
  assert(pz && sol.ok, 'megoldható dungeon');
  for (const s of sol.order) { eq(use('door', s.door).type, 'locked', 'kulcs nélkül zárva'); eq(use('key', s.key).type, 'key'); eq(use('door', s.door).type, 'unlock'); }
  assert(pz.doors.every(d => d.open), 'minden ajtó nyitva'); P.storePuzzle(pz, I.instanceData(mgr, w.id));
  const mgr2 = I.createInstanceManager(); assert(I.restoreInstances(mgr2, JSON.parse(JSON.stringify(I.instanceState(mgr)))));
  const q = P.createPuzzle(def, w.ox, w.oy); assert(P.loadPuzzle(q, I.instanceData(mgr2, w.id)) && q.doors.every(d => d.open), 'betöltve nyitva');
});

// ---- 3. Sorsszilánk-építés ----
test('m6: szilánk – kézzel craftolható, érvényes helyre áll, 80 tile távolság + régiónként 2, mező és checkpoint, a vadonban a normál póráz', () => {
  const inv = createInventory(IREG, 12), rec = getRecipe(RREG, 'shard'), shards = createShardSystem(), SAME = ENV({ regionAt: () => 'r' });
  assert(rec && rec.station === null, 'kézi recept'); for (let n = 0; n < 3; n++) { for (const e of rec.inputs) addItem(inv, e.item, e.n); assert(craft(inv, rec, null).ok, 'craft ' + n); }
  eq(countItem(inv, 'shard'), 3); const MIN = 80 * 32; // GDD 5.3: min. ~80 tile (fixen, hogy a konfig-hiba is bukjon)
  eq(canPlaceShard(shards, 1500, 0, ENV({ inInstance: true })).reason, 'instance', 'bányában tilos'); eq(canPlaceShard(shards, 100, 0, ENV({ keepOut: [{ x: 0, y: 0, r: 640 }] })).reason, 'village', 'a falu mezejében tilos');
  assert(placeShard(shards, inv, 1500, 0, SAME).ok, 'felállítva'); eq(countItem(inv, 'shard'), 2);
  eq(canPlaceShard(shards, 1500 + MIN - 1, 0, SAME).reason, 'near', '80 tile alatt tilos'); assert(placeShard(shards, inv, 1500 + MIN, 0, SAME).ok);
  eq(canPlaceShard(shards, 1500 + 2 * MIN, 0, SAME).reason, 'regionfull', 'régiónként 2'); assert(placeShard(shards, inv, 1500 + 2 * MIN, 0, ENV({ regionAt: () => 'masik' })).ok, 'másik régióban van hely');
  const home = { id: 'sorsko', field: sanitizeField({ id: 'sorsko', x: 0, y: 0, radius: SORSKO_CONFIG.levels[0] }), x: 0, y: 0 }, sf = createShardFields(shards, home), rv = createRevive({ checkpoint: { id: 'sorsko', x: 0, y: 0 } }); syncShardFields(sf);
  const A = { x: 1500, y: 0 }, B = { x: 1530, y: 0 }, evs = [];
  for (let i = 0; i < 700; i++) evs.push(...stepShardFields(sf, { players: [A, B], revival: rv, isFree: () => true, alive: true }, DT));
  assert(evs.some(e => e.type === 'checkpoint') && evs.some(e => e.type === 'save') && rv.checkpoint.id !== 'sorsko', 'checkpoint + automata mentés a szilánknál');
  const L = shardFieldL(sf, () => LN)([A, B]); assert(L.x > LN.x, 'a szilánk-mezőben a fonal lazább (a mező átmérője): ' + L.x);
  const wild = [{ x: 800, y: 0 }, { x: 830, y: 0 }]; eq(activeShare(sf, ...wild), 0); eq(shardFieldL(sf, () => LN)(wild).x, LN.x, 'a vadonban a normál póráz');
});

// ---- 4. Sorsugrás: kezdeményezés, megerősítés, átmenet, költség/hűtés; tiltások ----
function leapRig(open = true) {
  const shards = createShardSystem(), inv = createInventory(IREG, 8), home = { id: 'sorsko', field: sanitizeField({ id: 'sorsko', x: 0, y: 0, radius: 640 }), x: 0, y: 0 };
  addItem(inv, 'shard', 2); for (const x of [1500, 4200]) assert(placeShard(shards, inv, x, 0, ENV()).ok);
  const sf = createShardFields(shards, home); syncShardFields(sf);
  const invs = [createInventory(IREG, 8), createInventory(IREG, 8)], P2 = [createPlayer(0, 0, 0), createPlayer(1, 30, 0)], ft = createFastTravel(), lp = createLeap({ cfg: { mode: 'both', cooldown: 30, items: [{ item: 'stone', n: 2 }] } });
  if (open) for (const f of fieldList(sf)) openField(lp, f.id); addItem(invs[0], 'stone', 2);
  const ctx = () => ({ players: P2, count: (i, id) => countItem(invs[i], id), take: (i, id, n) => { const have = countItem(invs[i], id); return have >= n ? (invs[i].slots.forEach(s => { if (s && s.id === id && n > 0) { const t = Math.min(n, s.n); s.n -= t; n -= t; if (!s.n) invs[i].slots[invs[i].slots.indexOf(s)] = null; } }), true) : false; }, give: (i, id, n) => addItem(invs[i], id, n),
    fieldPos: id => { const f = fieldList(sf).find(q => q.id === id); return f ? { x: f.x, y: f.y } : null; }, here: null });
  const fc = (o = {}) => ({ sf, players: P2, inInstance: false, busy: lp.phase !== 'idle', ...o });
  connectLeap(lp, ft, ctx, { onFastTravel, ftCancel });
  return { shards, sf, P: P2, ft, lp, ctx, fc, invs, env: { prepare: () => {}, free: () => true, arrived: () => {} } };
}
const run = (r, secs) => { for (let i = 0; i < Math.round(secs * 60); i++) stepLeap(r.lp, r.ctx(), DT, r.env); };
test('m6: Sorsugrás – csak mezőből, mindketten bent, megerősítéssel; a pár egymás mellett érkezik, fizet és hűtés indul; vadonból/instance-ből/hűtés alatt nem lehet', () => {
  const r = leapRig(); r.P[0].x = 800; r.P[1].x = 830; eq(fastTravelStatus(r.ft, r.fc()).reason, 'wild', 'vadonból nem');
  r.P[0].x = 0; r.P[1].x = 30; eq(fastTravelStatus(r.ft, r.fc({ inInstance: true })).reason, 'instance', 'instance-ből nem');
  r.P[1].x = 900; eq(fastTravelStatus(r.ft, r.fc()).ok, false, 'a társ kint: nem'); r.P[1].x = 30;
  assert(ftRequest(r.ft, r.fc(), 0, 's1').ok && r.ft.phase === 'request', 'kérés'); assert(ftRespond(r.ft, r.fc(), 1, true).done && r.lp.phase === 'out', 'megerősítés indítja');
  assert(leapGate(r.lp, [{ x: 1, y: 0, interact: true }, { x: 0, y: 0 }])[0].x === 0, 'az átmenet alatt a bemenet üres'); run(r, 2);
  assert(r.lp.phase === 'idle' && r.lp.stats.leaps === 1, 'megérkezett'); assert(r.P[0].x > 1400 && r.P[0].x < 1600 && r.P[1].x > r.P[0].x && r.P[1].x - r.P[0].x <= 120, 'egymás mellett: ' + r.P.map(p => Math.round(p.x)));
  eq(countItem(r.invs[0], 'stone'), 0, 'a nyersanyag elfogyott'); assert(r.lp.cd > 25, 'hűtés fut: ' + r.lp.cd);
  assert(ftRequest(r.ft, r.fc(), 0, 'sorsko').ok && r.ft.phase === 'idle' && r.ft.players[0].flash.key === 'leap.r.cooldown', 'hűtés alatt nincs újabb ugrás');
  run(r, 31); addItem(r.invs[1], 'stone', 2); assert(ftRequest(r.ft, r.fc(), 0, 'sorsko').ok && r.ft.phase === 'request', 'a hűtés lejárt, van nyersanyag: újra lehet');
  const c = leapRig(false); assert(ftRequest(c.ft, c.fc(), 0, 's1').ok && c.ft.phase === 'idle' && c.ft.players[0].flash.key === 'leap.r.closed', 'a nem megnyitott mezőre nem lehet ugrani');
  const q = leapRig(); q.lp.cfg = { ...q.lp.cfg }; assert(ftRequest(q.ft, q.fc(), 0, 's2').ok); ftCancel(q.ft, 0, 'cancel'); eq(q.ft.phase, 'idle', 'visszavonás'); eq(q.lp.stats.leaps, 0);
});

// ---- 5. A póráz-feszültség megmarad: a Sorsugrás után azonnal, a mezőn kívül ----
test('m6: póráz-feszültség – ugrás után a szilánk-zónán belül laza, kívül az L_normal érvényes: a táv sosem lépi túl az L_eff-et, a húzás-szabályok működnek', () => {
  const r = leapRig(); r.P[0].x = 0; r.P[1].x = 30; ftRequest(r.ft, r.fc(), 0, 's1'); ftRespond(r.ft, r.fc(), 1, true); run(r, 2); assert(r.lp.stats.leaps === 1);
  const Lf = shardFieldL(r.sf, () => LN), tether = createTetherSystem({ L: ps => Lf(ps), k: 0.5, walls: [] }), rnd = lcg(77); let dir = [[1, 0], [1, 0]], maxIn = 0, maxOut = 0, outFrames = 0, prev = null;
  const zone = r.sf.zones[0].field; // az s1 szilánk mezeje
  for (let f = 0; f < 1500; f++) {
    if (f % 50 === 0) dir = dir.map(() => [Math.round(rnd() * 2 - 1), Math.round(rnd() * 2 - 1)]); if (f > 700 && f < 1100) dir = [[1, 0], [0, 0]]; // az egyik kifelé húz: a másikat viszi
    stepTetherSystem(tether, r.P, dir.map(([x, y]) => ({ x, y })), DT); assert(finite(r.P), 'NaN ' + f);
    const L = Lf(r.P), d = dist(r.P[0], r.P[1]), s = Math.min(fieldValue(zone, r.P[0]), fieldValue(zone, r.P[1]));
    assert(d.x <= Math.max(L.x, prev ? prev.x : 0) + 1 && d.y <= Math.max(L.y, prev ? prev.y : 0) + 1, `a fonal elszakadt (${f}): ${d.x.toFixed(0)},${d.y.toFixed(0)} L ${L.x.toFixed(0)},${L.y.toFixed(0)}`); prev = d;
    if (s >= 1) maxIn = Math.max(maxIn, L.x); if (s <= 0) { outFrames++; maxOut = Math.max(maxOut, d.x); assert(Math.abs(L.x - LN.x) < 1e-6 && Math.abs(L.y - LN.y) < 1e-6, 'a zónán kívül L_normal: ' + L.x); }
  }
  assert(outFrames > 100, 'a pár elhagyta a zónát: ' + outFrames); assert(maxOut > LN.x * 0.8, 'kint a fonal megfeszült: ' + maxOut.toFixed(0)); assert(maxIn > LN.x, 'bent a fonal lazább: ' + maxIn);
});

// ---- 6. Smoke: a teljes M6-lánc mentés-körúttal és determinizmussal ----
test('smoke (S090): 900 kocka – szilánk-mezők, Sorsugrás, checkpoint, póráz; mentés a 450.-ben -> betöltés azonos állapotot ad; determinisztikus', () => {
  const added = [registerShardSave(SECTIONS), registerLeapSave(SECTIONS), registerCheckpointSave(SECTIONS), I.registerInstanceSave(SECTIONS)];
  const once = () => {
    const r = leapRig(), ins = I.createInstanceManager(), rv = createRevive({ checkpoint: { id: 'sorsko', x: 0, y: 0 } }), rnd = lcg(5), clock = createGameClock();
    const Lf = shardFieldL(r.sf, () => LN), tether = createTetherSystem({ L: ps => Lf(ps), k: 0.5, walls: [] }), sorsko = createSorsko(sanitizeField({ id: 's', x: 0, y: 0, radius: SORSKO_CONFIG.levels[0] }));
    const ctx = { players: r.P, clock, sorsko, seed: 12014, instances: ins, shards: r.shards, leap: r.lp, revival: rv };
    let dir = [[0, 0], [0, 0]], saved = null, after = null;
    for (let f = 0; f < 900; f++) {
      if (f === 60) { ftRequest(r.ft, r.fc(), 0, 's1'); ftRespond(r.ft, r.fc(), 1, true); }
      if (f % 45 === 0) dir = dir.map(() => [Math.round(rnd() * 2 - 1), Math.round(rnd() * 2 - 1)]);
      const raws = leapGate(r.lp, dir.map(([x, y]) => ({ x, y }))); stepTetherSystem(tether, r.P, raws, DT); stepLeap(r.lp, r.ctx(), DT, r.env); stepShardFields(r.sf, { players: r.P, revival: rv, isFree: () => true, alive: true }, DT);
      assert(finite(r.P), 'NaN ' + f); const d = dist(r.P[0], r.P[1]), L = Lf(r.P); assert(d.x <= L.x + 160 && d.y <= L.y + 160, 'a fonal elszakadt ' + f);
      if (f === 450) saved = JSON.stringify(captureSave(ctx, 0));
    }
    after = JSON.stringify(captureSave(ctx, 0)); assert(applySave(ctx, JSON.parse(saved)).ok, 'betölt'); eq(JSON.stringify(captureSave(ctx, 0)), saved, 'a betöltés a mentett állapotot adja');
    return [after, r.lp.stats.leaps, r.P.map(p => [Math.round(p.x), Math.round(p.y)])];
  };
  try { const a = once(), b = once(); assert(a[1] >= 1, 'volt Sorsugrás'); eq(JSON.stringify(a), JSON.stringify(b), 'determinisztikus'); }
  finally { eq(added.length, 4); } // a szekciók idempotensek, a SECTIONS-ben maradnak
});
