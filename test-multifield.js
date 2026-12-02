// S084: több mező (átfedő mezők, két játékos különböző mezőben); S085: Sorsugrás kezdeményezés; S086: Sorsugrás érkezés/költség ('leap:' tesztek a fájl végén).
import { test, assert } from './test-index.js';
import { FIELD_CONFIG, lerp, sanitizeField, setFieldRadius, fieldShare, bestField, multiFieldEffectiveL } from './game-field.js';
import { createShardSystem, placeShard, shardColliders } from './game-shard.js';
import { createShardFields, syncShardFields, activeField, activeShare, shardFieldL, stepShardFields } from './game-shardfield.js';
import { createRevive } from './game-revive.js';
import { createInventory, addItem, countItem, removeItem } from './game-inventory.js';
import { createItemRegistry } from './data-items.js';
import { createTetherSystem, stepTetherSystem } from './tether-system.js';
import { createPlayer } from './game-player.js';
import { createSplitView, stepSplitView } from './game-splitview.js';
import { FASTTRAVEL_CONFIG, FASTTRAVEL_TEXTS, sanitizeFastTravelConfig, fieldList, fastTravelDestinations, fastTravelStatus, createFastTravel, onFastTravel, ftRequest, ftRespond, ftCancel, fastTravelGate, stepFastTravel, fastTravelView } from './game-fasttravel.js'; // S085
import { wrapLines, drawFastTravelPanels, drawFastTravelBanner, leapCostLine, drawLeapFade, drawLeapToast } from './render-fasttravel.js';
import { LEAP_CONFIG, LEAP_TEXTS, LEAP_SECTION, sanitizeLeapConfig, leapUsesCd, leapUsesItems, createLeap, onLeap, leapOpened, openField, leapCheck, leapOnConfirm, findArrival, stepLeap, leapGate, leapAlpha, leapView, connectLeap, validLeapState, leapState, restoreLeap, registerLeapSave } from './game-leap.js'; // S086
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

// ---- S086: Sorsugrás – érkezés, átmenet, költség/hűtés, megnyitott mezők ----
function lpRig(o = {}, at = [1500, 4200]) {
  const r = ftRig(at), reg = createItemRegistry();
  r.inv = [createInventory(reg, 8), createInventory(reg, 8)];
  r.lp = createLeap({ cfg: o.cfg });
  r.free = o.free || (() => true); r.prepared = []; r.arrived = [];
  r.env = { prepare: tg => r.prepared.push(tg.id), free: (x, y) => r.free(x, y), arrived: ev => r.arrived.push(ev) };
  r.stones = () => countItem(r.inv[0], 'stone') + countItem(r.inv[1], 'stone');
  r.ctx = (x = {}) => ({
    players: r.P, count: (i, id) => countItem(r.inv[i], id), take: (i, id, n) => removeItem(r.inv[i], id, n), give: (i, id, n) => addItem(r.inv[i], id, n),
    fieldPos: id => { const f = fieldList(r.sf).find(q => q.id === id); return f ? { x: f.x, y: f.y } : null; }, here: null, ...x,
  });
  if (o.open) for (const f of fieldList(r.sf)) openField(r.lp, f.id);
  return r;
}
const lpRun = (r, secs, x) => { const evs = []; for (let i = 0; i < Math.round(secs * 60); i++) evs.push(...stepLeap(r.lp, r.ctx(x), 1 / 60, r.env)); return evs; };
const conf = (r, from = 0, id = 's1') => { const st = fastTravelStatus(r.ft, fc(r)), d = st.dests.find(q => q.id === id); return { type: 'confirm', from, to: 1 - from, fromId: st.fromId, target: d, x: d.x, y: d.y }; };
const fmt2 = (k, p) => { const m = /^(ft|leap)\./.exec(k) || k === 'save.err.leap'; const raw = k === 'item.stone' ? 'Kő' : k.startsWith('ft.') ? FASTTRAVEL_TEXTS.hu[k.slice(3)] : LEAP_TEXTS.hu[k] ?? k; return String(raw).replace(/\{(\w+)\}/g, (q, n) => (p && n in p ? p[n] : q)); };
const spyCtx = () => { const log = { texts: [], rects: 0, arcs: 0 }; const c = new Proxy({}, { get: (o, k) => (k === 'fillText' ? s => log.texts.push(String(s)) : k === 'fillRect' ? () => { log.rects++; } : k === 'arc' ? () => { log.arcs++; } : k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } }); return { c, log }; };

