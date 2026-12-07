// Időjárás (S089) tesztjei. Importja: test-index, game-weather, render-weather, game-hazard, game-status, game-health, game-player, tether-logic, game-clock, game-save, game-sorsko, game-field.
import { test, assert, eq, near } from './test-index.js';
import {
  WEATHER_KINDS, WEATHER_DEFS, WEATHER_REGIONS, WEATHER_CONFIG, WEATHER_TEXTS, sanitizeWeatherTable, createWeather, onWeather, stepWeather, setWeather,
  weatherView, weatherAmbient, weatherRelief, applyWeatherSpeed, weatherState, validWeatherState, restoreWeather, WEATHER_SECTION, registerWeatherSave,
} from './game-weather.js';
import { WEATHER_STYLE, lightningFlash, forEachParticle, drawWeather, weatherLabelKeys, drawWeatherLabel } from './render-weather.js';
import { createHazards, stepHazards } from './game-hazard.js';
import { createStatuses, connectStatuses, stepStatuses, statusOf } from './game-status.js';
import { createHealth } from './game-health.js';
import { createPlayer, desiredVelocity } from './game-player.js';
import { computeTether } from './tether-logic.js';
import { createGameClock, stepClock, setClockSpeed, clockInfo } from './game-clock.js';
import { SECTIONS, captureSave, applySave } from './game-save.js';
import { createSorsko, SORSKO_CONFIG } from './game-sorsko.js';
import { sanitizeField } from './game-field.js';

const DAY = 1440;
// Rögzítő ctx: minden rajz-hívást számol (a fillRect-et koordinátával)
function recCtx() {
  const c = { calls: {}, rects: [], fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '', globalAlpha: 1, depth: 0 };
  const rec = n => (...a) => { c.calls[n] = (c.calls[n] || 0) + 1; return a; };
  for (const n of ['beginPath', 'moveTo', 'lineTo', 'stroke', 'arc', 'fill', 'fillText']) c[n] = rec(n);
  c.save = () => { c.depth++; }; c.restore = () => { c.depth--; };
  c.fillRect = (x, y, w, h) => { c.calls.fillRect = (c.calls.fillRect || 0) + 1; c.rects.push({ x, y, w, h, style: c.fillStyle }); };
  return c;
}
// Egy régió végigléptetése napokon át; -> {fajta: játékperc}
function tally(ws, id, days, step = 5) {
  const out = Object.fromEntries(WEATHER_KINDS.map(k => [k, 0]));
  for (let t = 0; t < days * DAY; t += step) { stepWeather(ws, t); out[weatherView(ws, id, t).kind] += step; }
  return out;
}

test('weather: adat, HU/EN szövegek, tábla-tisztítás', () => {
  eq(WEATHER_KINDS.length, 5);
  for (const k of WEATHER_KINDS) { const d = WEATHER_DEFS[k]; assert(d && d.speedMul > 0 && d.speedMul <= 1, k); for (const f of ['rain', 'snow', 'fog', 'dim', 'wind', 'lightning', 'cold', 'dark', 'heatRelief']) assert(d[f] >= 0 && d[f] <= 1, k + '.' + f); }
  for (const k of WEATHER_KINDS) for (const l of ['hu', 'en']) assert(typeof WEATHER_TEXTS[l]['weather.' + k] === 'string' && WEATHER_TEXTS[l]['weather.' + k].trim(), l + ' ' + k);
  eq(Object.keys(WEATHER_TEXTS.hu).sort().join(), Object.keys(WEATHER_TEXTS.en).sort().join(), 'azonos kulcsok');
  for (const k of Object.keys(WEATHER_TEXTS.hu)) assert(!/[{}]/.test(WEATHER_TEXTS.hu[k] + WEATHER_TEXTS.en[k]), 'nincs paraméter: ' + k);
  for (const id of Object.keys(WEATHER_REGIONS)) assert(Object.keys(WEATHER_REGIONS[id]).every(k => WEATHER_KINDS.includes(k)), id);
  const s = sanitizeWeatherTable({ ok: { rain: 2, bogus: 5, snow: -1 }, 'Rossz id': { rain: 1 }, empty: { rain: 0 }, nul: null });
  assert(s.clean.ok && s.clean.ok.rain === 2 && s.clean.ok.snow === undefined && !('bogus' in s.clean.ok), 'tisztított sor');
  assert(s.clean.wild && !s.clean.empty && !s.clean.nul && s.errors.length === 3, JSON.stringify(s.errors));
  assert(sanitizeWeatherTable(null).clean.wild && sanitizeWeatherTable('x').errors.length === 0, 'szemét-bemenet');
});

