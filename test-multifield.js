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
import { FASTTRAVEL_CONFIG, FASTTRAVEL_TEXTS, sanitizeFastTravelConfig, fieldList, fastTravelDestinations, fastTravelStatus, createFastTravel, onFastTravel, ftRequest, ftRespond, ftCancel, fastTravelGate, stepFastTravel, fastTravelView } from './game-fasttravel.js'; // S085
import { wrapLines, drawFastTravelPanels, drawFastTravelBanner } from './render-fasttravel.js';
import { createMenuUi, menuTabActive } from './game-menu.js';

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

// ---- S085: Sorsugrás – kezdeményezés és megerősítés ----
function ftRig(at = [1500, 4200]) {
  const shards = createShardSystem(), inv = createInventory(createItemRegistry(), 8);
  const home = { id: 'sorsko', field: sanitizeField({ id: 'sorsko', x: 0, y: 0, radius: 640 }), x: 0, y: 0 };
  addItem(inv, 'shard', at.length);
  for (const x of at) assert(placeShard(shards, inv, x, 0, { ...ENV, regionAt: tx => 'r' + Math.floor(tx / 90) }).ok, 'felállítás ' + x);
  const sf = createShardFields(shards, home);
  syncShardFields(sf);
  return { shards, sf, ft: createFastTravel(), P: [{ x: 0, y: 0 }, { x: 30, y: 0 }] };
}
const fc = (r, o = {}) => ({ sf: r.sf, players: r.P, inInstance: false, busy: false, ...o });
const put = (r, x, dx = 30) => { r.P[0].x = x; r.P[1].x = x + dx; r.P[0].y = r.P[1].y = 0; };
const rw = (o = {}) => ({ x: 0, y: 0, interact: false, interactPressed: false, ability2: false, ability2Pressed: false, ...o });
const stepFt = (r, raws = [rw(), rw()], tab = [false, false], dt = 1 / 60, o = {}) => stepFastTravel(r.ft, fc(r, o), raws, i => tab[i], dt);
const fmt = (k, p) => String(FASTTRAVEL_TEXTS.hu[k.replace(/^ft\./, '')] ?? k).replace(/\{(\w+)\}/g, (m, n) => (p && n in p ? p[n] : m));

test('fasttravel: szövegek HU/EN azonos kulcsokkal és paraméterekkel, konfig szorítás', () => {
  const hu = Object.keys(FASTTRAVEL_TEXTS.hu).sort(), en = Object.keys(FASTTRAVEL_TEXTS.en).sort();
  assert(JSON.stringify(hu) === JSON.stringify(en), 'kulcsok');
  const ps = s => (String(s).match(/\{\w+\}/g) || []).sort().join();
  for (const k of hu) assert(ps(FASTTRAVEL_TEXTS.hu[k]) === ps(FASTTRAVEL_TEXTS.en[k]), 'paraméter: ' + k);
  const c = sanitizeFastTravelConfig({ requestTimeout: -1, minShare: 5, visibleRows: 2.7, deadzone: 9, junk: 1 });
  assert(c.requestTimeout === 15 && c.minShare === 0.99 && c.visibleRows === 2 && c.deadzone === 0.95 && !('junk' in c) && Object.isFrozen(c));
  assert(sanitizeFastTravelConfig(null).requestTimeout === FASTTRAVEL_CONFIG.requestTimeout && sanitizeFastTravelConfig({ minShare: 0 }).minShare === 0 && FASTTRAVEL_CONFIG.minShare === 0);
});

test('fasttravel: célok és állapot – csak mezőből, mindketten bent, vadonból/instance-ből/elesett társsal nem', () => {
  const r = ftRig(), ft = r.ft;
  assert(fieldList(r.sf).map(f => f.id).join() === 'sorsko,s1,s2' && fieldList(null).length === 0);
  put(r, 0);
  let st = fastTravelStatus(ft, fc(r));
  assert(st.ok && st.fromId === 'sorsko' && st.dests.map(d => d.id + ':' + d.dist).join() === 's1:46.9,s2:131.3', JSON.stringify(st.dests));
  assert(st.dests[0].nameKey === 'ft.dest.shard' && st.dests[0].params.n === 1);
  put(r, 1500);
  st = fastTravelStatus(ft, fc(r));
  assert(st.ok && st.fromId === 's1' && st.dests.map(d => d.id + ':' + d.dist).join() === 'sorsko:46.9,s2:84.4');
  r.P[1].x = 0; assert(fastTravelStatus(ft, fc(r)).reason === 'wild', 'egyik a Sorskőben, másik a szilánkban');
  put(r, 900); assert(fastTravelStatus(ft, fc(r)).reason === 'wild', 'vadon');
  put(r, 600, 10); assert(fastTravelStatus(ft, fc(r)).ok, 'a határsávban (s > 0) is');
  assert(fastTravelStatus(createFastTravel({ cfg: { minShare: 0.5 } }), fc(r)).reason === 'wild', 'szigorított küszöb');
  put(r, 0);
  for (const [o, why] of [[{ inInstance: true }, 'instance'], [{ busy: true }, 'busy'], [{ players: [r.P[0], { x: NaN, y: 0 }] }, 'player'], [{ sf: null }, 'none'], [{}, null]]) {
    const x = fastTravelStatus(ft, fc(r, o)); assert((x.ok ? null : x.reason) === why, why);
  }
  r.P[1].dead = true; assert(fastTravelStatus(ft, fc(r)).reason === 'down'); r.P[1].dead = false;
  const lone = ftRig([]); put(lone, 0);
  assert(fastTravelStatus(lone.ft, fc(lone)).reason === 'none' && fastTravelDestinations(lone.sf, 'sorsko').length === 0);
  assert(fastTravelDestinations(r.sf, 'nincs').every(d => d.dist === null));
});