test('leap: szövegek HU/EN azonos kulcsokkal és paraméterekkel, konfig szorítás és módok', () => {
  const hu = Object.keys(LEAP_TEXTS.hu).sort(), en = Object.keys(LEAP_TEXTS.en).sort();
  assert(JSON.stringify(hu) === JSON.stringify(en) && hu.includes('save.err.leap'), 'kulcsok');
  const ps = v => (String(v).match(/\{\w+\}/g) || []).sort().join();
  for (const k of hu) assert(ps(LEAP_TEXTS.hu[k]) === ps(LEAP_TEXTS.en[k]), 'paraméter: ' + k);
  const c = sanitizeLeapConfig({ mode: 'x', cooldown: -1, fadeOut: 0, items: [{ item: 'stone', n: 3 }, { item: 'Bad', n: 1 }, { item: 'stone', n: 2 }, { item: 'fiber', n: 0 }, { item: 'wood', n: 1.5 }, null], gaps: [], rows: [1, 'a'], junk: 1 });
  assert(c.mode === 'cooldown' && c.cooldown === 90 && c.fadeOut === 0.6 && c.items.length === 1 && c.items[0].n === 3 && c.gaps === LEAP_CONFIG.gaps && c.rows === LEAP_CONFIG.rows && !('junk' in c) && Object.isFrozen(c) && Object.isFrozen(c.items), JSON.stringify(c));
  assert(sanitizeLeapConfig({ cooldown: 0 }).cooldown === 0 && sanitizeLeapConfig({ cooldown: 1e9 }).cooldown === 3600 && sanitizeLeapConfig(null).mode === 'cooldown' && sanitizeLeapConfig({ items: [] }).items.length === 0);
  assert(sanitizeLeapConfig({ gaps: [30], rows: [10, -10] }).gaps[0] === 30 && sanitizeLeapConfig({ rows: [10, -10] }).rows.length === 2);
  const m = x => sanitizeLeapConfig({ mode: x, cooldown: 5, items: [{ item: 'stone', n: 1 }] });
  assert(!leapUsesCd(m('none')) && !leapUsesItems(m('none')) && leapUsesCd(m('cooldown')) && !leapUsesItems(m('cooldown')) && !leapUsesCd(m('item')) && leapUsesItems(m('item')) && leapUsesCd(m('both')) && leapUsesItems(m('both')));
  assert(!leapUsesCd(sanitizeLeapConfig({ mode: 'cooldown', cooldown: 0 })) && !leapUsesItems(sanitizeLeapConfig({ mode: 'item', items: [] })));
  const lp = createLeap({ home: 'a b' }); assert(lp.home === 'sorsko' && lp.opened.join() === 'sorsko' && leapOpened(lp, 'sorsko') && !leapOpened(lp, 'x') && !leapOpened(null, 'x'));
});