test('weather: indulás derült, determinisztikus seed szerint, régió-tartalék, átmenet', () => {
  const a = createWeather({ seed: 12014 }), b = createWeather({ seed: 12014 }), c = createWeather({ seed: 7 });
  stepWeather(a, 480);
  const v0 = weatherView(a, 'meadow', 480);
  eq(v0.kind, 'clear'); eq(v0.blend, 1); eq(v0.speedMul, 1); eq(v0.region, 'meadow');
  eq(weatherView(a, 'nincs_ilyen', 480).region, 'wild', 'ismeretlen régió -> wild');
  const v = weatherView(a, null, 480); assert(v.indoor && v.kind === 'clear' && v.speedMul === 1 && v.fx.rain === 0, 'beltér');
  const seq = ws => { const out = []; for (let t = 480; t < 480 + 20 * DAY; t += 10) for (const e of stepWeather(ws, t)) out.push(e.region + e.to + e.t.toFixed(3)); return out.join('|'); };
  const sa = seq(a), sb = seq(b), sc = seq(c);
  assert(sa.length > 0 && sa === sb, 'azonos seed -> azonos sorozat'); assert(sa !== sc, 'más seed -> más sorozat');
  // átmenet: kényszerített vihar, a keverés monoton nő, a trans végén 1
  const w = createWeather({ seed: 1 }); stepWeather(w, 0); assert(setWeather(w, 'forest', 'storm', 100), 'set');
  let prev = -1;
  for (let t = 100; t <= 100 + WEATHER_CONFIG.trans; t += 3) { const x = weatherView(w, 'forest', t); assert(x.blend >= prev - 1e-12, 'monoton'); prev = x.blend; assert(x.speedMul <= 1 && x.speedMul >= WEATHER_DEFS.storm.speedMul - 1e-9, 'kevert sebesség'); }
  const end = weatherView(w, 'forest', 100 + WEATHER_CONFIG.trans); near(end.blend, 1); near(end.speedMul, WEATHER_DEFS.storm.speedMul); near(end.fx.lightning, 1);
  near(weatherView(w, 'forest', 100).fx.rain, 0, 1e-9, 'az átmenet elején még derült');
  assert(!setWeather(w, 'forest', 'tornado', 1) && !setWeather(w, 'forest', 'rain', NaN) && !setWeather(null, 'x', 'rain', 1), 'hibás set');
});

test('weather: régió-függő gyakoriság (erdő ködösebb/esősebb, mint a rét), időtartam-korlátok, események', () => {
  const ws = createWeather({ seed: 99 }), evs = [];
  const off = onWeather(ws, e => evs.push(e)); onWeather(ws, () => { throw new Error('rossz figyelő'); });
  const m = tally(ws, 'meadow', 120), ws2 = createWeather({ seed: 99 }), f = tally(ws2, 'forest', 120);
  const tot = o => Object.values(o).reduce((a, b) => a + b, 0);
  assert(m.clear / tot(m) > f.clear / tot(f), `rét derültebb ${JSON.stringify(m)} / ${JSON.stringify(f)}`);
  assert((f.fog + f.rain) / tot(f) > (m.fog + m.rain) / tot(m), 'erdő ködösebb/esősebb');
  for (const k of WEATHER_KINDS) assert(m[k] > 0, 'rét: minden fajta előfordul: ' + k);
  const wt = createWeather({ seed: 4, regions: { a: { snow: 1 }, b: { fog: 1 } } }); stepWeather(wt, 0); stepWeather(wt, 2 * DAY);
  eq(weatherView(wt, 'a', 2 * DAY).kind, 'snow', 'a régió saját táblája'); eq(weatherView(wt, 'b', 2 * DAY).kind, 'fog'); eq(weatherView(wt, 'meadow', 2 * DAY).region, 'wild', 'a táblában nem szereplő régió -> wild');
  assert(evs.length > 10 && evs.every(e => e.type === 'change' && e.from !== e.to && WEATHER_KINDS.includes(e.to)), 'változás-események');
  assert(ws.lastError === 'rossz figyelő', 'a hibázó figyelő nem állít meg semmit');
  const n = evs.length; off(); stepWeather(ws, 200 * DAY); assert(evs.length === n, 'leiratkozás');
  for (const r of ws.regions.values()) assert(r.next - ws.t <= WEATHER_CONFIG.maxDur + 1e-6 && r.next > ws.t && r.since <= ws.t, 'idő-ablak');
  // egy változás és a következő között legalább minDur telik (régiónként)
  const w3 = createWeather({ seed: 5 }), last = {};
  for (let t = 0; t < 30 * DAY; t += 7) for (const e of stepWeather(w3, t)) { if (last[e.region] !== undefined) assert(e.t - last[e.region] >= WEATHER_CONFIG.minDur - 1e-6, 'minDur'); last[e.region] = e.t; }
});

