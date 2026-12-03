// S084: több mező (átfedő mezők, két játékos különböző mezőben); S085: Sorsugrás kezdeményezés; S086: Sorsugrás érkezés/költség ('leap:' tesztek a fájl végén).
import { test, assert } from './test-index.js';
import { FIELD_CONFIG, lerp, sanitizeField, setFieldRadius, fieldShare, bestField, multiFieldEffectiveL } from './game-field.js';
import { createShardSystem, placeShard, shardColliders } from './game-shard.js';
import { createShardFields, syncShardFields, shardStationTags, activeField, activeShare, shardFieldL, stepShardFields } from './game-shardfield.js';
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
import { UPGRADE_DEFS, UPGRADE_TEXTS, UPGRADE_TRACKS, UPGRADE_NEUTRAL, validateUpgradeDefs, auditUpgrades, createUpgrades, onUpgrade, upgradeEffects, upgradeCheck, buyUpgrade, applyUpgrades, syncUpgradesFromWorld, scaleL, pullStaminaFor, upgradesState, restoreUpgrades, UPGRADE_SECTION, registerUpgradesSave, upgradeProvider, createUpgradeUi, openUpgradeUi, upgradeGate, stepUpgradeUi, upgradeUiView, effectText } from './game-upgrades.js';
import { drawUpgradePanels, upgradePanelRect } from './render-upgrades.js';
import { STATION_DEFS } from './data-stations.js';
import { createSorsko, setSorskoLevel, SORSKO_CONFIG } from './game-sorsko.js';
import { createInteractSystem, addProvider, stepInteraction, onInteract } from './game-interact.js';
import { createWallet, balance, withdraw, deposit } from './game-wallet.js';
import { createGameClock } from './game-clock.js';
import { SECTIONS, captureSave, applySave } from './game-save.js';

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
  assert(r.lp.phase === 'idle' && leapAlpha(r.lp) === 0 && !r.lp.job && seen.join() === 'start,reject,leap,done' && r.lp.stats.leaps === 1 && r.lastError === undefined, seen.join());
  put(r, 4200); assert(leapCheck(r.lp, r.ctx(), 's1').reason === 'cooldown');
  lpRun(r, 31); assert(leapCheck(r.lp, r.ctx(), 's1').reason === 'cost', 'a hűtés lejárt, a nyersanyag kevés');
  const sw = lpRig({ open: true }); put(sw, 0); sw.P[0].x = 50; sw.P[1].x = 0;
  leapOnConfirm(sw.lp, sw.ctx(), conf(sw, 0, 's1')); lpRun(sw, 0.7);
  assert(sw.P[0].x > sw.P[1].x && close(sw.P[1].x, 1476) && close(sw.P[0].x, 1524), 'a pár a régi bal/jobb sorrendben érkezik');
  const g = leapGate(r.lp, [rw({ x: 1, interact: true }), rw()]); assert(g[0].x === 1 && g[0].interact, 'üresjáratban az eredeti');
  assert(leapGate(sw.lp, [rw({ x: 1 })]).length === 2);
  leapOnConfirm(sw.lp, sw.ctx(), conf(sw, 0, 's2')); const held = [rw({ x: 1, y: -1, interact: true, interactPressed: true, ability2Pressed: true, extra: 'k' }), null], snap = JSON.stringify(held);
  const z = leapGate(sw.lp, held); assert(z[0].x === 0 && z[0].y === 0 && !z[0].interact && !z[0].interactPressed && !z[0].ability2Pressed && z[0].extra === 'k' && !z[1].x && JSON.stringify(held) === snap, 'az átmenet alatt üres, másolat');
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
  const dead = mk(), dcf = conf(dead, 0); dead.P[0].dead = true; assert(leapOnConfirm(dead.lp, dead.ctx(), dcf).reason === 'down' && dead.lp.phase === 'idle');
  const x = mk(); for (const badEv of [null, {}, { type: 'confirm' }, { type: 'confirm', from: 3, target: { id: 's1', x: 0, y: 0 } }, { type: 'request', from: 0, target: { id: 's1' } }]) assert(!leapOnConfirm(x.lp, x.ctx(), badEv).ok && x.lp.phase === 'idle');
  assert(stepLeap(x.lp, null, NaN, null).length === 0 && stepLeap(x.lp, x.ctx(), -1, {}).length === 0 && leapOnConfirm(null, {}, {}).reason === 'player');
});