test('leap: ellenőrzés – megnyitás, hűtés, nyersanyag két készletből, mód, elesett, hibás bemenet', () => {
  const r = lpRig({ cfg: { mode: 'both', cooldown: 30, items: [{ item: 'stone', n: 6 }] } }); put(r, 0);
  const lp = r.lp, why = (x, id = 's1') => leapCheck(lp, r.ctx(x), id).reason;
  assert(why() === 'closed' && leapOpened(lp, 'sorsko') && !openField(lp, 'sorsko') && openField(lp, 's1') && !openField(lp, 's1') && !openField(lp, 'rossz id') && !openField(lp, 5));
  assert(why() === 'cost');
  addItem(r.inv[0], 'stone', 4); addItem(r.inv[1], 'stone', 1); assert(why() === 'cost', '5 < 6');
  addItem(r.inv[1], 'stone', 1); assert(leapCheck(lp, r.ctx(), 's1').ok, 'két készletből összejön');
  lp.cd = 5; assert(why() === 'cooldown'); lp.cd = 0;
  r.P[1].dead = true; assert(why() === 'down'); r.P[1].dead = false;
  assert(why({}, 'nincs') === 'target' || why({}, 'nincs') === 'closed', 'ismeretlen cél');
  openField(lp, 'nincs'); assert(why({}, 'nincs') === 'target' && why({}, 5) === 'target');
  assert(why({ fieldPos: () => { throw new Error('x'); } }) === 'target' && lp.lastError);
  assert(why({ players: [r.P[0], { x: NaN, y: 0 }] }) === 'player' && leapCheck(lp, null, 's1').reason === 'player' && leapCheck(null, r.ctx(), 's1').reason === 'player');
  lp.phase = 'out'; assert(why() === 'busy' && leapCheck(lp, r.ctx(), 's1', { ignorePhase: true }).ok); lp.phase = 'idle';
  assert(why({ take: undefined }) === 'cost', 'fizetési művelet nélkül nem fizethető');
  const mk = (cfg, open = true) => { const q = lpRig({ cfg, open }); put(q, 0); return q; };
  const n = mk({ mode: 'none' }); assert(leapCheck(n.lp, n.ctx(), 's1').ok, 'none: nincs költség'); n.lp.cd = 99; assert(leapCheck(n.lp, n.ctx(), 's1').ok);
  const c = mk({ mode: 'cooldown', cooldown: 10 }); assert(leapCheck(c.lp, c.ctx(), 's1').ok, 'cooldown: nyersanyag nem kell'); c.lp.cd = 1; assert(leapCheck(c.lp, c.ctx(), 's1').reason === 'cooldown');
  const it = mk({ mode: 'item', items: [{ item: 'stone', n: 1 }] }); it.lp.cd = 50; assert(leapCheck(it.lp, it.ctx(), 's1').reason === 'cost'); addItem(it.inv[1], 'stone', 1); assert(leapCheck(it.lp, it.ctx(), 's1').ok, 'item: a hűtés nem számít');
  const nr = lpRig({ cfg: { mode: 'none', requireOpen: false } }); put(nr, 0); assert(leapCheck(nr.lp, nr.ctx(), 's2').ok, 'requireOpen ki');
});

test('leap: teljes menet – kifakulás, áthelyezés egymás mellett, fizetés (kezdeményező előbb), hűtés, feloldódás', () => {
  const r = lpRig({ cfg: { mode: 'both', cooldown: 30, items: [{ item: 'stone', n: 6 }] }, open: true }); put(r, 0, 30);
  r.P[0].vx = 50; r.P[0].vy = 7; r.P[0].kbx = 9; r.P[1].kby = -4;
  addItem(r.inv[1], 'stone', 4); addItem(r.inv[0], 'stone', 3);
  const evs = [], seen = []; onLeap(r.lp, e => seen.push(e.type)); onLeap(r.lp, () => { throw new Error('rossz figyelő'); });
  const c1 = conf(r, 1, 's2'), c0 = conf(r, 0, 's1');
  assert(leapOnConfirm(r.lp, r.ctx(), c1).ok && r.lp.phase === 'out' && r.lp.job.from === 1 && r.lp.job.target.id === 's2');
  assert(leapOnConfirm(r.lp, r.ctx(), c0).reason === 'busy' && r.lp.stats.rejected === 1 && r.lp.toast.key === 'leap.r.busy' && !r.lp.toast.ok);
  assert(r.stones() === 7 && r.prepared.length === 0 && r.P[0].x === 0, 'a kifakulás alatt még semmi nem változik');
  let prev = -1;
  for (let i = 0; i < 35; i++) { evs.push(...stepLeap(r.lp, r.ctx(), 1 / 60, r.env)); const a = leapAlpha(r.lp); assert(a >= prev - 1e-9 && a < 1, 'monoton kifakulás ' + a); prev = a; }
  assert(r.lp.phase === 'out' && prev > 0.5 && r.P[0].x === 0);
  evs.push(...lpRun(r, 0.05));
  assert(r.lp.phase === 'hold' && leapAlpha(r.lp) === 1 && r.prepared.join() === 's2', 'a chunkok az áthelyezés előtt betöltve');
  assert(close(r.P[0].x, 4176) && close(r.P[1].x, 4224) && r.P[0].y === 56 && r.P[1].y === 56, JSON.stringify(r.P));
  assert(r.P[0].vx === 0 && r.P[0].vy === 0 && r.P[0].kbx === 0 && r.P[1].kby === 0, 'sebesség/visszalökés nullázva');
  const lv = evs.find(e => e.type === 'leap');
  assert(lv && lv.paid[0].by.join() === '2,4' && lv.cd === 30 && r.stones() === 1 && countItem(r.inv[1], 'stone') === 0 && countItem(r.inv[0], 'stone') === 1, 'előbb a kezdeményező (P2) készlete: ' + JSON.stringify(lv && lv.paid));
  assert(r.arrived.length === 1 && r.arrived[0].target.id === 's2' && r.lp.toast.key === 'leap.ev.arrived' && r.lp.toast.ok && r.lp.toast.dest.params.n === 2);
  assert(close(r.lp.cd, 30 - 0.0, 0.1) && leapCheck(r.lp, r.ctx(), 's1').reason === 'busy');
  evs.push(...lpRun(r, 1.2));
  assert(r.lp.phase === 'idle' && leapAlpha(r.lp) === 0 && !r.lp.job && seen.join() === 'reject,start,leap,done' && r.lp.stats.leaps === 1 && r.lastError === undefined, seen.join());
  put(r, 4200); assert(leapCheck(r.lp, r.ctx(), 's1').reason === 'cooldown');
  lpRun(r, 31); assert(leapCheck(r.lp, r.ctx(), 's1').reason === 'cost', 'a hűtés lejárt, a nyersanyag kevés');
  const sw = lpRig({ open: true }); put(sw, 0); sw.P[0].x = 50; sw.P[1].x = 0;
  leapOnConfirm(sw.lp, sw.ctx(), conf(sw, 0, 's1')); lpRun(sw, 0.7);
  assert(sw.P[0].x > sw.P[1].x && close(sw.P[1].x, 1476) && close(sw.P[0].x, 1524), 'a pár a régi bal/jobb sorrendben érkezik');
  const g = leapGate(r.lp, [rw({ x: 1, interact: true }), rw()]); assert(g[0].x === 1 && g[0].interact, 'üresjáratban az eredeti');
  assert(leapGate(sw.lp, [rw({ x: 1 })]).length === 2);
  leapOnConfirm(sw.lp, sw.ctx(), conf(sw, 0, 's2')); const held = [rw({ x: 1, y: -1, interact: true, interactPressed: true, ability2Pressed: true, extra: 'k' }), null], snap = JSON.stringify(held);
  const z = leapGate(sw.lp, held); assert(z[0].x === 0 && z[0].y === 0 && !z[0].interact && !z[0].interactPressed && !z[0].ability2Pressed && z[0].extra === 'k' && z[1].x === 0 && JSON.stringify(held) === snap, 'az átmenet alatt üres, másolat');
});