test('fasttravel: kérés -> megerősítés – esemény, érkezési cél, kapu, lezárás', () => {
  const r = ftRig(), ft = r.ft, evs = [];
  onFastTravel(ft, e => evs.push(e)); onFastTravel(ft, () => { throw new Error('rossz figyelő'); });
  put(r, 0);
  assert(ftRequest(ft, fc(r), 0, 's2').ok && ft.phase === 'request' && ft.from === 0 && ft.to === 1 && ft.fieldId === 'sorsko');
  assert(ftRequest(ft, fc(r), 1, 's1').reason === 'busy' && ft.phase === 'request', 'egyszerre egy kérés');
  assert(ftRespond(ft, fc(r), 0, true).reason === 'player' && ft.phase === 'request', 'a kezdeményező nem erősíthet');
  const d = ftRespond(ft, fc(r), 1, true);
  assert(d.ok && d.done && ft.phase === 'idle' && d.event.target.id === 's2' && d.event.x === 4200 && d.event.y === 0 && d.event.fromId === 'sorsko');
  assert(ft.last === d.event && ft.stats.confirmed === 1 && ft.toast.ok && ft.toast.dest.params.n === 2 && ft.lastError, 'toast + figyelő-hiba nem állít meg');
  assert(evs.map(e => e.type).join() === 'request,fail,confirm' && ftRespond(ft, fc(r), 1, true).reason === 'phase');
  assert(ftRequest(ft, fc(r), 0, 'nincs').reason === 'target' && ftRequest(ft, fc(r), 0, 'sorsko').reason === 'target', 'saját mező nem cél');
  assert(ftRequest(ft, fc(r), 2, 's1').reason === 'player');
  put(r, 900); assert(ftRequest(ft, fc(r), 0, 's1').reason === 'wild' && ft.phase === 'idle', 'vadonból nem');
});

test('fasttravel: elutasítás, visszavonás, időtúllépés, a mező elhagyása, elesés, eltűnt cél', () => {
  const r = ftRig([1500, 4200, 6900]), ft = r.ft, why = [];
  onFastTravel(ft, e => { if (e.type === 'cancel') why.push(e.reason); });
  const ask = (to = 's1') => assert(ftRequest(ft, fc(r), 0, to).ok);
  put(r, 0); ask(); ftRespond(ft, fc(r), 1, false);
  ask(); assert(!ftCancel(ft, 1) && ftCancel(ft, 0) && ft.phase === 'idle');
  ask(); for (let i = 0; i < 15 * 60 + 2; i++) stepFt(r); // 15 mp
  ask(); put(r, 900); stepFt(r);
  put(r, 0); ask(); r.P[0].dead = true; stepFt(r); r.P[0].dead = false;
  ask(); put(r, 1500); stepFt(r); // másik mezőben: fromId változott
  put(r, 0); ask('s3'); r.shards.list.splice(2, 1); r.shards.version++; stepFt(r);
  assert(why.join() === 'declined,cancel,timeout,left,down,left,target', why.join());
  assert(ft.stats.declined === 1 && ft.stats.cancelled === 6 && ft.toast.key === 'ft.r.target' && !ft.toast.ok);
  put(r, 0); ask(); put(r, 900); assert(ftRespond(ft, fc(r), 1, true).reason === 'wild' && ft.phase === 'idle' && !ft.last, 'a megerősítés újraellenőriz');
  put(r, 0); ask(); r.shards.list.length = 0; r.shards.version++; stepFt(r);
  assert(why[why.length - 1] === 'none' && ft.phase === 'idle');
});

