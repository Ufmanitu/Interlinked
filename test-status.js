// Státuszhatások (S072) és környezeti veszélyek (S088, 'hazard:' tesztek a fájl végén) tesztjei. Importja: game-hazard.js, render-hazard.js, data-items.js, game-inventory.js, test-index.js, game-status.js, render-status.js, game-health.js, game-player.js, game-encumbrance.js, game-healer.js, game-ability.js, game-registry.js, game-revive.js
import { test, assert, eq, near } from './test-index.js';
import {
  STATUS_IDS, STATUS_DEFS, STATUS_ON_DAMAGE, STATUS_CONFIG, STATUS_TEXTS, sanitizeStatusConfig, createStatuses, onStatus, applyStatus, statusOf, hasStatus,
  listStatuses, effectsOf, cleanseStatuses, clearStatuses, stepStatuses, connectStatuses, applyStatusSpeed, syncStatusesToPlayers,
} from './game-status.js';
import { STATUS_STYLE, STATUS_ICONS, statusLayout, drawStatusIcons, drawDarknessVignette } from './render-status.js';
import { createHealth, createPlayerHealths, applyDamage, killHealth, revive } from './game-health.js';
import { createPlayer } from './game-player.js';
import { syncEncumbrance } from './game-encumbrance.js';
import { HEALER_CONFIG, attachHealer } from './game-healer.js';
import { createAbilitySystem, castAbility, stepAbilities } from './game-ability.js';
import { createCharacterRegistry } from './game-registry.js';
import { HUD_CONFIG, hudLayout, menuLayout, createMenus } from './game-hud.js';
import {
  HAZARD_KINDS, HAZARD_DEFS, HAZARD_CONFIG, HAZARD_ZONES, HAZARD_TEXTS, sanitizeZone, zoneIntensity, createHazards, onHazard, hazardIntensity, hazardProtection,
  stepHazards, relieveHazards, clearHazards, hazardView,
} from './game-hazard.js';
import { HAZARD_STYLE, drawHazardZones, hazardBarRects, drawHazardMeters } from './render-hazard.js';
import { createItemRegistry } from './data-items.js';
import { createInventory, addItem } from './game-inventory.js';