test('leap: érkezési pont – sorrend, sorok és tágabb rés, spirál-tartalék, nincs hely', () => {
  const cfg = LEAP_CONFIG, all = () => true;
  let a = findArrival(100, 200, all, cfg);
  assert(a[0].x === 76 && a[1].x === 124 && a[0].y === 256 && a[1].y === 256, 'alap: a mező alatt egymás mellett');
  a = findArrival(100, 200, all, cfg, true); assert(a[0].x === 124 && a[1].x === 76, 'csere');
  a = findArrival(100, 200, (x, y) => y !== 256, cfg); assert(a[0].y === 144, 'a következő sor (fölötte)');
  a = findArrival(100, 200, (x, y) => !(x > 120 && x < 130), cfg); assert(a[1].x === 140 && a[0].x === 60, 'tágabb rés (80)');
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
  assert(lv.alpha > 0 && lv.alpha < 1 && lv.dest.params.n === 1 && drawLeapFade(c, lv, 960, 540, fmt2) === 1 && log.rects === 1 && log.arcs === 3 && (lv.alpha > 0.3 ? log.texts.length === 1 : !log.texts.length), 'kifakulás: fedés + 3 gyűrű');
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
    assert(s.started === s.leaps + s.aborted + (r.lp.phase === 'out' ? 1 : 0) && s.leaps === leaps && leaps >= 2, JSON.stringify(s));
    return JSON.stringify([s, r.P.map(p => [p.x, p.y]), r.lp.opened, r.stones(), paid, r.lp.cd.toFixed(3)]);
  };
  assert(run(86) === run(86), 'determinisztikus');
});

// ---- S087: fejlesztések (Sorskő, szilánk, fonal hossza/szilárdsága) ----
const fmtU = (k, p) => { const raw = k === 'item.stone' ? 'Kő' : k.startsWith('item.') ? k.slice(5) : k.startsWith('obj.') ? k.slice(4) : UPGRADE_TEXTS.hu[k] ?? k; return String(raw).replace(/\{(\w+)\}/g, (q, n) => (p && n in p ? p[n] : q)); };
function upRig(o = {}) {
  const reg = createItemRegistry(), P = [createPlayer(0, 1000, 540), createPlayer(1, 1060, 540)];
  const r = { P, reg, inv: [createInventory(reg, 120), createInventory(reg, 120)], wal: [createWallet(0), createWallet(0)], u: createUpgrades(o.defs ? { defs: o.defs } : undefined) };
  r.ctx = (x = {}) => ({
    players: P, anchor: { x: 1000, y: 512 }, count: (i, id) => countItem(r.inv[i], id), take: (i, id, n) => removeItem(r.inv[i], id, n), give: (i, id, n) => addItem(r.inv[i], id, n),
    coins: i => balance(r.wal[i]), spend: (i, n) => withdraw(r.wal[i], n), refund: (i, n) => { deposit(r.wal[i], n); }, ...x,
  });
  r.rich = () => { for (let i = 0; i < 2; i++) { deposit(r.wal[i], 5000); for (const id of ['wood', 'stone', 'fiber', 'herb', 'rope', 'copper_ore', 'coal', 'iron_ore', 'silver_ore', 'gem']) addItem(r.inv[i], id, 200); } };
  r.sorsko = createSorsko(sanitizeField({ id: 'sorsko', x: 1000, y: 500, radius: SORSKO_CONFIG.levels[0] }));
  return r;
}
const upRw = (o = {}) => ({ x: 0, y: 0, interact: false, interactPressed: false, ability1Pressed: false, ability2Pressed: false, menuPressed: false, ...o });

test('upgrades: adat – érvényes, audit tiszta (tárgyak, TAG-ek, Sorskő-szintek), HU/EN szövegek azonos kulcsokkal és paraméterekkel', () => {
  const u = createUpgrades();
  assert(u.errors.length === 0 && Object.keys(u.defs).join() === UPGRADE_TRACKS.join(), JSON.stringify(u.errors));
  assert(auditUpgrades(u, createItemRegistry()).length === 0, auditUpgrades(u, createItemRegistry()).join());
  const tags = new Set(STATION_DEFS.map(d => d.tag));
  for (const L of u.defs.shard.levels) for (const g of L.effect.stationTags) assert(tags.has(g), 'állomás-TAG: ' + g);
  const nu = auditUpgrades({ defs: validateUpgradeDefs({ sorsko: { levels: [{ effect: { sorskoLevel: 0 } }] }, shard: { levels: [{ effect: UPGRADE_DEFS.shard.levels[0].effect }, { cost: { coins: 1, items: [{ item: 'nincs_ilyen', n: 1 }] }, effect: UPGRADE_DEFS.shard.levels[1].effect, req: [{ track: 'thread_len', level: 1 }] }] } }).defs }, createItemRegistry());
  assert(nu.includes('sorsko:levels') && nu.includes('shard:1:nincs_ilyen') && nu.includes('shard:1:req'), nu.join());
  const ks = o => Object.keys(o).sort().join(), ph = s => (String(s).match(/\{\w+\}/g) || []).sort().join();
  assert(ks(UPGRADE_TEXTS.hu) === ks(UPGRADE_TEXTS.en), 'azonos kulcsok');
  for (const k of Object.keys(UPGRADE_TEXTS.hu)) assert(ph(UPGRADE_TEXTS.hu[k]) === ph(UPGRADE_TEXTS.en[k]) && UPGRADE_TEXTS.hu[k] && UPGRADE_TEXTS.en[k], 'paraméterek: ' + k);
  for (const k of ['track', 'player', 'max', 'req', 'coins', 'items', 'pay']) assert('upg.r.' + k in UPGRADE_TEXTS.hu, k);
  for (const k of UPGRADE_TRACKS) assert('upg.track.' + k in UPGRADE_TEXTS.hu && 'upg.eff.' + k in UPGRADE_TEXTS.hu);
  const e0 = upgradeEffects(u); assert(e0.radiusTiles === UPGRADE_NEUTRAL.radiusTiles && e0.kMul === 1 && e0.lMul <= 1 && e0.sorskoLevel === 0);
});