test('fasttravel: térkép-fül – fülre lépéskor nincs művelet, kurzor, tartott irány, kérés, válaszok', () => {
  const r = ftRig([1500, 4200, 6900]), ft = r.ft;
  put(r, 0);
  stepFt(r, [rw({ interactPressed: true }), rw()], [true, false]);
  assert(ft.phase === 'idle', 'a belépés kockájában nincs művelet');
  stepFt(r, [rw(), rw()], [true, false]);
  stepFt(r, [rw({ y: 1 }), rw()], [true, false]);
  assert(ft.players[0].cursor === 1, 'lefelé');
  for (let i = 0; i < 12; i++) stepFt(r, [rw({ y: 1 }), rw()], [true, false]);
  assert(ft.players[0].cursor === 1, 'tartva .3 mp-ig nincs ismétlés');
  for (let i = 0; i < 20; i++) stepFt(r, [rw({ y: 1 }), rw()], [true, false]);
  assert(ft.players[0].cursor === 2, 'ismétlés, a lista végén megáll');
  stepFt(r, [rw({ y: 0 }), rw()], [true, false]);
  const ev = stepFt(r, [rw({ interactPressed: true }), rw({ interactPressed: true })], [true, true]);
  assert(ev.length === 1 && ev[0].type === 'request' && ev[0].target.id === 's3' && ft.from === 0, 'a másik játékos ugyanabban a kockában nem indít');
  assert(stepFt(r, [rw(), rw({ interactPressed: true })], [true, true]).some(e => e.type === 'confirm'), 'a társ interakcióval megerősít');
  stepFt(r, [rw(), rw()], [true, true]); stepFt(r, [rw({ interactPressed: true }), rw()], [true, true]);
  assert(ft.phase === 'request' && ft.target.id === 's3');
  const dec = stepFt(r, [rw({ interactPressed: true }), rw({ ability2Pressed: true })], [true, true]);
  assert(dec.some(e => e.type === 'cancel' && e.reason === 'declined') && !dec.some(e => e.type === 'request') && ft.phase === 'idle', 'a kérés végének kockájában nem indul új');
  stepFt(r, [rw(), rw()], [true, true]); stepFt(r, [rw({ interactPressed: true }), rw()], [true, false]);
  assert(stepFt(r, [rw({ ability2Pressed: true }), rw()]).some(e => e.reason === 'cancel' && e.by === 0), 'a kezdeményező 2. képességgel visszavon');
  put(r, 900); stepFt(r, [rw(), rw()], [true, false]); stepFt(r, [rw({ interactPressed: true }), rw()], [true, false]);
  assert(ft.players[0].flash.key === 'ft.r.wild' && ft.phase === 'idle', 'vadonban: jelzés, nincs kérés');
  for (let i = 0; i < 200; i++) stepFt(r, [rw(), rw()], [true, false]);
  assert(!ft.players[0].flash, 'a jelzés lejár');
  const mu = createMenuUi(), menus = { open: [true, false] };
  mu.players[0].tab = 'map'; assert(menuTabActive(mu, menus, 0) === 'map' && !menuTabActive(mu, menus, 1));
});

test('fasttravel: kapu – kérés alatt és a gombok elengedéséig az interakció/2. képesség üres, a mozgás marad', () => {
  const r = ftRig(), ft = r.ft, held = [rw({ x: 1, interact: true, interactPressed: true, ability2: true }), rw({ ability2Pressed: true })];
  const snap = JSON.stringify(held);
  assert(fastTravelGate(ft, held)[0] === held[0], 'üresjáratban az eredeti');
  put(r, 0); ftRequest(ft, fc(r), 0, 's1');
  const g = fastTravelGate(ft, held);
  assert(g[0] !== held[0] && g[0].x === 1 && !g[0].interact && !g[0].interactPressed && !g[0].ability2 && !g[1].ability2Pressed && JSON.stringify(held) === snap, 'másolat, mozgás marad');
  ftRespond(ft, fc(r), 1, true);
  assert(!fastTravelGate(ft, held)[0].interact, 'a kérés vége után is zárolt, amíg tartják');
  assert(fastTravelGate(ft, [rw(), rw()])[0].interact === false && !ft.lock[0] && !ft.lock[1], 'elengedve szabad');
  const free = rw({ interact: true }); assert(fastTravelGate(ft, [free, free])[0] === free);
  assert(fastTravelGate(ft, null).length === 2 && fastTravelGate(ft, [null, 5]).length === 2);
});