const mk = (o = {}) => {
  const healths = [createHealth({ max: 100, resist: o.resist0 }), createHealth({ max: 100 })];
  const ss = createStatuses({ healths, guard: o.guard, cfg: o.cfg });
  return { ss, healths };
};
function run(ss, secs, dt = 1 / 60) { let t = 0; const ev = []; while (t < secs - 1e-9) { const d = Math.min(dt, secs - t); ev.push(...stepStatuses(ss, d)); t += d; } return ev; }
function lcg(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
function rec() {
  const c = { fills: [], texts: [], depth: 0, bad: 0, fillStyle: '', font: '', globalAlpha: 1 };
  c.save = () => { c.depth++; };
  c.restore = () => { c.depth--; if (c.depth < 0) c.bad++; };
  c.fillRect = (x, y, w, h) => c.fills.push({ x, y, w, h, s: c.fillStyle, a: c.globalAlpha });
  c.fillText = (s, x, y) => c.texts.push({ s, x, y });
  return c;
}
const finite = c => c.fills.every(f => [f.x, f.y, f.w, f.h].every(Number.isFinite)) && c.texts.every(f => Number.isFinite(f.x) && Number.isFinite(f.y));
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('status: adat – 5 státusz, érvényes def-ek, a healer káros-listájával egyezik, HU/EN szövegek és ikonok mindenhez', () => {
  eq(STATUS_IDS.join(), 'burn,freeze,poison,slow,darkness');
  eq([...STATUS_IDS].sort().join(), [...HEALER_CONFIG.harmful].sort().join(), 'a healer harmful listája');
  const orders = new Set();
  for (const id of STATUS_IDS) {
    const d = STATUS_DEFS[id];
    assert(d && d.secs > 0 && d.secs <= d.maxSecs && d.maxStacks >= 1 && ['refresh', 'stack', 'extend'].includes(d.stacking), 'def: ' + id);
    assert(d.speedMul > 0 && d.speedMul <= 1 && d.visionMul > 0 && d.visionMul <= 1, 'szorzók: ' + id);
    assert(Object.isFrozen(d) && Object.isFrozen(d.cancels), 'fagyasztott: ' + id);
    assert(!orders.has(d.order), 'egyedi sorrend'); orders.add(d.order);
    for (const c of d.cancels) assert(STATUS_IDS.includes(c) && c !== id, 'cancels: ' + id);
    if (d.dot) assert(d.dot.dps > 0 && ['fire', 'poison', 'frost', 'dark', 'physical', 'heat'].includes(d.dot.type), 'dot: ' + id);
    assert(/^status\./.test('status.' + id) && STATUS_TEXTS.hu['status.' + id] && STATUS_TEXTS.en['status.' + id], 'szöveg: ' + id);
    const m = STATUS_ICONS[id];
    assert(Array.isArray(m) && m.length === 8 && m.every(r => r.length === 8 && /^[#.]+$/.test(r)) && m.some(r => r.includes('#')), 'ikon: ' + id);
  }
  eq(Object.keys(STATUS_TEXTS.hu).join(), Object.keys(STATUS_TEXTS.en).join(), 'azonos kulcsok');
  for (const [k, v] of Object.entries(STATUS_ON_DAMAGE)) assert(STATUS_IDS.includes(v), 'on-damage: ' + k);
  assert(Object.isFrozen(STATUS_CONFIG) && Object.isFrozen(STATUS_STYLE) && Object.isFrozen(STATUS_DEFS));
  const c = sanitizeStatusConfig({ tick: -1, minSpeedMul: 9, maxDt: NaN, maxEvents: 5.4, x: 1 });
  eq(c.tick, 0.05); eq(c.minSpeedMul, 1); eq(c.maxDt, STATUS_CONFIG.maxDt); eq(c.maxEvents, 5); eq(c.x, undefined);
});

test('status: halmozás – refresh (idő vissza, 1 stack), stack (+1, plafon), extend (idő nő, plafon), a rövidebb nem rövidít', () => {
  const { ss } = mk();
  let r = applyStatus(ss, 0, 'burn'); eq(r.ok, true); eq(r.mode, 'new'); eq(r.stacks, 1); near(r.left, 4);
  run(ss, 3);
  near(statusOf(ss, 0, 'burn').left, 1, 1e-6);
  r = applyStatus(ss, 0, 'burn'); eq(r.mode, 'refresh'); eq(r.stacks, 1); near(r.left, 4);
  r = applyStatus(ss, 0, 'burn', { secs: 1 }); near(r.left, 4, 1e-6, 'rövidebb nem rövidít');
  for (let k = 0; k < 9; k++) applyStatus(ss, 1, 'poison');
  eq(statusOf(ss, 1, 'poison').stacks, STATUS_DEFS.poison.maxStacks, 'stack-plafon');
  eq(applyStatus(ss, 0, 'slow', { stacks: 2 }).stacks, 2);
  eq(applyStatus(ss, 0, 'slow', { stacks: 99 }).stacks, STATUS_DEFS.slow.maxStacks);
  applyStatus(ss, 0, 'freeze'); near(statusOf(ss, 0, 'freeze').left, 3);
  r = applyStatus(ss, 0, 'freeze'); eq(r.mode, 'extend'); near(r.left, 6);
  r = applyStatus(ss, 0, 'freeze'); near(r.left, STATUS_DEFS.freeze.maxSecs, 1e-9, 'extend-plafon');
  assert(!hasStatus(ss, 1, 'freeze') && hasStatus(ss, 0, 'freeze'), 'játékosonként külön');
});

test('status: hibás bemenet – ismeretlen/öröklött id, rossz játékos, NaN/negatív opció, halott cél, immunitás; az állapot nem sérül', () => {
  const { ss, healths } = mk({ guard: (i, id) => (id === 'poison' ? 1 : 0) });
  for (const id of ['nincs', 'toString', '__proto__', 'constructor', '', null, undefined, 5, {}, []]) eq(applyStatus(ss, 0, id).reason, 'bad-status', 'id: ' + String(id));
  for (const i of [-1, 2, 0.5, NaN, '0', null, undefined]) eq(applyStatus(ss, i, 'burn').reason, 'bad-player', 'játékos: ' + String(i));
  for (const o of [{ secs: NaN }, { secs: -1 }, { secs: 0 }, { secs: Infinity }, { stacks: 0 }, { stacks: NaN }, { power: -1 }, { power: NaN }]) eq(applyStatus(ss, 0, 'burn', o).reason, 'bad-opts', JSON.stringify(o));
  eq(applyStatus(ss, 0, 'poison').reason, 'immune');
  killHealth(healths[1]);
  eq(applyStatus(ss, 1, 'burn').reason, 'dead');
  eq(listStatuses(ss, 0).length + listStatuses(ss, 1).length, 0, 'semmi nem került be');
  assert(ss.stats.refused > 15);
  for (const bad of [null, undefined, 5, 'x', {}]) {
    eq(applyStatus(bad, 0, 'burn').ok, false); eq(statusOf(bad, 0, 'burn'), null); eq(listStatuses(bad, 0).length, 0); eq(cleanseStatuses(bad, 0), 0);
    eq(clearStatuses(bad, 0), 0); eq(stepStatuses(bad, 0.1).length, 0); eq(effectsOf(bad, 0).speedMul, 1); eq(applyStatusSpeed(bad, []), 0); eq(syncStatusesToPlayers(bad, []), 0);
  }
  eq(stepStatuses(ss, NaN).length, 0); eq(stepStatuses(ss, -1).length, 0);
});

test('status: védelem (guard) – a hatás ideje (1-r)-szeres; a hibás/kivételt dobó guard nem védi a célt', () => {
  const { ss } = mk({ guard: (i, id) => (id === 'burn' ? 0.5 : id === 'slow' ? NaN : id === 'poison' ? 99 : 0) });
  near(applyStatus(ss, 0, 'burn').left, 2);
  near(applyStatus(ss, 0, 'slow').left, 5);
  eq(applyStatus(ss, 0, 'poison').reason, 'immune', 'a >1 érték 1-re szorul');
  const t = mk({ guard: () => { throw new Error('guard hiba'); } });
  eq(applyStatus(t.ss, 0, 'burn').ok, true); assert(/guard hiba/.test(t.ss.lastError));
});

test('status: egymást oltó hatások – az égés olvasztja a fagyást, a fagyás oltja az égést; esemény jelzi', () => {
  const { ss } = mk(); const evs = []; onStatus(ss, e => evs.push(e));
  applyStatus(ss, 0, 'freeze'); applyStatus(ss, 0, 'burn');
  assert(hasStatus(ss, 0, 'burn') && !hasStatus(ss, 0, 'freeze'));
  applyStatus(ss, 0, 'freeze');
  assert(hasStatus(ss, 0, 'freeze') && !hasStatus(ss, 0, 'burn'));
  eq(evs.filter(e => e.type === 'cancel').map(e => e.id + '<' + e.by).join(), 'freeze<burn,burn<freeze');
  applyStatus(ss, 1, 'burn'); assert(hasStatus(ss, 0, 'freeze') && hasStatus(ss, 1, 'burn'), 'a másik játékos érintetlen');
  eq(ss.stats.cancelled, 2);
});

test('status: időzítő – pontos lejárat, esemény egyszer, a nagy dt korlátos, a lista sorrendje a def.order szerint', () => {
  const { ss } = mk(); const evs = []; onStatus(ss, e => evs.push(e.type + ':' + e.id));
  applyStatus(ss, 0, 'darkness'); applyStatus(ss, 0, 'slow'); applyStatus(ss, 0, 'poison', { secs: 1 });
  eq(listStatuses(ss, 0).map(s => s.id).join(), 'poison,slow,darkness');
  run(ss, 0.9); assert(hasStatus(ss, 0, 'poison'));
  run(ss, 0.2); assert(!hasStatus(ss, 0, 'poison'));
  eq(evs.filter(e => e === 'expire:poison').length, 1);
  run(ss, 4.5); assert(!hasStatus(ss, 0, 'slow') && hasStatus(ss, 0, 'darkness'));
  run(ss, 5.6); eq(listStatuses(ss, 0).length, 0);
  eq(ss.stats.expired, 3);
  applyStatus(ss, 0, 'burn', { secs: 5 }); stepStatuses(ss, 100); // dt <= maxDt (1 mp)
  near(statusOf(ss, 0, 'burn').left, 4, 1e-9);
  const r = listStatuses(ss, 0)[0]; assert(r.ratio > 0 && r.ratio <= 1 && /^#/.test(r.color));
});

test('status: DoT – az égés 4 mp alatt pontosan 12 sebzés, a kocka-hossztól függetlenül; i-frame nem véd; forrás/tag', () => {
  for (const dt of [1 / 60, 1 / 30, 0.37, 0.5]) {
    const { ss, healths } = mk(); const dmg = []; healths[0].listeners.add(e => { if (e.type === 'damage') dmg.push(e); });
    applyStatus(ss, 0, 'burn'); healths[0].invuln = 10;
    run(ss, 4.5, dt);
    near(100 - healths[0].hp, 12, 1e-6, 'dt ' + dt);
    assert(dmg.length >= 1 && dmg.every(e => e.tag === 'status' && e.source === 'status:burn' && e.kind === 'fire'), 'esemény-mezők');
    assert(dmg.length <= 12, 'összevont csapások, nem kockánkénti: ' + dmg.length);
    eq(healths[1].hp, 100, 'a másik játékos érintetlen');
  }
});

test('status: DoT – méreg stackenként dps·stack, power szorzó, ellenállás és immunitás érvényes, a halál törli a státuszokat', () => {
  const a = mk(); applyStatus(a.ss, 0, 'poison', { stacks: 3 }); run(a.ss, 8.2);
  near(100 - a.healths[0].hp, 24, 1e-6, '1 dps · 3 stack · 8 mp');
  const b = mk(); applyStatus(b.ss, 0, 'burn', { power: 2 }); run(b.ss, 4.2);
  near(100 - b.healths[0].hp, 24, 1e-6, 'power 2');
  const c = mk({ resist0: { fire: 0.5 } }); applyStatus(c.ss, 0, 'burn'); run(c.ss, 4.2);
  near(100 - c.healths[0].hp, 6, 1e-6, 'tűz-ellenállás .5');
  const d = mk({ resist0: { fire: 1 } }); applyStatus(d.ss, 0, 'burn'); run(d.ss, 4.2);
  eq(d.healths[0].hp, 100, 'immunitás');
  const e = mk(); e.healths[0].hp = 2; applyStatus(e.ss, 0, 'burn'); applyStatus(e.ss, 0, 'slow');
  const evs = run(e.ss, 2);
  assert(e.healths[0].dead && evs.some(x => x.type === 'dot' && x.killed), 'a DoT megölt');
  eq(listStatuses(e.ss, 0).length, 0, 'halál -> státuszok törölve');
  eq(applyStatus(e.ss, 0, 'burn').reason, 'dead');
  revive(e.healths[0], 0.5); eq(applyStatus(e.ss, 0, 'burn').ok, true, 'élesztés után újra kaphat');
});

test('status: kötés – a sebzés-típus/tag státuszt ad, a DoT nem alakul vissza, a halál töröl, a detach leállít', () => {
  const { ss, healths } = mk(); const off = connectStatuses(ss);
  applyDamage(healths[0], { amount: 1, type: 'physical' }); eq(listStatuses(ss, 0).length, 0, 'fizikai: nincs státusz');
  applyDamage(healths[0], { amount: 1, type: 'heat' }); eq(listStatuses(ss, 0).length, 0, 'hőség: a S088 zónáké');
  applyDamage(healths[0], { amount: 1, type: 'fire' }); assert(hasStatus(ss, 0, 'burn'));
  applyDamage(healths[0], { amount: 1, type: 'frost' }); assert(hasStatus(ss, 0, 'slow'));
  applyDamage(healths[1], { amount: 1, type: 'poison' }); applyDamage(healths[1], { amount: 1, type: 'poison', ignoreInvuln: true }); eq(statusOf(ss, 1, 'poison').stacks, 2);
  applyDamage(healths[1], { amount: 1, type: 'dark' }); assert(hasStatus(ss, 1, 'darkness'));
  applyDamage(healths[0], { amount: 1, type: 'physical', tag: 'freeze', ignoreInvuln: true }); assert(hasStatus(ss, 0, 'freeze') && !hasStatus(ss, 0, 'burn'), 'tag = id közvetlenül');
  const applied = ss.stats.applied;
  run(ss, 3); // a méreg-DoT (tag status) nem ad újabb státuszt / stacket
  eq(statusOf(ss, 1, 'poison').stacks, 2); eq(ss.stats.applied, applied);
  applyDamage(healths[0], { amount: 1000, type: 'fire', ignoreInvuln: true });
  eq(listStatuses(ss, 0).length, 0, 'halál töröl (a sebzés-esemény státusza is)');
  eq(listStatuses(ss, 1).length > 0, true);
  off();
  applyDamage(healths[1], { amount: 1, type: 'fire', ignoreInvuln: true }); assert(!hasStatus(ss, 1, 'burn'), 'detach után nincs kötés');
  assert(typeof connectStatuses(null) === 'function' && typeof connectStatuses({}) === 'function');
  const imm = mk({ resist0: { frost: 1 } }); connectStatuses(imm.ss); applyDamage(imm.healths[0], { amount: 5, type: 'frost' });
  eq(listStatuses(imm.ss, 0).length, 0, 'immunis sebzés: nincs esemény, nincs státusz');
});

test('status: hatás – sebesség stackenként szorzódik, alsó korlát, sötétség látótáv; applyStatusSpeed nem halmozódik kockánként', () => {
  const { ss } = mk();
  eq(effectsOf(ss, 0).speedMul, 1); eq(effectsOf(ss, 0).visionMul, 1); eq(effectsOf(ss, 0).dps, 0);
  applyStatus(ss, 0, 'slow', { stacks: 3 }); near(effectsOf(ss, 0).speedMul, 0.8 ** 3);
  applyStatus(ss, 0, 'freeze'); near(effectsOf(ss, 0).speedMul, STATUS_CONFIG.minSpeedMul, 1e-9, 'alsó korlát (0.512 · 0.4 < 0.25)');
  applyStatus(ss, 1, 'darkness'); near(effectsOf(ss, 1).visionMul, 0.5); near(effectsOf(ss, 1).speedMul, 0.85);
  applyStatus(ss, 1, 'burn'); applyStatus(ss, 1, 'poison', { stacks: 2 }); near(effectsOf(ss, 1).dps, 3 + 2);
  const ps = [createPlayer(0, 0, 0), createPlayer(1, 0, 0)];
  for (let k = 0; k < 50; k++) { syncEncumbrance(ps, [null, null]); applyStatusSpeed(ss, ps); }
  near(ps[0].speedMul, STATUS_CONFIG.minSpeedMul, 1e-9, '50 kocka után sem halmozódik'); near(ps[1].speedMul, 0.85);
  const q = createPlayer(0, 0, 0); q.speedMul = 0.5; applyStatusSpeed(createStatuses(), [q]); near(q.speedMul, 0.5, 1e-12, 'státusz nélkül érintetlen');
  const w = createPlayer(0, 0, 0); w.speedMul = NaN; applyStatusSpeed(ss, [w]); near(w.speedMul, STATUS_CONFIG.minSpeedMul, 1e-9, 'hibás alap -> 1');
  const sy = syncStatusesToPlayers(ss, ps); eq(sy, 2);
  eq(ps[0].statuses.map(s => s.id).join(), 'freeze,slow'); eq(ps[0].statuses[1].stacks, 3); near(ps[1].statusFx.visionMul, 0.5);
  const g = JSON.stringify(ps[0].statuses); assert(!/NaN|null|undefined/.test(g), g);
});

test('status: tisztítás – csak a káros (mind az), részleges lista, esemény, a halott/hibás célon 0; a healer cleanse képesség horgon át', () => {
  const { ss } = mk(); const evs = [];
  onStatus(ss, e => { if (e.type === 'cleanse') evs.push(e.id); });
  for (const id of STATUS_IDS) if (id !== 'freeze') applyStatus(ss, 0, id); // az égés és a fagy nem él együtt
  applyStatus(ss, 1, 'slow');
  eq(listStatuses(ss, 0).length, 4);
  eq(cleanseStatuses(ss, 0, ['slow', 'nincs']), 1); eq(hasStatus(ss, 0, 'slow'), false);
  eq(cleanseStatuses(ss, 0), 3); eq(listStatuses(ss, 0).length, 0);
  eq(hasStatus(ss, 1, 'slow'), true, 'a másik játékos érintetlen');
  eq(cleanseStatuses(ss, 0), 0); eq(cleanseStatuses(ss, 7), 0); eq(cleanseStatuses(ss, 1, 'slow'), 1, 'nem tömb-szűrő -> mind');
  eq(evs.length, 5);
  // healer: a hatókörben lévők státuszai a hookon át tisztulnak
  const reg = createCharacterRegistry(), sys = createAbilitySystem({ reg });
  const players = [createPlayer(0, 100, 100), createPlayer(1, 160, 100)];
  players.forEach(p => { p.class = 'healer'; p.hp = 50; p.hpMax = 100; });
  const t = mk(); applyStatus(t.ss, 0, 'burn'); applyStatus(t.ss, 1, 'poison', { stacks: 2 }); applyStatus(t.ss, 1, 'slow');
  attachHealer(sys, { players, cleanse: (p, info) => cleanseStatuses(t.ss, info.target) });
  castAbility(sys, players, 0, 'cleanse', {});
  stepAbilities(sys, players, [{}, {}], [], 5);
  eq(listStatuses(t.ss, 0).length + listStatuses(t.ss, 1).length, 0, 'a healer mindkét játékost megtisztította');
});

test('status: törlés és események – clearStatuses (játékos/mindkettő), listener-hiba nem állít meg, az eseménynapló korlátos', () => {
  const { ss } = mk(); let calls = 0;
  onStatus(ss, () => { calls++; throw new Error('figyelő-hiba'); });
  const off = onStatus(ss, () => { calls += 100; });
  applyStatus(ss, 0, 'burn'); applyStatus(ss, 1, 'slow'); assert(calls >= 101 && /figyelő-hiba/.test(ss.lastError));
  off(); eq(clearStatuses(ss, 0, 'teszt'), 1); eq(listStatuses(ss, 0).length, 0); eq(listStatuses(ss, 1).length, 1);
  eq(clearStatuses(ss, undefined, 'wipe'), 1); eq(clearStatuses(ss), 0); eq(clearStatuses(ss, 9), 0);
  eq(ss.events[ss.events.length - 1].reason, 'wipe');
  for (let k = 0; k < 300; k++) { applyStatus(ss, 0, 'poison'); cleanseStatuses(ss, 0); }
  assert(ss.events.length <= ss.cfg.maxEvents, 'napló korlátos: ' + ss.events.length);
  assert(typeof onStatus(null, () => {}) === 'function' && typeof onStatus(ss, null) === 'function');
});

test('status: elrendezés – az ikon-sor a HUD fölött (nyitott menünél a menü fölött), a vásznon belül, P2 jobbra igazított', () => {
  const VW = 960, VH = 540;
  for (const idx of [0, 1]) {
    for (const open of [false, true]) {
      const rs = statusLayout(idx, 5, VW, VH, open), hud = hudLayout(idx, VW, VH), menu = menuLayout(idx, VW, VH);
      eq(rs.length, 5);
      for (const r of rs) {
        assert(r.x >= 0 && r.y >= 0 && r.x + r.w <= VW && r.y + r.h <= VH, 'vásznon belül');
        assert(!overlap(r, hud), 'nem takarja a HUD-ot');
        if (open) assert(!overlap(r, menu), 'nem takarja a menüt'); else assert(r.y + r.h <= hud.y, 'a HUD fölött');
      }
      for (let k = 0; k < rs.length; k++) for (let m = k + 1; m < rs.length; m++) assert(!overlap(rs[k], rs[m]), 'ikonok nem fedik egymást');
      if (idx === 0) eq(rs[0].x, hud.x); else eq(rs[0].x + rs[0].w, hud.x + hud.w);
    }
  }
  eq(statusLayout(0, 0, VW, VH, false).length, 0); eq(statusLayout(0, -2, VW, VH, false).length, 0); eq(statusLayout(0, 1.5, VW, VH, false).length, 0); eq(statusLayout(0, 2, NaN, VH, false).length, 0);
});

test('status: rajz – ikonok, stack-szám, villogás, menü-váltás; üres/hibás bemenet nem dob; save/restore egyensúly; a vignetta csak sötétségnél', () => {
  const { ss } = mk(); const ps = [createPlayer(0, 400, 300), createPlayer(1, 500, 300)], menus = createMenus();
  eq(drawStatusIcons(rec(), ss, ps, menus, 960, 540), 0);
  applyStatus(ss, 0, 'burn'); applyStatus(ss, 0, 'poison', { stacks: 3 }); applyStatus(ss, 1, 'darkness');
  const c = rec(); eq(drawStatusIcons(c, ss, ps, menus, 960, 540), 3);
  eq(c.depth, 0); eq(c.bad, 0); assert(finite(c));
  eq(c.texts.map(t => t.s).join(), '3', 'csak a >1 stack kap számot');
  assert(c.fills.length > 3 * 4, 'ikon-pontok is rajzolódtak');
  menus.open[0] = true;
  const o = rec(); eq(drawStatusIcons(o, ss, ps, menus, 960, 540), 3);
  assert(Math.min(...o.fills.map(f => f.y)) < Math.min(...c.fills.map(f => f.y)), 'nyitott menünél feljebb kerül');
  run(ss, 3.7); // a burn lejár, a méreg/sötétség még él -> egy ikon villog az utolsó 1,5 mp-ben
  const b = rec(); drawStatusIcons(b, ss, ps, menus, 960, 540); assert(b.fills.every(f => f.a === 1 || f.a === 0.45));
  for (const bad of [[null, ss, ps, menus, 960, 540], [rec(), null, ps, menus, 960, 540], [rec(), ss, null, menus, 960, 540], [rec(), ss, ps, null, NaN, 540], [rec(), ss, [null, null], menus, 960, 540]]) {
    let n; try { n = drawStatusIcons(...bad); } catch (e) { assert(false, 'dobott: ' + e.message); }
    eq(n >= 0, true);
  }
  // vignetta
  const grads = []; const g = rec();
  g.createRadialGradient = (...a) => { const o2 = { a, stops: [], addColorStop(p, col) { this.stops.push([p, col]); } }; grads.push(o2); return o2; };
  eq(drawDarknessVignette(g, ss, ps, 100, 100, 960, 540), 1);
  eq(grads.length, 1); near(grads[0].a[0], 500 - 100); near(grads[0].a[1], 300 - 100); eq(grads[0].a[0], grads[0].a[3]); near(grads[0].a[5], STATUS_STYLE.vignetteRadius * 0.5);
  assert(grads[0].stops.length === 2 && /^rgba\(0,0,12,0\.\d+\)$/.test(grads[0].stops[1][1]), 'sötétedő szél: ' + grads[0].stops[1][1]);
  eq(drawDarknessVignette(rec(), ss, ps, 0, 0, 960, 540), 0, 'gradiens nélküli ctx');
  eq(drawDarknessVignette(g, createStatuses(), ps, 0, 0, 960, 540), 0, 'nincs sötétség');
  eq(drawDarknessVignette(g, ss, ps, NaN, 0, 960, 540), 0);
  eq(drawDarknessVignette(g, ss, [null, { x: NaN, y: 1 }], 0, 0, 960, 540), 0);
});

test('status: 3600 kockás smoke – két játékos, véletlen sebzés/tisztítás/halál/élesztés; nincs NaN, a sebesség a korláton belül, a lista egyedi és rendezett', () => {
  const rnd = lcg(72), healths = createPlayerHealths([createPlayer(0, 0, 0), createPlayer(1, 0, 0)]);
  const ss = createStatuses({ healths }); connectStatuses(ss);
  const ps = [createPlayer(0, 0, 0), createPlayer(1, 0, 0)];
  const types = ['physical', 'fire', 'frost', 'poison', 'dark', 'heat'];
  let deaths = 0, maxSeen = 0;
  for (let f = 0; f < 3600; f++) {
    for (let i = 0; i < 2; i++) {
      const r = rnd();
      if (r < 0.0008) applyDamage(healths[i], { amount: 60 + rnd() * 40, type: types[Math.floor(rnd() * types.length)], ignoreInvuln: true });
      else if (r < 0.012) applyDamage(healths[i], { amount: 1 + rnd() * 6, type: types[Math.floor(rnd() * types.length)], tag: rnd() < 0.1 ? 'freeze' : undefined });
      else if (r < 0.014) applyStatus(ss, i, STATUS_IDS[Math.floor(rnd() * 5)], { secs: 1 + rnd() * 8, stacks: 1 + Math.floor(rnd() * 3) });
      else if (r < 0.0155) cleanseStatuses(ss, i);
      else if (r < 0.0165 && healths[i].dead) revive(healths[i], 0.5);
      else if (r < 0.0170) healths[i].invuln = 0.5;
    }
    healths.forEach(h => { if (h.dead && !h._c) { h._c = 1; deaths++; } if (!h.dead) h._c = 0; });
    stepStatuses(ss, 1 / 60);
    healths.forEach(h => { if (h.invuln > 0) h.invuln = Math.max(0, h.invuln - 1 / 60); });
    syncEncumbrance(ps, [null, null]); applyStatusSpeed(ss, ps); syncStatusesToPlayers(ss, ps);
    for (let i = 0; i < 2; i++) {
      const h = healths[i], l = listStatuses(ss, i), ids = l.map(s => s.id);
      assert(Number.isFinite(h.hp) && h.hp >= 0 && h.hp <= h.max, 'hp: ' + h.hp);
      assert(new Set(ids).size === ids.length, 'egyedi id-k');
      for (let k = 1; k < l.length; k++) assert(STATUS_DEFS[l[k - 1].id].order < STATUS_DEFS[l[k].id].order, 'rendezett');
      for (const s of l) { assert(Number.isFinite(s.left) && s.left > 0 && s.left <= s.max + 1e-9 && s.stacks >= 1 && s.stacks <= STATUS_DEFS[s.id].maxStacks, 'státusz-mezők'); }
      assert(Number.isFinite(ps[i].speedMul) && ps[i].speedMul >= STATUS_CONFIG.minSpeedMul - 1e-9 && ps[i].speedMul <= 1 + 1e-9, 'speedMul: ' + ps[i].speedMul);
      if (h.dead) eq(l.length, 0, 'halott játékosnak nincs státusza');
      maxSeen = Math.max(maxSeen, l.length);
    }
  }
  assert(deaths > 0 && maxSeen >= 2 && ss.stats.ticks > 20, `a smoke lefedte a kimeneteket: halál ${deaths}, max ${maxSeen}, csapás ${ss.stats.ticks}`);
});

// ---- S088: környezeti veszélyek ----
const Z = (o = {}) => ({ id: 'z1', kind: 'cold', shape: 'circle', x: 0, y: 0, r: 500, intensity: 1, ...o });
function mkh(o = {}) {
  const healths = [createHealth({ max: o.max || 100, resist: o.resist0 }), createHealth({ max: o.max || 100 })];
  const ss = createStatuses({ healths });
  connectStatuses(ss);
  const hz = createHazards({ zones: o.zones || [Z()], anchor: o.anchor, healths, statuses: ss });
  const ps = [createPlayer(0, o.x0 === undefined ? 0 : o.x0, 0), createPlayer(1, 5000, 5000)];
  return { hz, ss, healths, ps };
}
function hrun(h, secs, ctx, dt = 1 / 60) { let t = 0; const ev = []; while (t < secs - 1e-9) { const d = Math.min(dt, secs - t); ev.push(...stepHazards(h.hz, h.ps, d, ctx)); stepStatuses(h.ss, d); t += d; } return ev; }
const cloakReg = createItemRegistry([{ id: 'cloak', stack: 1, weight: 1, value: 1, tags: ['MELEG'] }, { id: 'lamp', stack: 1, weight: 1, value: 1, tags: ['FÁKLYA'] }, { id: 'rock', stack: 9, weight: 1, value: 1, tags: [] }]);
function invWith(...ids) { const inv = createInventory(cloakReg, 8); for (const id of ids) addItem(inv, id, 1); return inv; }

test('hazard: adat – 4 fajta, érvényes def-ek, HU/EN szövegek, a példa-zónák érvényesek', () => {
  eq(HAZARD_KINDS.join(), 'cold,dark,poison,heat');
  const orders = new Set();
  for (const k of HAZARD_KINDS) {
    const d = HAZARD_DEFS[k];
    assert(d && d.warn > 0 && d.warn < d.harm && d.harm <= 1 && d.rate > 0 && d.decay > 0, 'küszöbök: ' + k);
    assert(Object.isFrozen(d) && Object.isFrozen(d.protect) && /^#[0-9a-f]{6}$/.test(d.color), 'fagyasztott/szín: ' + k);
    assert(!orders.has(d.order), 'egyedi sorrend'); orders.add(d.order);
    if (d.status) assert(STATUS_IDS.includes(d.status.id) && d.status.warn >= 1 && d.status.harm >= d.status.warn && d.status.harm <= STATUS_DEFS[d.status.id].maxStacks && d.status.secs > 0, 'státusz: ' + k);
    if (d.dmg) assert(['fire', 'poison', 'frost', 'dark', 'physical', 'heat'].includes(d.dmg.type) && d.dmg.dps > 0, 'sebzés: ' + k);
    assert(d.status || d.dmg, 'van hatása: ' + k);
    for (const p of d.protect) assert(/^[A-ZÁÉÍÓÖŐÚÜŰ_]+$/.test(p.tag) && p.value > 0 && p.value <= 1, 'védelem: ' + k);
    for (const key of ['hazard.' + k, 'hazard.warn.' + k]) assert(HAZARD_TEXTS.hu[key] && HAZARD_TEXTS.en[key], 'szöveg: ' + key);
  }
  eq(Object.keys(HAZARD_TEXTS.hu).join(), Object.keys(HAZARD_TEXTS.en).join(), 'azonos kulcsok');
  assert(Object.isFrozen(HAZARD_CONFIG) && Object.isFrozen(HAZARD_STYLE) && Object.isFrozen(HAZARD_ZONES) && Object.isFrozen(HAZARD_DEFS));
  const hz = createHazards({ anchor: { x: 100, y: 100 } });
  eq(hz.zones.length, HAZARD_ZONES.length, 'minden példa-zóna érvényes'); eq(hz.errors.length, 0);
  eq(new Set(hz.zones.map(z => z.kind)).size, 4, 'fajtánként egy példa');
  assert(hz.zones.every(z => z.x > 100 + 1000 || z.x < 100 - 1000 || z.y > 100 + 1000 || z.y < 100 - 1000), 'a példa-zónák távol a kezdőhelytől');
});

test('hazard: zóna – kör/sáv/téglalap, horgony, hibás és duplikált zóna kiesik', () => {
  const c = sanitizeZone(Z({ x: 10, y: 20, r: 100, band: 40, intensity: 0.5 }), { x: 100, y: 200 });
  eq(c.x, 110); eq(c.y, 220); assert(Object.isFrozen(c));
  near(zoneIntensity(c, 110, 220), 0.5); near(zoneIntensity(c, 110 + 60, 220), 0.5, 1e-9, 'a sáv belső széle'); near(zoneIntensity(c, 110 + 80, 220), 0.25, 1e-9, 'sáv közepe');
  eq(zoneIntensity(c, 110 + 100, 220), 0, 'a határon kívül'); eq(zoneIntensity(c, NaN, 0), 0); eq(zoneIntensity(null, 0, 0), 0);
  const r = sanitizeZone({ id: 'box', kind: 'heat', shape: 'rect', x: 0, y: 0, w: 64, h: 32 });
  eq(zoneIntensity(r, 0, 0), 1); eq(zoneIntensity(r, 63.9, 31.9), 1); eq(zoneIntensity(r, 64, 10), 0); eq(zoneIntensity(r, -1, 10), 0);
  const bad = [null, 5, {}, Z({ id: 'X' }), Z({ id: 'a' }), Z({ kind: 'fire' }), Z({ x: NaN }), Z({ r: 0 }), Z({ r: -3 }), Z({ r: 1e9 }), Z({ intensity: 0 }), Z({ intensity: 1.5 }), Z({ band: -1 }), Z({ shape: 'tri' }),
    { id: 'rr', kind: 'cold', shape: 'rect', x: 0, y: 0, w: 0, h: 5 }, { id: 'rr', kind: 'cold', shape: 'rect', x: 0, y: 0, w: 5, h: NaN }];
  for (const b of bad) eq(sanitizeZone(b), null, 'hibás: ' + JSON.stringify(b));
  eq(sanitizeZone(Z({ band: 9999, r: 50 })).band, 50, 'a sáv a sugárra szorítva');
  const hz = createHazards({ zones: [Z(), Z(), Z({ id: 'z2', kind: 'dark' }), null, Z({ id: 'bad!' })] });
  eq(hz.zones.length, 2); eq(hz.errors.length, 3);
  eq(createHazards({ zones: 'x' }).zones.length, HAZARD_ZONES.length, 'nem tömb -> alap'); eq(createHazards().zones.length, HAZARD_ZONES.length);
  near(hazardIntensity(hz, 0, 0, 'cold'), 1); eq(hazardIntensity(hz, 0, 0, 'poison'), 0); eq(hazardIntensity(hz, 9999, 0, 'cold'), 0); eq(hazardIntensity(hz, 0, 0, 'bogus'), 0); eq(hazardIntensity(null, 0, 0, 'cold'), 0);
});

test('hazard: kitettség – a rate szerint nő, a net-nél megáll, gyenge zóna a küszöb alatt marad, kilépve a decay szerint csökken', () => {
  const h = mkh({ zones: [Z({ intensity: 0.2 })] });
  hrun(h, 3);
  near(h.hz.exposure[0].cold, 0.2, 1e-9, 'a net-nél megáll'); eq(h.hz.stage[0].cold, 0, 'a küszöb (.3) alatt nincs szint');
  eq(h.ss.slots[0].size, 0, 'nincs státusz'); eq(h.healths[0].hp, 100, 'nincs sebzés');
  const g = mkh();
  hrun(g, 1);
  near(g.hz.exposure[0].cold, HAZARD_DEFS.cold.rate, 1e-6, '1 mp = rate');
  hrun(g, 2); near(g.hz.exposure[0].cold, 3 * HAZARD_DEFS.cold.rate, 1e-6);
  hrun(g, 20); near(g.hz.exposure[0].cold, 1, 1e-9, 'teljes zónában 1-ig nő');
  g.ps[0].x = 9000;
  hrun(g, 1); near(g.hz.exposure[0].cold, 1 - HAZARD_DEFS.cold.decay, 1e-6, 'kint csökken');
  hrun(g, 10); eq(g.hz.exposure[0].cold, 0); eq(g.hz.stage[0].cold, 0);
  eq(g.hz.exposure[1].cold, 0, 'a társ messze áll: nincs kitettség'); eq(g.hz.exposure[0].dark, 0, 'más fajta érintetlen');
  const w = mkh({ zones: [Z({ r: 400, band: 400 })], x0: 300 }); hrun(w, 30); near(w.hz.exposure[0].cold, 0.25, 1e-9, 'a sávban a részleges intenzitás a plafon');
});

test('hazard: védelem – tag (tárgy, faj, p.tags), fény, képesség, menedék; 1−Π(1−v); hibás horog = nincs védelem', () => {
  const h = mkh({ zones: [Z(), Z({ id: 'z2', kind: 'dark' })] }), p = h.ps[0];
  const P = (k, ctx) => hazardProtection(h.hz, 0, k, p, ctx);
  eq(P('cold', {}), 0); eq(P('cold'), 0);
  near(P('cold', { inventories: [invWith('cloak'), null] }), 0.6, 1e-9, 'MELEG az inventoryban');
  near(P('cold', { inventories: [invWith('lamp'), null] }), 0.2, 1e-9, 'a fáklya kicsit véd a hideg ellen');
  near(P('cold', { inventories: [invWith('cloak', 'lamp'), null] }), 1 - 0.4 * 0.8, 1e-9, 'két forrás: 1−Π(1−v)');
  near(P('cold', { inventories: [invWith('rock'), null] }), 0, 1e-9, 'tag nélküli tárgy nem véd');
  eq(P('cold', { inventories: [invWith('cloak'), null], tagsOf: () => ['MELEG'] }) , 0.6, 'ugyanaz a tag kétszer nem számít duplán');
  near(P('dark', { tagsOf: i => (i === 0 ? ['SÖTÉTLÁTÁS'] : []) }), 1, 1e-9, 'faj-tag: sötétlátás');
  p.tags = ['FÁKLYA']; near(P('dark', {}), 1, 1e-9, 'p.tags'); p.tags = undefined;
  eq(P('dark', { lit: () => true }), 1, 'a fény teljes védelem'); eq(P('dark', { lit: () => false }), 0); eq(P('dark', { lit: () => 'igen' }), 0, 'csak a true számít');
  eq(P('cold', { lit: () => true }), 0, 'a fény a hideg ellen nem véd');
  near(P('cold', { guard: (i, k) => (k === 'cold' ? 0.5 : 0) }), 0.5, 1e-9, 'képesség/ital horog'); eq(P('poison', { guard: (i, k) => (k === 'cold' ? 0.5 : 0) }), 0);
  near(P('cold', { shelter: () => 0.3, guard: () => 0.5 }), 1 - 0.5 * 0.7, 1e-9, 'menedék + horog');
  eq(P('cold', { guard: () => 7 }), 1, 'a horog-érték 1-re szorítva'); eq(P('cold', { guard: () => -3 }), 0);
  eq(P('cold', { guard: () => NaN, shelter: () => 'x', tagsOf: () => { throw new Error('rossz'); }, inventories: [{ slots: 5 }] }), 0, 'hibás horog nem dob, nincs védelem');
  assert(h.hz.lastError, 'a hibát a lastError őrzi');
  eq(P('bogus', {}), 0); eq(hazardProtection(h.hz, 5, 'cold', p, {}), 0); eq(hazardProtection(h.hz, 0, 'cold', null, {}), 0);
  const e = mkh(); hrun(e, 20, { guard: () => 1 }); eq(e.hz.exposure[0].cold, 0, 'teljes védelem: nincs kitettség');
  const q = mkh(); hrun(q, 20, { inventories: [invWith('cloak'), null] }); near(q.hz.exposure[0].cold, 0.4, 1e-9, 'részleges védelem: a plafon 1−védelem'); eq(q.hz.stage[0].cold, 1, '.4 >= warn .3, de < harm .65');
});

test('hazard: hatások – hideg (lassítás, majd fagy-sebzés), hőség (sebzés + ellenállás), méreg (stackek), sötét (státusz)', () => {
  const c = mkh();
  hrun(c, 2); eq(c.hz.stage[0].cold, 0, '2 mp: .24 < warn');
  hrun(c, 2); eq(c.hz.stage[0].cold, 1); assert(statusOf(c.ss, 0, 'slow') && statusOf(c.ss, 0, 'slow').stacks >= 1, 'lassítás a figyelmeztetésnél'); eq(c.healths[0].hp, 100, 'még nincs sebzés');
  hrun(c, 6); eq(c.hz.stage[0].cold, 2); assert(c.healths[0].hp < 100, 'a kár-szinten sebez'); assert(statusOf(c.ss, 0, 'slow').stacks >= 2);
  const hp = c.healths[0].hp; assert(c.hz.stats.damage > 0);
  eq(c.healths[1].hp, 100, 'a társ érintetlen'); assert(hp > 0);
  const k = mkh({ zones: [Z({ kind: 'heat' })] }); hrun(k, 12);
  eq(k.hz.stage[0].heat, 2); const lost = 100 - k.healths[0].hp; assert(lost > 0, 'hőség-sebzés');
  const r = mkh({ zones: [Z({ kind: 'heat' })], resist0: { heat: 0.5 } }); hrun(r, 12);
  near(100 - r.healths[0].hp, lost / 2, 1.5, 'a Health ellenállása érvényes');
  const i = mkh({ zones: [Z({ kind: 'heat' })] }); i.healths[0].invuln = 60; hrun(i, 12); assert(i.healths[0].hp < 100, 'az i-frame nem véd a hőség ellen');
  const p = mkh({ zones: [Z({ kind: 'poison', intensity: 1 })] }); hrun(p, 8);
  assert(statusOf(p.ss, 0, 'poison') && p.healths[0].hp < 100, 'méreg: státusz + DoT'); hrun(p, 12);
  assert(statusOf(p.ss, 0, 'poison').stacks >= 3 && statusOf(p.ss, 0, 'poison').stacks <= 5, 'a kár-szinten legalább 3 stack: ' + statusOf(p.ss, 0, 'poison').stacks);
  const d = mkh({ zones: [Z({ kind: 'dark' })] }); hrun(d, 3); assert(statusOf(d.ss, 0, 'darkness'), 'sötétség-státusz'); assert(effectsOf(d.ss, 0).visionMul < 1);
  const f = mkh({ zones: [Z({ kind: 'dark' })] }); hrun(f, 30, { lit: () => true }); eq(f.healths[0].hp, 100); eq(f.ss.slots[0].size, 0, 'fénynél nincs sötét-hatás');
  const dead = mkh({ zones: [Z({ kind: 'heat', intensity: 1 })], max: 5 }); hrun(dead, 30);
  assert(dead.healths[0].dead, 'a hőség megölheti'); eq(dead.hz.exposure[0].heat, 0, 'a halott kitettsége nullázódik'); eq(dead.ss.slots[0].size, 0);
  const nos = createHazards({ zones: [Z({ kind: 'heat' })] }); const ps = [createPlayer(0, 0, 0), createPlayer(1, 9e3, 9e3)];
  for (let n = 0; n < 900; n++) stepHazards(nos, ps, 1 / 60); assert(nos.exposure[0].heat > 0.5, 'Health/státusz nélkül is fut');
});

test('hazard: események – enter/leave, szint-váltás hiszterézissel, státusz/sebzés esemény, hibázó figyelő nem állít meg', () => {
  const h = mkh({ zones: [Z({ kind: 'heat' })] }), seen = [];
  onHazard(h.hz, e => seen.push(e)); onHazard(h.hz, () => { throw new Error('figyelő'); }); const off = onHazard(h.hz, () => seen.push({ type: 'x' }));
  off(); eq(onHazard(null, () => {})(), undefined);
  hrun(h, 12);
  eq(seen[0].type, 'enter'); eq(seen[0].kind, 'heat');
  const st = seen.filter(e => e.type === 'stage'); eq(st.map(e => e.to).join(), '1,2', 'felfelé: 0 -> 1 -> 2');
  assert(seen.some(e => e.type === 'status' && e.id === 'slow') && seen.some(e => e.type === 'damage' && e.amount > 0), 'státusz- és sebzés-esemény');
  assert(!seen.some(e => e.type === 'x') && h.hz.lastError === 'figyelő');
  h.ps[0].x = 9000; seen.length = 0; hrun(h, 12);
  assert(seen.some(e => e.type === 'leave') && seen.filter(e => e.type === 'stage').map(e => e.to).join() === '1,0', 'lefelé: 2 -> 1 -> 0: ' + JSON.stringify(seen.filter(e => e.type === 'stage').map(e => e.to)));
  // hiszterézis: a küszöb körül ingadozó net nem villogtat
  const w = mkh({ zones: [Z({ kind: 'cold', intensity: 0.31 })] }); const flips = []; onHazard(w.hz, e => { if (e.type === 'stage') flips.push(e.to); });
  for (let n = 0; n < 600; n++) { w.hz.zones = [Z({ kind: 'cold', intensity: n % 2 ? 0.31 : 0.29 })]; hrun(w, 0.5); }
  assert(flips.length <= 2, 'nincs villogás a küszöbnél: ' + flips.join());
  const v = mkh({ zones: [Z({ kind: 'cold', intensity: 1 })] }); hrun(v, 12); eq(v.hz.stage[0].cold, 2); const hf = []; onHazard(v.hz, e => { if (e.type === 'stage') hf.push(e.to); });
  for (let n = 0; n < 40; n++) { v.hz.zones = [Z({ kind: 'cold', intensity: n % 2 ? 0.66 : 0.63 })]; hrun(v, 1); }
  eq(v.hz.stage[0].cold, 2, 'a kár-szint (harm .65) körül a hiszterézis tartja'); eq(hf.length, 0, 'nincs szint-váltás: ' + hf.join());
  assert(h.hz.events.length <= HAZARD_CONFIG.maxEvents, 'az eseménynapló korlátos');
});

test('hazard: ambient horog (időjárás) – a zónával max-ot ad, hibás érték/kivétel nem dob; relieve és clear', () => {
  const h = mkh({ zones: [Z({ kind: 'cold', intensity: 0.3 })] });
  hrun(h, 30, { ambient: () => ({ cold: 0.8 }) }); near(h.hz.exposure[0].cold, 0.8, 1e-9, 'a nagyobb számít (nem összeg)');
  hrun(h, 30, { ambient: () => ({ cold: 0.1 }) }); near(h.hz.exposure[0].cold, 0.3, 1e-9, 'a zóna marad');
  const a = mkh({ zones: [] }); hrun(a, 30, { ambient: (x, y, i) => (i === 0 ? { heat: 0.5, bogus: 1, dark: 'x', poison: NaN } : null) });
  near(a.hz.exposure[0].heat, 0.5, 1e-9, 'zóna nélkül is csak a horog'); eq(a.hz.exposure[0].dark, 0); eq(a.hz.exposure[0].poison, 0); eq(a.hz.exposure[1].heat, 0, 'a társ nem kap');
  const t = mkh({ zones: [] }); hrun(t, 1, { ambient: () => { throw new Error('rossz'); } }); eq(t.hz.exposure[0].cold, 0); assert(t.hz.lastError, 'ambient-hiba a lastError-ban');
  const r = mkh({ zones: [Z(), Z({ id: 'zp', kind: 'poison' })], max: 5000 }); hrun(r, 20);
  const e0 = r.hz.exposure[0].cold; eq(relieveHazards(r.hz, 0, 0.5, ['poison']), 1); near(r.hz.exposure[0].cold, e0, 1e-12, 'csak a kért fajta'); near(r.hz.exposure[0].poison, Math.max(0, 1 - 0.5 - 0), 0.31);
  eq(relieveHazards(r.hz, 0, 5), 2, 'mind'); eq(r.hz.exposure[0].cold, 0); eq(relieveHazards(r.hz, 0, -1), 0); eq(relieveHazards(r.hz, 7, 1), 0); eq(relieveHazards(null, 0, 1), 0); eq(relieveHazards(r.hz, 0, NaN), 0);
  hrun(r, 20); const cleared = clearHazards(r.hz, 0); assert(cleared >= 2, 'törölt fajták: ' + cleared); eq(r.hz.exposure[0].cold, 0); eq(r.hz.stage[0].cold, 0); eq(r.hz.inside[0].cold, false);
  assert(r.hz.exposure[1].cold === 0, 'társ'); eq(clearHazards(r.hz, 9), 0); eq(clearHazards(null), 0); eq(clearHazards(r.hz), 0, 'a második törlés nem talál semmit');
  eq(stepHazards(r.hz, null, 1, {}).length, 0); eq(stepHazards(r.hz, r.ps, NaN, {}).length, 0); eq(stepHazards(r.hz, r.ps, -1, {}).length, 0); eq(stepHazards(null, r.ps, 1).length, 0);
  eq(stepHazards(r.hz, [{ x: NaN, y: 0 }, null], 1, {}).length, 0, 'hibás játékos kimarad');
});

test('hazard: healer – a tisztítás kitettséget old, a ward-horog véd; nézet és halál-törlés', () => {
  const h = mkh({ zones: [Z({ kind: 'poison' })] }); hrun(h, 10);
  const before = h.hz.exposure[0].poison; assert(before > 0.5);
  const reg = createCharacterRegistry();
  const players = [createPlayer(0, 0, 0), createPlayer(1, 40, 0)]; players[0].class = 'healer'; players[1].class = 'healer';
  const ab = createAbilitySystem({ reg }); const hl = attachHealer(ab, { players, cleanse: (p, info) => { relieveHazards(h.hz, info.target, 0.5, ['poison']); return cleanseStatuses(h.ss, info.target); } });
  assert(hl && typeof hl.detach === 'function');
  const view = hazardView(h.hz, 0); eq(view.length, 1); eq(view[0].kind, 'poison'); eq(view[0].nameKey, 'hazard.poison'); eq(view[0].warnKey, 'hazard.warn.poison'); eq(view[0].stage, 2);
  relieveHazards(h.hz, 0, 0.5, ['poison']); near(h.hz.exposure[0].poison, before - 0.5, 1e-9);
  const g = mkh({ zones: [Z({ kind: 'poison' })] }); hrun(g, 20, { guard: i => (i === 0 ? 0.5 : 0) }); near(g.hz.exposure[0].poison, 0.5, 1e-9, 'ward-jellegű védelem felezi a plafont');
  eq(hazardView(null, 0).length, 0); eq(hazardView(g.hz, 9).length, 0); eq(hazardView(mkh({ zones: [] }).hz, 0).length, 0, 'nincs kitettség -> üres nézet');
  killHealth(g.healths[0]); stepHazards(g.hz, g.ps, 1 / 60, {}); eq(g.hz.exposure[0].poison, 0, 'a halál törli');
  revive(g.healths[0], 0.5); hrun(g, 1); assert(g.hz.exposure[0].poison > 0, 'élesztés után újra gyűlik');
});

test('hazard: rajz – zóna-színezés, sáv-téglalapok, felirat; save/restore egyensúly, nézeten kívül nincs rajz, hibás bemenet', () => {
  const ctx = rec(); ctx.arc = () => { ctx.arcs = (ctx.arcs || 0) + 1; }; ctx.beginPath = () => {}; ctx.fill = () => {}; ctx.strokeStyle = '';
  const h = mkh({ zones: [Z({ x: 100, y: 100, r: 80 }), Z({ id: 'z2', kind: 'heat', shape: 'rect', x: 300, y: 50, w: 64, h: 32 }), Z({ id: 'z3', kind: 'dark', x: 9000, y: 9000 })] });
  eq(drawHazardZones(ctx, h.hz, 0, 0, 480, 270), 2, 'a nézeten kívüli zóna nem rajzolódik'); eq(ctx.arcs, 1); eq(ctx.fills.length, 1); eq(ctx.depth, 0); assert(finite(ctx));
  assert(ctx.fills[0].a > 0 && ctx.fills[0].a <= HAZARD_STYLE.zoneAlpha + 1e-9);
  eq(drawHazardZones(rec(), h.hz, 8800, 8800, 480, 270), 1, 'csak a z3'); eq(drawHazardZones(ctx, null, 0, 0, 1, 1), 0); eq(drawHazardZones(null, h.hz, 0, 0, 1, 1), 0); eq(drawHazardZones(ctx, h.hz, NaN, 0, 1, 1), 0);
  h.ps[0].x = 100; h.ps[0].y = 100; hrun(h, 10);
  const bars = hazardBarRects(h.hz, h.ps[0], 0, 0, 0); eq(bars.length, 1); assert(bars[0].ratio > 0.5 && bars[0].ratio <= 1 && bars[0].w === HAZARD_STYLE.barW && bars[0].stage >= 1);
  assert(bars[0].y > 100 + 12 && bars[0].x < 100, 'a láb alatt, középre igazítva');
  eq(hazardBarRects(h.hz, null, 0, 0, 0).length, 0); eq(hazardBarRects(h.hz, { x: NaN, y: 0 }, 0, 0, 0).length, 0);
  const c2 = rec(); eq(drawHazardMeters(c2, h.hz, h.ps, 0, 0, 480, 270, k => '<' + k + '>'), 1);
  eq(c2.fills.length, 2, 'háttér + kitöltés'); eq(c2.texts.length, 4 - 2, 'árnyék + felirat'); assert(c2.texts[1].s === '<hazard.warn.cold>' && finite(c2) && c2.depth === 0, 'felirat: ' + c2.texts[1].s);
  const c3 = rec(); eq(drawHazardMeters(c3, h.hz, h.ps, 5000, 5000, 480, 270), 0, 'nézeten kívül nincs rajz'); eq(c3.fills.length, 0);
  eq(drawHazardMeters(rec(), h.hz, h.ps, -5000, -5000, 480, 270), 0, 'a nézettől balra/fölfelé álló játékos sem rajzolódik'); for (const [ax, ay] of [[-300, 0], [300, 0], [0, -300], [0, 300]]) eq(drawHazardMeters(rec(), h.hz, h.ps, ax, ay, 200, 200), 0, 'egy tengelyen kívül sem rajzolódik: ' + ax + ',' + ay);
  eq(drawHazardMeters(rec(), h.hz, h.ps, 0, 0, 200, 200), 1, 'a nézetben rajzolódik'); eq(drawHazardMeters(c3, null, h.ps, 0, 0, 1, 1), 0); eq(drawHazardMeters(null, h.hz, h.ps, 0, 0, 1, 1), 0); eq(drawHazardMeters(c3, h.hz, 'x', 0, 0, 1, 1), 0);
  const c4 = rec(); eq(drawHazardMeters(c4, h.hz, h.ps, 0, 0, 480, 270), 1); assert(c4.texts.length === 2 && /hazard|Hideg|Fázol/.test(c4.texts[1].s), 'alap fordító: a t() kulcs vagy szöveg');
});

test('hazard: smoke – 3600 kocka, két bolyongó játékos a zónák között, véletlen védelem/horog: invariánsok és determinizmus', () => {
  function sim(seed) {
    const rnd = lcg(seed), zones = [Z({ r: 300, band: 100 }), Z({ id: 'zd', kind: 'dark', x: 400, y: 0, r: 300 }), Z({ id: 'zp', kind: 'poison', x: 0, y: 400, r: 300, intensity: 0.7 }), Z({ id: 'zh', kind: 'heat', shape: 'rect', x: -400, y: -100, w: 500, h: 300 })];
    const h = mkh({ zones, max: 3000 }); h.ps[0].x = 0; h.ps[1].x = 200; h.ps[1].y = 100;
    const inv = [invWith('cloak'), invWith('lamp')]; let deaths = 0, evs = 0, maxStage = 0;
    for (let f = 0; f < 3600; f++) {
      if (rnd() < 0.0004) relieveHazards(h.hz, Math.floor(rnd() * 2), rnd()); // a beavatkozás a kocka ELEJÉN: a szint-invariáns a léptetés UTÁN áll
      if (rnd() < 0.0002) clearHazards(h.hz, Math.floor(rnd() * 2));
      for (const p of h.ps) { p.x += (rnd() - 0.5) * 12; p.y += (rnd() - 0.5) * 12; p.x = clamp2(p.x, -700, 700); p.y = clamp2(p.y, -500, 700); }
      const ctx = { inventories: rnd() < 0.5 ? inv : undefined, lit: rnd() < 0.3 ? () => rnd() < 0.5 : undefined, guard: rnd() < 0.1 ? () => rnd() * 3 - 1 : undefined, ambient: rnd() < 0.05 ? () => ({ cold: rnd() }) : undefined };
      evs += stepHazards(h.hz, h.ps, 1 / 60, ctx).length; stepStatuses(h.ss, 1 / 60);
      for (const hh of h.healths) { if (hh.dead) { deaths++; revive(hh, 1); } }
      for (let i = 0; i < 2; i++) for (const k of HAZARD_KINDS) {
        const e = h.hz.exposure[i][k], s = h.hz.stage[i][k];
        assert(Number.isFinite(e) && e >= 0 && e <= 1, 'kitettség: ' + e); assert(s === 0 || s === 1 || s === 2, 'szint');
        if (s === 2) assert(e >= HAZARD_DEFS[k].harm - HAZARD_CONFIG.hyst - 1e-9, 'a 2. szint a küszöb körül'); if (s === 0) assert(e < HAZARD_DEFS[k].warn + 1e-9, 'szint 0: ' + e);
        maxStage = Math.max(maxStage, s);
      }
      for (const hh of h.healths) assert(Number.isFinite(hh.hp) && hh.hp >= 0 && hh.hp <= hh.max, 'hp');
    }
    return { deaths, evs, maxStage, hp: h.healths.map(x => Math.round(x.hp * 1000)), ex: h.hz.exposure.map(o => HAZARD_KINDS.map(k => Math.round(o[k] * 1e6))), st: { ...h.hz.stats, damage: Math.round(h.hz.stats.damage * 1000) } };
  }
  const a = sim(88), b = sim(88);
  eq(JSON.stringify(a), JSON.stringify(b), 'determinisztikus');
  assert(a.evs > 20 && a.maxStage === 2 && a.st.pulses > 50 && a.st.damage > 0, 'a smoke lefedte a kimeneteket: ' + JSON.stringify(a.st));
  assert(JSON.stringify(sim(89)) !== JSON.stringify(a), 'más seed, más eredmény');
});
function clamp2(v, a, b) { return v < a ? a : v > b ? b : v; }