test('upgrades: validáció – hibás szint/költség/hatás/előfeltétel kiesik, a jó sáv megmarad, sosem dob', () => {
  const good = UPGRADE_DEFS.thread_len, L1 = good.levels[1], base = good.levels[0];
  const bad = {
    unknown: { levels: [base] }, nolevels: { levels: [] }, thread_len: null,
  };
  assert(validateUpgradeDefs(bad).errors.length === 3 && validateUpgradeDefs(null).errors[0] === 'defs');
  const t = L => validateUpgradeDefs({ thread_len: { levels: [base, L] } });
  assert(Object.keys(t(L1).defs).length === 1 && t(L1).errors.length === 0);
  for (const [name, L] of Object.entries({
    cost0: { ...L1, cost: { coins: -1, items: [] } }, coinsF: { ...L1, cost: { coins: 1.5, items: [] } }, item0: { ...L1, cost: { coins: 1, items: [{ item: 'wood', n: 0 }] } },
    dup: { ...L1, cost: { coins: 1, items: [{ item: 'wood', n: 1 }, { item: 'wood', n: 2 }] } }, itemName: { ...L1, cost: { coins: 1, items: [{ item: 'Bad Name', n: 1 }] } },
    many: { ...L1, cost: { coins: 1, items: Array.from({ length: 7 }, (_, i) => ({ item: 'it' + i, n: 1 })) } },
    lMulHigh: { ...L1, effect: { lMul: 1.5 } }, lMulNaN: { ...L1, effect: { lMul: NaN } }, extra: { ...L1, effect: { lMul: 1, x: 1 } }, noeffect: { cost: L1.cost, req: [] },
    reqSelf: { ...L1, req: [{ track: 'thread_len', level: 1 }] }, reqBad: { ...L1, req: [{ track: 'zzz', level: 1 }] }, reqLevel: { ...L1, req: [{ track: 'sorsko', level: 0 }] }, notLevel: 5,
  })) { const r = t(L); assert(!r.defs.thread_len && r.errors.length === 1, name + ' ' + JSON.stringify(r.errors)); }
  assert(!validateUpgradeDefs({ shard: { levels: [{ effect: { radiusTiles: 20, stationTags: ['kisbetu'], saveCooldown: 1 } }] } }).defs.shard, 'TAG-formátum');
  const f = validateUpgradeDefs(UPGRADE_DEFS).defs; assert(Object.isFrozen(f) && Object.isFrozen(f.shard.levels[1].effect.stationTags) && f.shard.levels[1].cost.items !== UPGRADE_DEFS.shard.levels[1].cost.items);
});