test('weather: nagy időugrás, visszafelé ugró idő, hibás bemenet nem dob', () => {
  const ws = createWeather({ seed: 3 });
  stepWeather(ws, 0); const ev = stepWeather(ws, 14 * DAY);
  assert(ev.length <= Object.keys(ws.table).length * WEATHER_CONFIG.maxRolls, 'korlátos dobás');
  for (const r of ws.regions.values()) assert(r.next > 14 * DAY && r.since <= 14 * DAY, 'utolérte az időt');
  stepWeather(ws, 1e6); for (const r of ws.regions.values()) assert(r.next > 1e6 && r.next - 1e6 <= WEATHER_CONFIG.maxDur + 1e-6, 'nagyon nagy ugrás: átugrik');
  stepWeather(ws, 100); for (const r of ws.regions.values()) assert(r.since <= 100 && r.next > 100 && r.next - 100 <= WEATHER_CONFIG.maxDur + 1e-6, 'visszafelé: szinkron');
  for (const bad of [NaN, Infinity, -Infinity, '5', null, undefined, 2e9]) eq(stepWeather(ws, bad).length, 0);
  eq(stepWeather(null, 5).length, 0); eq(stepWeather({}, 5).length, 0);
  const v = weatherView(ws, 'meadow', NaN); assert(Number.isFinite(v.speedMul) && Number.isFinite(v.blend), 'NaN idő -> a legutóbbi idő');
  assert(weatherView(null, 'meadow', 5).kind === 'clear', 'null rendszer');
  const cw = createWeather({ cfg: { minDur: -5, maxDur: 'x', trans: 0, start: 'snow', nightCold: 99 } });
  assert(cw.cfg.minDur === WEATHER_CONFIG.minDur && cw.cfg.trans === WEATHER_CONFIG.trans && cw.cfg.start === 'snow' && cw.cfg.nightCold === WEATHER_CONFIG.nightCold, 'konfig-tisztítás');
  stepWeather(cw, 0); eq(weatherView(cw, 'meadow', 0).kind, 'snow', 'start fajta');
});

test('weather: hatás a mozgásra (speedMul) és a veszélyekre (ambient hideg/sötét, eső a hőség ellen)', () => {
  const ws = createWeather({ seed: 1 }); stepWeather(ws, 0);
  setWeather(ws, 'meadow', 'snow', 0); setWeather(ws, 'forest', 'rain', 0);
  const T = WEATHER_CONFIG.trans + 1, vs = [weatherView(ws, 'meadow', T), weatherView(ws, 'forest', T)];
  const P = [createPlayer(0, 0, 0), createPlayer(1, 100, 0)]; P[0].speedMul = 0.5;
  eq(applyWeatherSpeed(P, vs), 2);
  near(P[0].speedMul, 0.5 * WEATHER_DEFS.snow.speedMul); near(P[1].speedMul, WEATHER_DEFS.rain.speedMul);
  const base = Math.hypot(desiredVelocity(createPlayer(0, 0, 0), { x: 1, y: 0 }).x, 0), slow = desiredVelocity(P[1], { x: 1, y: 0 }).x;
  near(slow, base * WEATHER_DEFS.rain.speedMul, 1e-6, 'a játékos lassabban megy');
  eq(applyWeatherSpeed(P, [weatherView(ws, null, T), null]), 0, 'beltér / hiányzó nézet nem lassít');
  eq(applyWeatherSpeed(null, vs), 0);
  const day = weatherAmbient(vs[0], 'day'), night = weatherAmbient(vs[0], 'night');
  near(day.cold, WEATHER_DEFS.snow.cold); assert(night.cold > day.cold && night.cold <= 1, 'éjjel hidegebb');
  eq(weatherAmbient(weatherView(ws, null, T), 'night').cold, 0, 'beltérben nincs');
  near(weatherRelief(vs[1], 'heat'), WEATHER_DEFS.rain.heatRelief); eq(weatherRelief(vs[1], 'cold'), 0); eq(weatherRelief(null, 'heat'), 0);
  // valódi game-hazard: hóesésben (zóna nélkül) a hideg kitettség nő, státusz jön; derült időben nem
  const run = (kind, secs, phase) => {
    const healths = [createHealth({ max: 100 }), createHealth({ max: 100 })], ss = createStatuses({ healths }); connectStatuses(ss);
    const hz = createHazards({ zones: [], healths, statuses: ss }), w = createWeather({ seed: 2 }); stepWeather(w, 0); setWeather(w, 'meadow', kind, -100);
    const ps = [createPlayer(0, 0, 0), createPlayer(1, 50, 0)], ctx = { ambient: (x, y, i) => weatherAmbient(weatherView(w, 'meadow', 0), phase) };
    for (let t = 0; t < secs; t += 1 / 30) { stepHazards(hz, ps, 1 / 30, ctx); stepStatuses(ss, 1 / 30); }
    return { e: hz.exposure[0].cold, st: hz.stage[0].cold, slow: statusOf(ss, 0, 'slow'), hp: healths[0].hp };
  };
  const clear = run('clear', 20, 'day'), snow = run('snow', 20, 'day'), storm = run('storm', 20, 'night');
  eq(clear.e, 0, 'derült: nincs kitettség'); eq(clear.slow, null);
  assert(snow.e > 0.3 && snow.st >= 1 && snow.slow, 'hóesés: figyelmeztetés + lassítás ' + JSON.stringify(snow));
  assert(snow.hp === 100 && snow.st < 2, 'nappali hóesés magában nem sebez');
  assert(storm.e > 0.3 && storm.st >= 1, 'éjjeli vihar: hideg ' + JSON.stringify(storm));
});