test('fasttravel: nézet és rajz – sorok, kurzor, kérés/üzenet sáv, tördelés, hibás bemenet', () => {
  const r = ftRig([1500, 4200, 6900]), ft = r.ft; put(r, 0);
  let v = fastTravelView(ft, fc(r), 0);
  assert(v.ok && v.total === 3 && v.rows[2].params.n === 3 && v.first === 0 && v.visible === 4 && !v.request && v.rows[0].dist === 46.9);
  assert(!fastTravelView(ft, fc(r, { inInstance: true }), 1).ok && fastTravelView(ft, fc(r, { inInstance: true }), 1).reasonKey === 'ft.r.instance');
  const texts = [], ctx = new Proxy({}, { get: (o, k) => (k === 'fillText' ? (s) => texts.push(String(s)) : k in o ? o[k] : () => {}), set: (o, k, val) => { o[k] = val; return true; } });
  assert(drawFastTravelPanels(ctx, ft, fc(r), i => i === 0, 960, 540, fmt) === 1 && texts.some(x => x === 'Sorskő' || x === 'Sorsszilánk 1') && texts.includes('46.9 tile'));
  assert(drawFastTravelPanels(ctx, ft, fc(r), () => false, 960, 540, fmt) === 0 && drawFastTravelBanner(ctx, ft, 960, 540, fmt) === 0);
  ftRequest(ft, fc(r), 1, 's2');
  texts.length = 0;
  assert(drawFastTravelBanner(ctx, ft, 960, 540, fmt) === 1 && texts[0] === 'Játékos 2 Sorsugrást kér ide: Sorsszilánk 2' && texts[1].includes('15 mp'));
  texts.length = 0; drawFastTravelPanels(ctx, ft, fc(r), () => true, 960, 540, fmt);
  assert(texts.some(x => x.startsWith('Várakozás')) && texts.some(x => x.startsWith('Játékos 2 Sorsugrást kér')), 'kezdeményező vár, a társ látja a kérést');
  assert(texts.includes('2. képesség: visszavon') && texts.some(x => x.startsWith('Interakció: elfogad')), 'súgó-sorok');
  ftRespond(ft, fc(r), 0, true); texts.length = 0;
  assert(drawFastTravelBanner(ctx, ft, 960, 540, fmt) === 1 && texts[0] === 'Sorsugrás megerősítve: Sorsszilánk 2' && !texts.some(x => x.startsWith('ft.')));
  put(r, 900); texts.length = 0; drawFastTravelPanels(ctx, ft, fc(r), () => true, 960, 540, fmt);
  assert(texts.some(x => x.startsWith('Csak Sorskő')) || texts.some(x => x.includes('szilánk-mezőből')), 'vadon: ok-szöveg tördelve');
  assert(wrapLines('aa bb cc', 5).join('|') === 'aa bb|cc' && wrapLines('x'.repeat(12), 5, 2).join('|') === 'xxxxx|xxxx…' && wrapLines(null, 5).length === 0 && wrapLines('a b c d e f', 3, 1)[0].endsWith('…'));
  for (const bad of [null, {}, { sf: {} }]) { assert(!fastTravelStatus(ft, bad).ok); assert(fastTravelView(ft, bad, 0).total === 0); }
});

test('fasttravel: 2x1500 kocka véletlen bemenettel és teleportáló párral – invariánsok, determinizmus', () => {
  const run = () => {
    const r = ftRig([1500, 4200, 6900]), ft = r.ft, rnd = rnd0(85), xs = [0, 1500, 4200, 6900, 900, 3000];
    let confirms = 0;
    onFastTravel(ft, e => { if (e.type === 'confirm') confirms++; });
    for (let i = 0; i < 1500; i++) {
      if (i % 25 === 0) { put(r, xs[Math.floor(rnd() * xs.length)], rnd() < 0.2 ? 3000 : 30); r.P[0].dead = rnd() < 0.05; }
      const pick = () => rw({ x: rnd() < 0.3 ? Math.round(rnd() * 2 - 1) : 0, y: rnd() < 0.3 ? Math.round(rnd() * 2 - 1) : 0, interactPressed: rnd() < 0.08, ability2Pressed: rnd() < 0.05 });
      const tab = [rnd() < 0.7, rnd() < 0.7], raws = fastTravelGate(r.ft, [pick(), pick()]);
      const ev = stepFastTravel(ft, fc(r), raws, k => tab[k], 1 / 60);
      for (const e of ev) if (e.type === 'confirm') assert(e.target.id !== e.fromId && fastTravelStatus(ft, fc(r)).ok, 'confirm csak mezőben, másik célra');
      assert(ft.phase === 'idle' || (ft.phase === 'request' && ft.target && ft.from + ft.to === 1), 'állapot');
      for (const ps of ft.players) assert(Number.isInteger(ps.cursor) && ps.cursor >= 0 && ps.cursor < 8, 'kurzor');
    }
    const s = ft.stats;
    assert(s.requests === s.confirmed + s.declined + s.cancelled + (ft.phase === 'request' ? 1 : 0) && confirms === s.confirmed && s.requests > 3, JSON.stringify(s));
    return JSON.stringify(s) + ft.version;
  };
  assert(run() === run(), 'determinisztikus');
});