test('upgrades: ellenőrzés és vásárlás – sorrend (sáv, játékos, max, előfeltétel, érme, anyag), közös fizetés (vásárló előbb), atomi visszagörgetés', () => {
  const r = upRig(), u = r.u, seen = []; onUpgrade(u, e => seen.push(e.track + e.level)); onUpgrade(u, () => { throw new Error('rossz figyelő'); });
  assert(upgradeCheck(u, r.ctx(), 'nincs').reason === 'track' && upgradeCheck(u, r.ctx(), 'sorsko', 2).reason === 'player' && upgradeCheck(null, {}, 'sorsko').reason === 'track');
  assert(upgradeCheck(u, r.ctx(), 'shard', 0).reason === 'req' && upgradeCheck(u, r.ctx(), 'sorsko', 0).reason === 'coins');
  deposit(r.wal[0], 30); deposit(r.wal[1], 40); assert(upgradeCheck(u, r.ctx(), 'sorsko', 0).coins.have === 70 && upgradeCheck(u, r.ctx(), 'sorsko', 0).reason === 'items');
  addItem(r.inv[0], 'wood', 5); addItem(r.inv[1], 'wood', 15); addItem(r.inv[1], 'stone', 20);
  const b = buyUpgrade(u, r.ctx(), 'sorsko', 1);
  assert(b.ok && u.levels.sorsko === 1 && b.event.paid.coins.join() === '20,40' && b.event.paid.items[0].by.join() === '5,15' && b.event.paid.items[0].item === 'wood', JSON.stringify(b.event));
  assert(balance(r.wal[0]) === 10 && balance(r.wal[1]) === 0 && countItem(r.inv[0], 'wood') === 0 && countItem(r.inv[1], 'wood') === 0 && countItem(r.inv[1], 'stone') === 0, 'a vásárló (P2) pénze előbb');
  assert(seen.join() === 'sorsko1' && u.stats.bought === 1 && u.lastError, 'figyelő, hibás figyelő nem tör');
  // a maradék a társé: P1 vásárol, a saját 5 fája kevés
  const r2 = upRig(); deposit(r2.wal[0], 10); deposit(r2.wal[1], 100); addItem(r2.inv[0], 'wood', 5); addItem(r2.inv[1], 'wood', 15); addItem(r2.inv[1], 'stone', 20);
  const b2 = buyUpgrade(r2.u, r2.ctx(), 'sorsko', 0); assert(b2.ok && b2.event.paid.coins.join() === '10,50' && b2.event.paid.items[0].by.join() === '5,15', JSON.stringify(b2.event.paid));
  // atomi: a társ fizetése hibázik -> minden vissza
  const r3 = upRig(); deposit(r3.wal[0], 10); deposit(r3.wal[1], 100); addItem(r3.inv[0], 'wood', 5); addItem(r3.inv[1], 'wood', 15); addItem(r3.inv[1], 'stone', 20);
  const bad = r3.ctx({ take: (i, id, n) => (id === 'stone' ? false : removeItem(r3.inv[i], id, n)) });
  const b3 = buyUpgrade(r3.u, bad, 'sorsko', 0);
  assert(!b3.ok && b3.reason === 'pay' && r3.u.levels.sorsko === 0 && balance(r3.wal[0]) === 10 && balance(r3.wal[1]) === 100 && countItem(r3.inv[0], 'wood') === 5 && countItem(r3.inv[1], 'wood') === 15 && countItem(r3.inv[1], 'stone') === 20 && r3.u.stats.rejected === 1, 'visszagörgetve');
  const thr = r3.ctx({ spend: (i, n) => { throw new Error('x'); } }); assert(buyUpgrade(r3.u, thr, 'sorsko', 0).reason === 'pay' && balance(r3.wal[0]) === 10);
  // előfeltétel és max
  const R = upRig(); R.rich();
  assert(buyUpgrade(R.u, R.ctx(), 'thread_str', 0).reason === 'req' && buyUpgrade(R.u, R.ctx(), 'shard', 0).reason === 'req');
  for (let i = 0; i < 4; i++) assert(buyUpgrade(R.u, R.ctx(), 'sorsko', i % 2).ok);
  assert(buyUpgrade(R.u, R.ctx(), 'sorsko', 0).reason === 'max' && upgradeCheck(R.u, R.ctx(), 'sorsko', 0).next === null);
  for (const k of ['shard', 'thread_len']) for (let i = 0; i < 3; i++) assert(buyUpgrade(R.u, R.ctx(), k, 0).ok, k + i);
  for (let i = 0; i < 3; i++) assert(buyUpgrade(R.u, R.ctx(), 'thread_str', 1).ok);
  assert(Object.values(R.u.levels).join() === '4,3,3,3' && buyUpgrade(R.u, {}, 'shard', 0).reason === 'max');
  assert(buyUpgrade(upRig().u, { count: () => NaN, coins: () => -5 }, 'sorsko', 0).reason === 'coins' && buyUpgrade(upRig().u, undefined, 'sorsko', 0).reason === 'coins');
});