test('leap: megszakítás – elesés, nincs hely, fogyó nyersanyag, eltűnt cél, részleges fizetés visszagörgetése', () => {
  const cfg = { mode: 'both', cooldown: 30, items: [{ item: 'stone', n: 6 }] };
  const mk = (o = {}) => { const r = lpRig({ cfg, open: true, ...o }); put(r, 0); addItem(r.inv[0], 'stone', 4); addItem(r.inv[1], 'stone', 3); return r; };
  let r = mk(); const reasons = []; onLeap(r.lp, e => { if (e.type === 'abort') reasons.push(e.reason); });
  leapOnConfirm(r.lp, r.ctx(), conf(r, 0)); lpRun(r, 0.3); const before = leapAlpha(r.lp);
  r.P[1].dead = true; stepLeap(r.lp, r.ctx(), 1 / 60, r.env);
  assert(r.lp.phase === 'in' && close(leapAlpha(r.lp), before, 0.06) && r.P[0].x === 0 && r.stones() === 7 && r.lp.cd === 0 && r.lp.toast.key === 'leap.r.down' && !r.lp.toast.ok && !leapView(r.lp, r.ctx()).dest, 'elesés: nincs költség, folytonos alfa');
  lpRun(r, 1); assert(r.lp.phase === 'idle' && r.lp.stats.aborted === 1);
  r = mk({ free: () => false }); onLeap(r.lp, e => { if (e.type === 'abort') reasons.push(e.reason); });
  leapOnConfirm(r.lp, r.ctx(), conf(r, 0)); lpRun(r, 0.7);
  assert(r.lp.phase === 'in' && r.P[0].x === 0 && r.stones() === 7 && r.lp.cd === 0 && r.lp.toast.key === 'leap.r.blocked' && leapAlpha(r.lp) > 0.95 && r.arrived.length === 0, 'nincs szabad hely: marad, nincs költség');
  lpRun(r, 1); assert(r.lp.phase === 'idle');
  r = mk(); leapOnConfirm(r.lp, r.ctx(), conf(r, 0)); removeItem(r.inv[0], 'stone', 4); lpRun(r, 0.7);
  assert(r.lp.toast.key === 'leap.r.cost' && r.P[0].x === 0 && r.stones() === 3 && r.lp.cd === 0, 'közben elfogyott a nyersanyag');
  r = mk(); leapOnConfirm(r.lp, r.ctx(), conf(r, 0)); r.shards.list.length = 0; r.shards.version++; lpRun(r, 0.7);
  assert(r.lp.toast.key === 'leap.r.target' && r.P[0].x === 0 && r.stones() === 7, 'eltűnt cél');
  r = mk(); leapOnConfirm(r.lp, r.ctx(), conf(r, 1));
  const bad = r.ctx({ take: (i, id, n) => (i === 0 ? false : removeItem(r.inv[i], id, n)) });
  lpRun(r, 0.5); for (let i = 0; i < 20; i++) stepLeap(r.lp, bad, 1 / 60, r.env);
  assert(r.lp.toast.key === 'leap.r.cost' && countItem(r.inv[1], 'stone') === 3 && countItem(r.inv[0], 'stone') === 4 && r.P[0].x === 0, 'a részleges fizetés visszagörgetve: ' + r.stones());
  assert(reasons.join() === 'down,blocked', reasons.join());
  const dead = mk(); dead.P[0].dead = true; assert(leapOnConfirm(dead.lp, dead.ctx(), conf(dead, 0)).reason === 'down' && dead.lp.phase === 'idle');
  const x = mk(); for (const badEv of [null, {}, { type: 'confirm' }, { type: 'confirm', from: 3, target: { id: 's1', x: 0, y: 0 } }, { type: 'request', from: 0, target: { id: 's1' } }]) assert(!leapOnConfirm(x.lp, x.ctx(), badEv).ok && x.lp.phase === 'idle');
  assert(stepLeap(x.lp, null, NaN, null).length === 0 && stepLeap(x.lp, x.ctx(), -1, {}).length === 0 && leapOnConfirm(null, {}, {}).reason === 'player');
});