test('weather: mentés-körút (game-save szekció), régi mentés, hibás adat atomi elutasítás', () => {
  const sec = []; assert(registerWeatherSave(sec) && !registerWeatherSave(sec) && sec.length === 1 && sec[0] === WEATHER_SECTION, 'idempotens');
  if (!SECTIONS.includes(WEATHER_SECTION)) registerWeatherSave(SECTIONS);
  const ws = createWeather({ seed: 12014 }); for (let t = 0; t < 9 * DAY; t += 13) stepWeather(ws, t);
  setWeather(ws, 'forest', 'fog', 9 * DAY);
  const st = weatherState(ws); assert(validWeatherState(st), 'érvényes'); assert(validWeatherState(JSON.parse(JSON.stringify(st))), 'JSON-körút');
  const ws2 = createWeather({ seed: 1 }); assert(restoreWeather(ws2, JSON.parse(JSON.stringify(st))), 'restore');
  eq(JSON.stringify(weatherState(ws2)), JSON.stringify(st), 'azonos állapot');
  // azonos folytatás
  const ev1 = [], ev2 = [];
  for (let t = 9 * DAY; t < 15 * DAY; t += 11) { ev1.push(...stepWeather(ws, t)); ev2.push(...stepWeather(ws2, t)); }
  eq(JSON.stringify(ev1), JSON.stringify(ev2), 'a betöltött rendszer ugyanúgy folytatódik'); assert(ev1.length > 0, 'van változás');
  for (const bad of [null, 5, {}, { v: 2, rng: 1, regions: {} }, { v: 1, rng: -1, regions: {} }, { v: 1, rng: 1.5, regions: {} }, { v: 1, rng: 1, regions: [] },
    { v: 1, rng: 1, regions: { meadow: { cur: 'lava', prev: 'clear', since: 0, next: 5 } } }, { v: 1, rng: 1, regions: { meadow: { cur: 'rain', prev: 'clear', since: 9, next: 5 } } },
    { v: 1, rng: 1, regions: { meadow: { cur: 'rain', prev: 'clear', since: NaN, next: 5 } } }, { v: 1, rng: 1, regions: { 'Rossz': { cur: 'rain', prev: 'clear', since: 0, next: 5 } } }]) {
    assert(!validWeatherState(bad), 'hibás: ' + JSON.stringify(bad));
    const before = JSON.stringify(weatherState(ws2)); assert(!restoreWeather(ws2, bad) && JSON.stringify(weatherState(ws2)) === before, 'érintetlen');
  }
  // a teljes game-save lánc
  const P = [createPlayer(0, 100, 100), createPlayer(1, 140, 100)], clock = createGameClock();
  const so = () => createSorsko(sanitizeField({ id: 'sorsko', x: 0, y: 0, radius: SORSKO_CONFIG.levels[0] }));
  const cap = captureSave({ players: P, clock, sorsko: so(), seed: 12014, weather: ws }, 1);
  assert(cap.wx && cap.wx.v === 1, 'a mentésben a wx szekció');
  const ws3 = createWeather({ seed: 12014 }), r = applySave({ players: P, clock, sorsko: so(), seed: 12014, weather: ws3 }, JSON.parse(JSON.stringify(cap)));
  assert(r.ok, JSON.stringify(r)); eq(JSON.stringify(weatherState(ws3)), JSON.stringify(weatherState(ws)));
  const old = JSON.parse(JSON.stringify(cap)); delete old.wx;
  const ws4 = createWeather({ seed: 12014 }); stepWeather(ws4, 0); setWeather(ws4, 'meadow', 'storm', 0);
  assert(applySave({ players: P, clock, sorsko: so(), seed: 12014, weather: ws4 }, old).ok && weatherView(ws4, 'meadow', 0).kind === 'storm', 'régi mentés (nincs wx): a munkamenet időjárása marad');
  stepWeather(ws4, clock.t); for (const r of ws4.regions.values()) assert(r.since <= clock.t && r.next > clock.t, 'a betöltött órához szinkronizál');
  assert(restoreWeather(ws4, undefined) && ws4.regions.size === 0, 'restore(undefined): alaphelyzet');
  const bad = JSON.parse(JSON.stringify(cap)); bad.wx.regions.meadow = { cur: 'x' };
  const ws5 = createWeather({ seed: 1 }), r5 = applySave({ players: P, clock, sorsko: so(), seed: 12014, weather: ws5 }, bad);
  assert(!r5.ok && r5.error === 'weather' && ws5.regions.size === 0, 'hibás wx: elutasítás ' + JSON.stringify(r5));
  assert(applySave({ players: P, clock, sorsko: so(), seed: 12014 }, cap).ok, 'weather nélküli ctx: a szekció kimarad');
});