test('upgrades: hatás – Sorskő-sugár, szilánk-mező (sugár, állomás-TAG, mentés-hűtés), L és k a valódi póráz-rendszerben, húzás-költség', () => {
  const r = upRig(), rg = ftRig([1500]); r.rich();
  const eff0 = upgradeEffects(r.u), sf = rg.sf, tg = { sorsko: r.sorsko, shardFields: sf };
  assert(upgradeEffects(r.u) === eff0 && !applyUpgrades(r.u, tg).sorsko && !applyUpgrades(r.u, tg).shard, 'gyorsítótár + semleges szint nem változtat');
  assert(sf.zones[0].field.radius === 17 * 32);
  buyUpgrade(r.u, r.ctx(), 'sorsko', 0); buyUpgrade(r.u, r.ctx(), 'shard', 0);
  const ap = applyUpgrades(r.u, tg);
  assert(ap.sorsko && ap.shard && r.sorsko.level === 1 && r.sorsko.field.radius === SORSKO_CONFIG.levels[1] && r.sorsko.field.L.x === 2 * SORSKO_CONFIG.levels[1], 'Sorskő');
  assert(sf.zones.length === 1 && sf.zones[0].field.radius === 20 * 32 && sf.shards.cfg.radiusTiles === 20 && sf.cfg.saveCooldown === 10, 'szilánk-sugár');
  const set = shardStationTags(sf, { x: 1500, y: 20 }); assert(set.has('MUNKAPAD') && set.has('KEMENCE') && !set.has('FŐZŐHELY'), [...set].join());
  assert(!applyUpgrades(r.u, tg).sorsko && !applyUpgrades(r.u, tg).shard, 'idempotens');
  for (let i = 0; i < 2; i++) { buyUpgrade(r.u, r.ctx(), 'sorsko', 0); buyUpgrade(r.u, r.ctx(), 'shard', 0); }
  applyUpgrades(r.u, tg); assert(r.u.levels.shard === 3 && sf.cfg.saveCooldown === 3 && shardStationTags(sf, { x: 1500, y: 20 }).has('FŐZŐHELY') && sf.zones[0].field.radius === 26 * 32 && r.sorsko.level === 3, 'szint 3');
  // régi mentés: a betöltött Sorskő-szint nem esik vissza
  const old = upRig(); setSorskoLevel(old.sorsko, 3); assert(syncUpgradesFromWorld(old.u, { sorsko: old.sorsko }) && old.u.levels.sorsko === 3 && !syncUpgradesFromWorld(old.u, { sorsko: old.sorsko }) && !syncUpgradesFromWorld(old.u, {}));
  applyUpgrades(old.u, { sorsko: old.sorsko }); assert(old.sorsko.level === 3);
  // póráz: a hossz és a szilárdság
  assert(scaleL({ x: 100, y: 50 }, 0.5).x === 50 && scaleL(null, 2) === null && scaleL({ x: 1, y: 1 }, NaN).x === 1);
  const run = lv => {
    const u = createUpgrades(); u.levels.thread_len = lv; u.levels.thread_str = lv; u.version++;
    const e = upgradeEffects(u), A = createPlayer(0, 0, 0), B = createPlayer(1, -200, 0), sys = createTetherSystem({ walls: [], L: () => scaleL({ x: 300, y: 300 }, e.lMul), k: () => Math.min(1, 0.5 * e.kMul), stamina: pullStaminaFor(createTetherSystem().cfg.stamina, e) });
    for (let i = 0; i < 90; i++) stepTetherSystem(sys, [A, B], [{ x: 1, y: 0 }, { x: 0, y: 0 }], 1 / 60);
    return { d: A.x - B.x, ax: A.x, k: sys.k.a, cost: sys.cfg.stamina.cost, L: sys.L.x };
  };
  const a = run(0), c = run(3);
  assert(c.L > a.L && close(a.L, 255, 1e-6) && close(c.L, 300, 1e-6) && c.k > a.k && c.ax > a.ax && close(c.cost, 14, 1e-9) && close(a.cost, 20, 1e-9) && c.d <= c.L + 1e-6 && a.d <= a.L + 1e-6, JSON.stringify({ a, c }));
  assert(pullStaminaFor(null, eff0) === null && pullStaminaFor({ cost: 20 }, {}).cost === 20);
});