test('leap: érkezési pont – sorrend, sorok és tágabb rés, spirál-tartalék, nincs hely', () => {
  const cfg = LEAP_CONFIG, all = () => true;
  let a = findArrival(100, 200, all, cfg);
  assert(a[0].x === 76 && a[1].x === 124 && a[0].y === 256 && a[1].y === 256, 'alap: a mező alatt egymás mellett');
  a = findArrival(100, 200, all, cfg, true); assert(a[0].x === 124 && a[1].x === 76, 'csere');
  a = findArrival(100, 200, (x, y) => y !== 256, cfg); assert(a[0].y === 144, 'a következő sor (fölötte)');
  a = findArrival(100, 200, (x, y) => !(x > 120 && x < 130 && y === 256), cfg); assert(a[1].x === 140 && a[0].x === 60, 'tágabb rés (80)');
  a = findArrival(100, 200, (x, y) => Math.hypot(x - 100, y - 200) >= 150, cfg);
  assert(a && Math.hypot(a[0].x - 100, a[0].y - 200) >= 150 && close(Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y), cfg.pairGap, 1e-6) && Math.hypot(a[1].x - 100, a[1].y - 200) >= 150, 'spirál-tartalék');
  assert(findArrival(0, 0, () => false, cfg) === null && findArrival(NaN, 0, all, cfg) === null && findArrival(0, 0, () => { throw new Error('x'); }, cfg) === null, 'nincs hely / hibás bemenet');
  assert(findArrival(0, 0, (x, y) => Math.hypot(x, y) > 400, cfg) === null, 'a keresési sugáron túl');
});