test('weather: rajz (eső/hó/köd/villám), világhoz horgonyzott részecskék, felirat', () => {
  const ws = createWeather({ seed: 1 }); stepWeather(ws, 0);
  const view = k => { setWeather(ws, 'meadow', k, -1000); return weatherView(ws, 'meadow', 0); };
  const c0 = recCtx(); const r0 = drawWeather(c0, view('clear'), 0, 0, 480, 540, 1);
  eq(r0.particles, 0); eq(c0.calls.fillRect || 0, 0, 'derült: nincs rajz'); eq(c0.depth, 0);
  const cr = recCtx(), rr = drawWeather(cr, view('rain'), 100, 200, 480, 540, 2.5);
  assert(rr.particles > 50 && cr.calls.lineTo === rr.particles && cr.calls.stroke === 1 && cr.depth === 0, 'eső: egy path ' + JSON.stringify(rr));
  const cs = recCtx(), rs = drawWeather(cs, view('snow'), 100, 200, 480, 540, 2.5);
  assert(rs.particles > 30 && (cs.calls.fillRect || 0) >= rs.particles, 'hó');
  const cf = recCtx(); drawWeather(cf, view('fog'), 0, 0, 480, 540, 3); assert((cf.calls.arc || 0) > 0 && cf.rects.some(q => q.w === 480 && q.h === 540), 'köd: fátyol + foltok');
  const ci = recCtx(); eq(drawWeather(ci, weatherView(ws, null, 0), 0, 0, 480, 540, 1).particles, 0, 'beltér'); eq(ci.calls.fillRect || 0, 0);
  // villám: determinisztikus, csak viharban, 0..1
  let flashes = 0; for (let t = 0; t < 600; t += 0.05) { const f = lightningFlash(t, 1); assert(f >= 0 && f <= 1, 'tartomány'); if (f > 0) flashes++; eq(lightningFlash(t, 0), 0); }
  assert(flashes > 0, 'van villanás'); eq(lightningFlash(3.3, 1), lightningFlash(3.3, 1));
  // két nézet (osztott képernyő): ugyanaz a világ-pont ugyanott van -> az átfedő sávban azonos részecskék
  const pts = (ox) => { const s = new Set(); forEachParticle('rain', 1, ox, 0, 480, 540, 7.25, (x, y) => { const wx = x + ox; if (wx >= 300 && wx < 400) s.add(Math.round(wx * 100) + ':' + Math.round(y * 100)); }); return s; };
  const A = pts(0), B = pts(250); assert(A.size > 0 && A.size === B.size && [...A].every(k => B.has(k)), 'varratmentes');
  eq(forEachParticle('rain', 1, NaN, 0, 480, 540, 1, () => {}), 0); eq(forEachParticle('rain', 0, 0, 0, 480, 540, 1, () => {}), 0);
  let big = 0; forEachParticle('rain', 1, 0, 0, 1e5, 1e5, 1, () => big++); assert(big <= WEATHER_STYLE.maxParticles, 'plafon');
  // felirat
  const v1 = view('rain'), v2 = weatherView(ws, null, 0);
  eq(weatherLabelKeys([v1, v1]).join(), 'weather.rain'); eq(weatherLabelKeys([v1, v2]).join(), 'weather.rain,weather.indoor'); eq(weatherLabelKeys([]).length, 0);
  for (const k of [...WEATHER_KINDS.map(x => 'weather.' + x), 'weather.indoor']) assert(WEATHER_TEXTS.hu[k] && WEATHER_TEXTS.en[k], k);
  const cl = recCtx(); assert(drawWeatherLabel(cl, 'Eső', 960) && cl.calls.fillText === 2 && cl.depth === 0, 'felirat'); assert(!drawWeatherLabel(cl, '', 960));
});