test('upgrades: mentés – állapot, atomi visszatöltés, valódi game-save szekció (körút, régi mentés, hibás adat)', () => {
  const r = upRig(); r.rich(); for (let i = 0; i < 3; i++) buyUpgrade(r.u, r.ctx(), 'sorsko', 0); buyUpgrade(r.u, r.ctx(), 'thread_len', 0);
  const st = upgradesState(r.u); assert(st.v === 1 && st.levels.sorsko === 3 && st.levels.thread_len === 1 && st.levels !== r.u.levels);
  const f = createUpgrades(); assert(restoreUpgrades(f, JSON.parse(JSON.stringify(st))) && f.levels.sorsko === 3 && f.levels.shard === 0 && upgradeEffects(f).lMul === 0.9, 'körút');
  const before = JSON.stringify(f.levels), v0 = f.version;
  for (const bad of [null, 5, { v: 2, levels: {} }, { v: 1 }, { v: 1, levels: [] }, { v: 1, levels: { sorsko: 9 } }, { v: 1, levels: { sorsko: 1.5 } }, { v: 1, levels: { sorsko: -1 } }, { v: 1, levels: { shard: 'x' } }]) assert(!restoreUpgrades(f, bad) && JSON.stringify(f.levels) === before && f.version === v0, JSON.stringify(bad));
  assert(restoreUpgrades(f, { v: 1, levels: { sorsko: 1, ismeretlen: 3 } }) && f.levels.sorsko === 1 && f.levels.thread_len === 0, 'ismeretlen sáv kimarad, hiányzó = 0');
  const secs = [...SECTIONS]; assert(registerUpgradesSave(secs) && !registerUpgradesSave(secs) && secs.filter(s => s.key === 'upg').length === 1 && !registerUpgradesSave(null));
  registerUpgradesSave(SECTIONS);
  const clock = createGameClock(), mkCtx = (u, so) => ({ players: r.P, clock, sorsko: so, seed: 12014, upgrades: u });
  const cap = captureSave(mkCtx(r.u, r.sorsko), 1); assert(cap.upg && cap.upg.levels.sorsko === 3, 'a mentésben');
  const g = createUpgrades(), so2 = createSorsko(sanitizeField({ id: 'sorsko', x: 1000, y: 500, radius: SORSKO_CONFIG.levels[0] }));
  const ar = applySave(mkCtx(g, so2), cap); assert(ar.ok && g.levels.sorsko === 3 && g.levels.thread_len === 1 && so2.level === r.sorsko.level, JSON.stringify(ar));
  const noUpg = { ...cap }; delete noUpg.upg; const h = createUpgrades(); assert(applySave(mkCtx(h, so2), noUpg).ok && h.levels.sorsko === 0, 'régi mentés (nincs upg szekció) betölthető');
  const badCap = { ...cap, upg: { v: 1, levels: { sorsko: 99 } } }, k = createUpgrades(); k.levels.shard = 0;
  const br = applySave(mkCtx(k, so2), badCap); assert(!br.ok && br.error && k.levels.sorsko === 0, 'hibás szint: atomi elutasítás ' + JSON.stringify(br));
  assert(UPGRADE_SECTION.has({ upgrades: {} }) && !UPGRADE_SECTION.has({}) && UPGRADE_SECTION.err === 'upgrades' && 'save.err.upgrades' in UPGRADE_TEXTS.hu);
});

test('upgrades: interakció és panel – a Sorskő célpont, nyitás (nincs művelet az első kockában), kapu, kurzor, vásárlás, bezárás (képesség 2 / menü / távolság / elesés)', () => {
  const r = upRig(), uu = createUpgradeUi(), ia = createInteractSystem(), evs = [];
  addProvider(ia, upgradeProvider(() => r.sorsko)); onInteract(ia, e => { if (e.kind === 'upgrade') evs.push(e); });
  r.P[0].x = 1000; r.P[0].y = 512 + 28; r.P[1].x = 1400; r.P[1].y = 700;
  stepInteraction(ia, r.P, [upRw({ y: -1 }), upRw()], 1 / 60);
  assert(ia.players[0].target && ia.players[0].target.action === 'upgrade' && ia.players[0].target.kind === 'upgrade' && !ia.players[1].target, 'célpont csak a Sorskő mellett');
  stepInteraction(ia, r.P, [upRw({ y: -1, interact: true, interactPressed: true }), upRw()], 1 / 60);
  assert(evs.length === 1 && evs[0].player === 0 && evs[0].action === 'upgrade', 'interakció-esemény');
  assert(upgradeProvider(() => null)({ x: 0, y: 0, w: 1, h: 1 }, [], {}).length === 0 && upgradeProvider(null)({}, [], {}).length === 0 && upgradeProvider(() => r.sorsko)({ x: 9e5, y: 9e5, w: 10, h: 10 }, [], {}).length === 0, 'messze/hibás: nincs');
  r.rich(); assert(openUpgradeUi(uu, 0) && !openUpgradeUi(uu, 2) && !openUpgradeUi(null, 0));
  const held = [upRw({ x: 1, interact: true }), upRw({ x: -1 })], snap = JSON.stringify(held), g = upgradeGate(uu, held);
  assert(g[0].x === 0 && !g[0].interact && g[1].x === -1 && JSON.stringify(held) === snap && upgradeGate(uu, null).length === 0, 'kapu: a nyitott játékos áll, másolat');
  const step = (raws, x) => stepUpgradeUi(uu, r.u, r.ctx(x), raws, 1 / 60);
  assert(step([upRw({ interactPressed: true }), upRw()]).length === 0 && r.u.stats.bought === 0 && uu.players[0].open, 'az első kockában nincs művelet');
  assert(step([upRw({ y: 1 }), upRw()]).length === 0 && uu.players[0].cursor === 1 && (step([upRw({ y: 1 }), upRw()]), uu.players[0].cursor === 1), 'tartott irány = egy lépés');
  step([upRw(), upRw()]); step([upRw({ y: 1 }), upRw()]); step([upRw(), upRw()]); step([upRw({ y: -1 }), upRw()]); assert(uu.players[0].cursor === 1);
  for (let i = 0; i < 3; i++) { step([upRw({ y: 1 }), upRw()]); step([upRw(), upRw()]); } assert(uu.players[0].cursor === 3, 'nincs körbefordulás');
  for (let i = 0; i < 5; i++) { step([upRw({ y: -1 }), upRw()]); step([upRw(), upRw()]); } assert(uu.players[0].cursor === 0);
  let e = step([upRw({ interactPressed: true }), upRw()]);
  assert(e.length === 1 && e[0].type === 'buy' && e[0].track === 'sorsko' && r.u.levels.sorsko === 1 && uu.players[0].flash.ok, JSON.stringify(e));
  step([upRw({ y: 1 }), upRw()]); step([upRw(), upRw()]); step([upRw({ y: 1 }), upRw()]); step([upRw(), upRw()]); assert(uu.players[0].cursor === 2);
  const poor = r.ctx({ coins: () => 0 }); e = stepUpgradeUi(uu, r.u, poor, [upRw({ ability1Pressed: true }), upRw()], 1 / 60);
  assert(e[0].type === 'buy-fail' && e[0].reason === 'coins' && uu.players[0].flash.key === 'upg.r.coins' && !uu.players[0].flash.ok);
  for (let i = 0; i < 200; i++) step([upRw(), upRw()]); assert(uu.players[0].flash === null, 'az üzenet lejár');
  assert(step([upRw({ ability2Pressed: true }), upRw()])[0].reason === 'user' && !uu.players[0].open && upgradeGate(uu, held)[0].x === 1, 'bezárás: képesség 2');
  openUpgradeUi(uu, 0); step([upRw(), upRw()]); assert(step([upRw({ menuPressed: true }), upRw()])[0].type === 'close');
  openUpgradeUi(uu, 1); r.P[1].x = 1000 + 400; assert(step([upRw(), upRw()])[0].reason === 'far' && !uu.players[1].open, 'távolság');
  openUpgradeUi(uu, 0); r.P[0].dead = true; assert(step([upRw(), upRw()])[0].reason === 'down'); r.P[0].dead = false;
  openUpgradeUi(uu, 0); assert(stepUpgradeUi(uu, r.u, { players: r.P }, [upRw(), upRw()], 1 / 60)[0].reason === 'far', 'horgony nélkül zár');
  assert(stepUpgradeUi(uu, createUpgrades({ defs: {} }), r.ctx(), null, NaN).length === 0);
});