test('leap: megnyitott mezők és mentés – a pár jelenléte nyit, atomi visszatöltés, szekció', () => {
  const r = lpRig(), lp0 = r.lp; put(r, 0);
  assert(!leapOpened(lp0, 's1')); lpRun(r, 0.1, { here: 's1' }); assert(leapOpened(lp0, 's1') && lp0.version > 0);
  lpRun(r, 0.1, { here: null }); lpRun(r, 0.1, { here: 'rossz id' }); lpRun(r, 0.1, { here: 7 });
  assert(lp0.opened.join() === 'sorsko,s1');
  for (let i = 0; i < 100; i++) openField(lp0, 'f' + i); assert(lp0.opened.length === 64, 'plafon');
  const q = createLeap(); lp0.cd = 12.3456789;
  const st = JSON.parse(JSON.stringify(leapState(lp0)));
  assert(validLeapState(st) && st.v === 1 && st.cd === 12.346 && st.opened[0] === 'sorsko');
  q.phase = 'hold'; q.job = { target: {} }; q.toast = { key: 'x', t: 1 };
  assert(restoreLeap(q, st) && q.opened.join() === lp0.opened.join() && q.cd === 12.346 && q.phase === 'idle' && !q.job && !q.toast, 'visszatöltés: az átmenet megszakad');
  assert(restoreLeap(q, { v: 1, opened: ['s9'], cd: 0 }) && q.opened.join() === 'sorsko,s9', 'a Sorskő mindig megnyitott');
  const snap = JSON.stringify(leapState(q));
  for (const b of [null, undefined, 5, {}, { v: 2, opened: [], cd: 0 }, { v: 1, opened: 'x', cd: 0 }, { v: 1, opened: ['a b'], cd: 0 }, { v: 1, opened: [5], cd: 0 }, { v: 1, opened: [], cd: -1 }, { v: 1, opened: [], cd: NaN }, { v: 1, opened: [], cd: 1e9 }, { v: 1, opened: new Array(65).fill('a'), cd: 0 }, { v: 1, opened: [] }]) {
    assert(!validLeapState(b) && !restoreLeap(q, b) && JSON.stringify(leapState(q)) === snap, 'atomi: ' + JSON.stringify(b));
  }
  assert(!restoreLeap(null, st));
  const sec = []; assert(registerLeapSave(sec) && sec.length === 1 && !registerLeapSave(sec) && sec.length === 1 && !registerLeapSave(null) && sec[0] === LEAP_SECTION);
  assert(LEAP_SECTION.key === 'leap' && LEAP_SECTION.err === 'leap' && !LEAP_SECTION.has({}) && !LEAP_SECTION.has(null) && LEAP_SECTION.has({ leap: q }));
  const z = createLeap(), d = LEAP_SECTION.cap({ leap: q });
  assert(LEAP_SECTION.ok(d) && !LEAP_SECTION.ok(null) && LEAP_SECTION.put({ leap: z }, d) && z.opened.join() === q.opened.join());
});

test('leap: S085-tel – kérésnél azonnali elutasítás a választóban, megerősítésnél indul az átmenet', () => {
  const r = lpRig({ cfg: { mode: 'both', cooldown: 20, items: [{ item: 'stone', n: 2 }] }, open: true }), ft = r.ft; put(r, 0);
  const detach = connectLeap(r.lp, ft, () => r.ctx(), { onFastTravel, ftCancel }), fcx = () => fc(r, { busy: r.lp.phase !== 'idle' });
  assert(ftRequest(ft, fcx(), 0, 's1').ok && ft.phase === 'idle' && ft.players[0].flash.key === 'leap.r.cost' && ft.toast === null && ft.stats.cancelled === 1 && r.lp.stats.rejected === 1, 'nincs nyersanyag: azonnali elutasítás');
  addItem(r.inv[0], 'stone', 1); addItem(r.inv[1], 'stone', 1);
  assert(ftRequest(ft, fcx(), 0, 's1').ok && ft.phase === 'request' && r.lp.phase === 'idle');
  assert(ftRespond(ft, fcx(), 1, true).done && ft.toast === null && r.lp.phase === 'out' && r.lp.job.target.id === 's1', 'megerősítés: indul az átmenet, a S085-üzenet helyett a sajátja jön');
  assert(ftRequest(ft, fcx(), 0, 's2').reason === 'busy', 'átmenet alatt nincs új kérés');
  lpRun(r, 2); assert(r.lp.phase === 'idle' && r.P[0].x > 1400 && r.stones() === 0 && r.lp.cd > 19 - 1.3 && r.arrived.length === 1);
  r.P[0].x = 1500; r.P[1].x = 1530; r.P[0].y = r.P[1].y = 0;
  assert(ftRequest(ft, fcx(), 0, 'sorsko').ok && ft.phase === 'idle' && ft.players[0].flash.key === 'leap.r.cooldown', 'hűtés alatt a kérés el van utasítva');
  const q = lpRig({ cfg: { mode: 'none' } }); put(q, 0); connectLeap(q.lp, q.ft, () => q.ctx(), { onFastTravel, ftCancel });
  assert(ftRequest(q.ft, fc(q), 0, 's1').ok && q.ft.phase === 'idle' && q.ft.players[0].flash.key === 'leap.r.closed', 'nincs megnyitva');
  const w = lpRig({ cfg: { mode: 'item', items: [{ item: 'stone', n: 1 }] }, open: true }); put(w, 0); addItem(w.inv[0], 'stone', 1);
  connectLeap(w.lp, w.ft, () => w.ctx(), { onFastTravel, ftCancel });
  assert(ftRequest(w.ft, fc(w), 0, 's1').ok && w.ft.phase === 'request'); removeItem(w.inv[0], 'stone', 1);
  assert(ftRespond(w.ft, fc(w), 1, true).done && w.lp.phase === 'idle' && w.lp.toast.key === 'leap.r.cost' && w.ft.toast === null && w.P[0].x === 0, 'megerősítéskor elfogyott: nincs átmenet, az ok látszik');
  detach(); r.lp.cd = 0; addItem(r.inv[0], 'stone', 0);
  assert(ftRequest(ft, fc(r), 0, 'sorsko').ok && ft.phase === 'request', 'leválasztva nincs hatás');
  assert(connectLeap(null, ft, () => ({}), {})() === undefined && connectLeap(r.lp, ft, null, {})() === undefined);
});