test('weather: 600 kockás smoke két szkriptelt játékossal (gyorsított óra, póráz + időjárás-lassítás, mentés a 300.-ban -> azonos folytatás)', () => {
  const L = { x: 320, y: 200 }, DT = 1 / 60, regionOf = p => (p.x < 300 ? 'meadow' : 'forest');
  const mk = () => ({ clock: createGameClock(), ws: createWeather({ seed: 12014 }), P: [createPlayer(0, 200, 300), createPlayer(1, 320, 300)] });
  const a = mk(); setClockSpeed(a.clock, 128);
  const inp = (i, f) => (i === 0 ? { x: f < 300 ? 1 : -1, y: f % 200 < 100 ? 0 : 1 } : { x: f < 150 ? -1 : 1, y: f % 240 < 120 ? -1 : 0 });
  let snap = null, b = null, changes = 0;
  const frame = (s, f) => {
    stepClock(s.clock, DT); changes += stepWeather(s.ws, s.clock.t).length;
    const vs = s.P.map(p => weatherView(s.ws, regionOf(p), s.clock.t));
    s.P.forEach(p => { p.speedMul = 1; }); applyWeatherSpeed(s.P, vs);
    const v = s.P.map((p, i) => desiredVelocity(p, inp(i, f)));
    const tt = computeTether({ a: s.P[0], b: s.P[1], va: v[0], vb: v[1], L, k: { a: 0.5, b: 0.5 }, dt: DT });
    s.P[0].x += tt.a.x * DT; s.P[0].y += tt.a.y * DT; s.P[1].x += tt.b.x * DT; s.P[1].y += tt.b.y * DT;
    for (const p of s.P) assert(Number.isFinite(p.x) && Number.isFinite(p.y) && p.speedMul > 0 && p.speedMul <= 1, 'NaN/sebesség ' + f);
    assert(Math.abs(s.P[1].x - s.P[0].x) <= L.x + 1e-6 && Math.abs(s.P[1].y - s.P[0].y) <= L.y + 1e-6, 'póráz ' + f);
    for (const x of vs) assert(WEATHER_KINDS.includes(x.kind) && x.blend >= 0 && x.blend <= 1, 'nézet');
    return vs.map(x => x.kind + x.blend.toFixed(6)).join();
  };
  const trace = [];
  for (let f = 0; f < 600; f++) {
    trace.push(frame(a, f));
    if (f === 299) {
      snap = JSON.parse(JSON.stringify({ w: weatherState(a.ws), t: a.clock.t, P: a.P.map(p => ({ x: p.x, y: p.y })) }));
      b = mk(); setClockSpeed(b.clock, 128); b.clock.t = snap.t; restoreWeather(b.ws, snap.w); b.P.forEach((p, i) => { p.x = snap.P[i].x; p.y = snap.P[i].y; });
    }
    if (f >= 300) eq(frame(b, f), trace[f], 'azonos folytatás ' + f);
  }
  assert(changes > 0, 'a gyorsított órával változott az időjárás');
  assert(clockInfo(a.clock).day >= 1, 'óra');
});