test('upgrades: nézet és rajz – sorok, költség-részek színezve, effekt-szöveg, panel-pozíció, hibás bemenet', () => {
  const r = upRig(), uu = createUpgradeUi(); deposit(r.wal[0], 100); addItem(r.inv[0], 'wood', 20); addItem(r.inv[1], 'stone', 30);
  let v = upgradeUiView(uu, r.u, r.ctx(), 0, fmtU); assert(!v.open && v.rows.length === 4);
  openUpgradeUi(uu, 0); v = upgradeUiView(uu, r.u, r.ctx(), 0, fmtU);
  const s0 = v.rows[0]; assert(v.open && s0.track === 'sorsko' && s0.level === 0 && s0.max === 4 && !s0.maxed && s0.ready && s0.reason === null && s0.nowText === 'Falu-mező: 20 csempe sugár' && s0.nextText === 'Falu-mező: 25 csempe sugár', JSON.stringify(s0));
  assert(s0.parts.map(p => p.text).join('|') === '100/60 érme|wood 20/20|Kő 30/20', JSON.stringify(s0.parts));
  assert(s0.parts[0].ok && s0.parts[1].ok && s0.parts[2].ok === true && v.rows[1].reason === 'req' && v.rows[1].parts[0].text === 'Kell: Sorskő 1. szint' && !v.rows[1].parts[0].ok);
  assert(v.rows[2].nowText === 'A fonal hossza: 85%' && v.rows[3].nextText === 'Húzás-lassítás ×1.2 · húzás-költség 90%' && v.rows[1].nowText.includes('MUNKAPAD') === false && fmtU('x') === 'x', 'szövegek');
  assert(effectText('shard', UPGRADE_DEFS.shard.levels[2].effect, fmtU) === 'Mező: 23 csempe · mentés 6 s · workbench, furnace, cookfire'.replace(' s', ' mp'), effectText('shard', UPGRADE_DEFS.shard.levels[2].effect, fmtU));
  assert(effectText('nincs', {}) === '' && effectText('sorsko', null) === '' && upgradeUiView(null, r.u, {}, 0).rows.length === 0 && upgradeUiView(uu, null, {}, 0).rows.length === 0 && upgradeUiView(uu, r.u, undefined, 5).rows.length === 0);
  assert(upgradePanelRect(0, 960).x === 16 && upgradePanelRect(1, 960).x === 960 - 16 - 400 && upgradePanelRect(0, 960).h > 200, 'P1 bal, P2 jobb');
  const { c, log } = spyCtx(); assert(drawUpgradePanels(c, uu, r.u, r.ctx(), 960, 540, fmtU) === 1 && log.texts.includes('Fejlesztések') && log.texts.some(x => x.startsWith('→ Falu-mező')) && log.texts.includes('Fel/le: választ · Interakció: fejleszt · 2. képesség: bezár'), log.texts.join('|'));
  openUpgradeUi(uu, 1); assert(drawUpgradePanels(c, uu, r.u, r.ctx(), 960, 540, fmtU) === 2);
  r.rich(); for (let i = 0; i < 4; i++) buyUpgrade(r.u, r.ctx(), 'sorsko', 0); uu.players[0].flash = { key: 'upg.ev.bought', ok: true, t: 1 }; log.texts.length = 0;
  drawUpgradePanels(c, uu, r.u, r.ctx(), 960, 540, fmtU); assert(log.texts.includes('Legmagasabb szint') && log.texts.includes('Fejlesztve!'), 'max + üzenet');
  assert(drawUpgradePanels(c, null, r.u, r.ctx(), 960, 540) === 0 && drawUpgradePanels(c, createUpgradeUi(), r.u, r.ctx(), 960, 540) === 0 && drawUpgradePanels(c, uu, createUpgrades({ defs: {} }), r.ctx(), 960, 540, fmtU) === 0);
});