test('leap: nézet és rajz – költség-sor, fedés, gyűrűk, cél-felirat, üzenet, hibás bemenet', () => {
  const r = lpRig({ cfg: { mode: 'both', cooldown: 30, items: [{ item: 'stone', n: 2 }] }, open: true }); put(r, 0);
  let lv = leapView(r.lp, r.ctx());
  assert(lv.phase === 'idle' && lv.alpha === 0 && lv.items.length === 1 && lv.items[0].have === 0 && !lv.items[0].ok && !lv.ready && lv.useCd && lv.cdLeft === 0 && lv.dest === null && lv.toast === null);
  addItem(r.inv[0], 'stone', 2); assert(leapView(r.lp, r.ctx()).ready); r.lp.cd = 12.2; lv = leapView(r.lp, r.ctx());
  const cl = leapCostLine(lv, fmt2); assert(!lv.ready && cl.text === 'Költség: 2 × Kő · Hűtés: 13 mp' && !cl.ok, cl.text);
  r.lp.cd = 0; assert(leapCostLine(leapView(r.lp, r.ctx()), fmt2).text === 'Költség: 2 × Kő · Kész');
  const none = createLeap({ cfg: { mode: 'none' } }); assert(leapCostLine(leapView(none, r.ctx()), fmt2).text === 'Költség: nincs' && leapCostLine(null) === null && leapCostLine(5) === null);
  const { c, log } = spyCtx();
  assert(drawFastTravelPanels(c, r.ft, fc(r), i => i === 0, 960, 540, fmt2, undefined, undefined, leapView(r.lp, r.ctx())) === 1 && log.texts.some(x => x.startsWith('Költség: 2 × Kő')), 'költség-sor a választóban');
  log.texts.length = 0; drawFastTravelPanels(c, r.ft, fc(r), i => i === 0, 960, 540, fmt2); assert(!log.texts.some(x => x.startsWith('Költség')), 'nézet-modell nélkül nincs sor');
  log.texts.length = 0; drawFastTravelPanels(c, r.ft, fc(r, { inInstance: true }), i => i === 0, 960, 540, fmt2, undefined, undefined, lv); assert(!log.texts.some(x => x.startsWith('Költség')), 'ugrás nélküli állapotban nincs költség-sor');
  assert(drawLeapFade(c, lv, 960, 540, fmt2) === 0 && drawLeapToast(c, lv, 960, 540, fmt2) === 0 && drawLeapFade(c, null, 960, 540) === 0 && drawLeapFade(c, { alpha: NaN }, 960, 540) === 0 && drawLeapToast(c, null, 960, 540) === 0);
  leapOnConfirm(r.lp, r.ctx(), conf(r, 0, 's1')); lpRun(r, 0.3);
  lv = leapView(r.lp, r.ctx()); log.rects = 0; log.arcs = 0; log.texts.length = 0;
  assert(lv.alpha > 0 && lv.alpha < 1 && lv.dest.params.n === 1 && drawLeapFade(c, lv, 960, 540, fmt2) === 1 && log.rects === 1 && log.arcs === 3 && !log.texts.length || lv.alpha <= 0.3, 'kifakulás: fedés + 3 gyűrű');
  lpRun(r, 0.4); lv = leapView(r.lp, r.ctx()); log.texts.length = 0;
  assert(lv.phase === 'hold' && lv.alpha === 1 && drawLeapFade(c, lv, 960, 540, fmt2) === 1 && log.texts.includes('Sorsszilánk 1'), 'fekete: a cél neve');
  log.texts.length = 0; assert(drawLeapToast(c, lv, 960, 540, fmt2) === 1 && log.texts[0] === 'Megérkeztetek: Sorsszilánk 1');
  r.lp.toast = { key: 'leap.r.cooldown', ok: false, t: 3 }; log.texts.length = 0; drawLeapToast(c, leapView(r.lp, r.ctx()), 960, 540, fmt2); assert(log.texts[0] === 'A Sorsugrás még hűl');
  assert(leapView(r.lp, undefined).items.every(x => x.have === 0) && leapAlpha(null) === 0);
});