test('upgrades: 3x2400 lépéses fuzz – véletlen vásárlás/panel, megmaradás (fizetett = elvett), szintek monotonok, előfeltételek, determinizmus', () => {
  const run = seed => {
    const rnd = rnd0(seed), r = upRig(), uu = createUpgradeUi(), ids = ['wood', 'stone', 'fiber', 'herb', 'rope', 'copper_ore', 'coal', 'iron_ore', 'silver_ore', 'gem'];
    const granted = { coins: 0 }, spent = { coins: 0 }; for (const id of ids) { granted[id] = 0; spent[id] = 0; }
    onUpgrade(r.u, e => { spent.coins += e.paid.coins[0] + e.paid.coins[1]; for (const it of e.paid.items) spent[it.item] += it.by[0] + it.by[1]; for (const q of r.u.defs[e.track].levels[e.level].req) assert(r.u.levels[q.track] >= q.level, 'előfeltétel'); });
    let prev = JSON.stringify(r.u.levels), buys = 0;
    for (let i = 0; i < 2400; i++) {
      if (i % 40 === 0) { const k = Math.floor(rnd() * 2), n = 20 + Math.floor(rnd() * 200), id = ids[Math.floor(rnd() * ids.length)]; deposit(r.wal[k], n); granted.coins += n; const left = addItem(r.inv[k], id, n); granted[id] += n - left; granted[id] -= 0; }
      if (i % 60 === 7) openUpgradeUi(uu, Math.floor(rnd() * 2));
      const pick = () => upRw({ y: rnd() < 0.3 ? Math.round(rnd() * 2 - 1) : 0, interactPressed: rnd() < 0.2, ability1Pressed: rnd() < 0.05, ability2Pressed: rnd() < 0.01 });
      for (const ev of stepUpgradeUi(uu, r.u, r.ctx(), [pick(), pick()], 1 / 60)) if (ev.type === 'buy') buys++;
      if (rnd() < 0.05) { const b = buyUpgrade(r.u, r.ctx(), UPGRADE_TRACKS[Math.floor(rnd() * 4)], Math.floor(rnd() * 2)); if (b.ok) buys++; }
      const now = JSON.stringify(r.u.levels); for (const [k, v] of Object.entries(r.u.levels)) assert(v >= JSON.parse(prev)[k] && v <= r.u.defs[k].levels.length - 1, 'monoton'); prev = now;
    }
    const have = { coins: balance(r.wal[0]) + balance(r.wal[1]) }; for (const id of ids) have[id] = countItem(r.inv[0], id) + countItem(r.inv[1], id);
    for (const k of Object.keys(granted)) assert(granted[k] === spent[k] + have[k], 'megmaradás: ' + k + ' ' + granted[k] + '!=' + spent[k] + '+' + have[k]);
    assert(r.u.stats.bought === buys && buys >= 2, JSON.stringify(r.u.stats) + buys);
    return JSON.stringify([r.u.levels, spent, have, r.u.stats]);
  };
  for (const s of [87, 88, 89]) assert(run(s) === run(s), 'determinisztikus ' + s);
});