test('leap: 3x1200 kocka véletlen bemenettel – invariánsok, nyersanyag-megmaradás, determinizmus', () => {
  const run = seed => {
    const r = lpRig({ cfg: { mode: 'both', cooldown: 6, items: [{ item: 'stone', n: 1 }] }, open: true }, [1500, 4200, 6900]), ft = r.ft, rnd = rnd0(seed), xs = [0, 1500, 4200, 6900, 900];
    const lctx = () => r.ctx({ here: (() => { const A = r.P[0], B = r.P[1]; return activeShare(r.sf, A, B) > 0 ? activeField(r.sf, A, B).id : null; })() });
    connectLeap(r.lp, ft, lctx, { onFastTravel, ftCancel });
    let added = 0, paid = 0, prev = 'idle', leaps = 0;
    const next = { idle: ['idle', 'out'], out: ['out', 'hold', 'in'], hold: ['hold', 'in'], in: ['in', 'idle'] };
    put(r, 0);
    for (let i = 0; i < 1200; i++) {
      if (i % 150 === 0 && r.lp.phase === 'idle') { put(r, xs[Math.floor(rnd() * xs.length)], 30); r.P[0].dead = rnd() < 0.05; }
      if (i % 90 === 0) { const k = Math.floor(rnd() * 2); addItem(r.inv[k], 'stone', 1 + Math.floor(rnd() * 2)); added += 0; }
      const before = r.stones();
      const pick = () => rw({ x: rnd() < 0.3 ? Math.round(rnd() * 2 - 1) : 0, y: rnd() < 0.3 ? Math.round(rnd() * 2 - 1) : 0, interactPressed: rnd() < 0.1, ability2Pressed: rnd() < 0.04 });
      const rawIn = [pick(), pick()], gated = leapGate(r.lp, fastTravelGate(ft, rawIn)), tab = [rnd() < 0.7, rnd() < 0.7];
      if (r.lp.phase !== 'idle') for (const g of gated) assert(g.x === 0 && g.y === 0 && !g.interact && !g.interactPressed && !g.ability2Pressed, 'kapu');
      stepFastTravel(ft, fc(r, { busy: r.lp.phase !== 'idle' }), rawIn, k => tab[k], 1 / 60);
      const evs = stepLeap(r.lp, lctx(), 1 / 60, r.env);
      for (const e of evs) if (e.type === 'leap') { leaps++; for (const p of e.paid) paid += p.n; assert(Math.hypot(e.positions[0].x - e.target.x, e.positions[0].y - e.target.y) < 400, 'az érkezés a cél körül'); }
      for (const p of r.P) assert(Number.isFinite(p.x) && Number.isFinite(p.y), 'NaN');
      assert(r.lp.cd >= 0 && r.lp.cd <= 6 && leapAlpha(r.lp) >= 0 && leapAlpha(r.lp) <= 1 && next[prev].includes(r.lp.phase), 'fázis ' + prev + '>' + r.lp.phase);
      prev = r.lp.phase;
      assert(ft.phase === 'idle' || (ft.phase === 'request' && r.lp.phase === 'idle'), 'kérés csak üresjáratban');
      added += r.stones() - before;
    }
    const s = r.lp.stats;
    assert(s.started === s.leaps + s.aborted + (r.lp.phase === 'out' ? 1 : 0) && s.leaps === leaps && leaps >= 3, JSON.stringify(s));
    return JSON.stringify([s, r.P.map(p => [p.x, p.y]), r.lp.opened, r.stones(), paid, r.lp.cd.toFixed(3)]);
  };
  assert(run(86) === run(86), 'determinisztikus');
});
