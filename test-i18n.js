// test-i18n.js – S019: lokalizáció tesztek
import { test, assert } from './test-index.js';
import {
  LANGS, normalizeLang, createI18n, addTexts, hasKey, translate, setLang, toggleLang,
  loadLang, onLangChange, auditTexts, langKeyAction, bindLangKeys, i18n, t, LANG_STORAGE_KEY,
} from './i18n.js';
import { BASE_TEXTS } from './data-text.js';

const mk = (o = {}) => createI18n({ texts: { hu: { a: 'Szia {n}', b: 'Csak HU' }, en: { a: 'Hi {n}' } }, ...o });
const mem = (init) => { const m = new Map(init ? [[LANG_STORAGE_KEY, init]] : []); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), m }; };

test('i18n: normalizeLang', () => {
  assert(normalizeLang('hu') === 'hu' && normalizeLang('EN-us') === 'en', 'felismerés');
  assert(normalizeLang('de') === 'hu' && normalizeLang(5) === 'hu' && normalizeLang(null, null) === null, 'tartalék');
});

test('i18n: fordítás, paraméter, tartalék nyelv, hiányzó kulcs', () => {
  const i = mk();
  assert(translate(i, 'a', { n: 3 }) === 'Szia 3', 'hu + paraméter');
  assert(translate(i, 'a') === 'Szia {n}', 'hiányzó paraméter marad');
  assert(translate(i, 'a', { n: null }) === 'Szia ', 'null -> üres');
  setLang(i, 'en');
  assert(translate(i, 'a', { n: 'X' }) === 'Hi X', 'en');
  assert(translate(i, 'b') === 'Csak HU', 'tartalék: másik nyelv');
  assert(translate(i, 'nincs.ilyen') === 'nincs.ilyen', 'hiányzó kulcs -> a kulcs');
  assert(i.missing.has('en:b') && i.missing.has('en:nincs.ilyen'), 'hiányzók listázva');
  assert(translate(i, 'a', { n: 1 }, 'hu') === 'Szia 1', 'explicit nyelv');
  assert(translate(i, 5) === '' && translate(i, '__proto__') === '__proto__' && translate(i, 'toString') === 'toString', 'hibás/prototípus-kulcs');
});

test('i18n: nyelvváltás, figyelők, tároló', () => {
  const st = mem();
  const i = mk({ storage: st, lang: 'hu' });
  let calls = [];
  const off = onLangChange(i, (to, from) => calls.push(from + '>' + to));
  onLangChange(i, () => { throw new Error('x'); });
  onLangChange(i, (to) => calls.push('3:' + to));
  assert(setLang(i, 'en') === true && i.lang === 'en', 'váltás');
  assert(calls.join() === 'hu>en,3:en', 'a hibázó figyelő nem állítja meg a többit: ' + calls.join());
  assert(st.m.get(LANG_STORAGE_KEY) === 'en', 'mentve');
  assert(setLang(i, 'en') === false && setLang(i, 'xx') === false && i.lang === 'en', 'nincs változás / érvénytelen');
  off(); calls = [];
  assert(toggleLang(i) === 'hu' && calls.length === 1 && calls[0] === '3:hu', 'toggle, leiratkozás');
  const bad = { getItem() { throw new Error('a'); }, setItem() { throw new Error('b'); } };
  const j = mk({ storage: bad });
  assert(loadLang(j) === null && setLang(j, 'en') === true && j.lang === 'en', 'hibázó tároló nem dob');
});

test('i18n: mentett nyelv és böngésző-nyelv indításkor', () => {
  assert(mk({ storage: mem('en') }).lang === 'en', 'mentett');
  assert(mk({ storage: mem('xx'), detect: 'en-GB' }).lang === 'en', 'hibás mentés -> böngésző');
  assert(mk({ detect: 'de-DE' }).lang === 'hu', 'ismeretlen -> hu');
  assert(mk({ lang: 'en', storage: mem('hu') }).lang === 'en', 'explicit lang erősebb');
});

test('i18n: addTexts érvénytelen érték, duplikátum, előtag', () => {
  const i = mk();
  assert(addTexts(i, null) === 0 && addTexts(i, { hu: { x: 5, y: 'ok' } }) === 1, 'csak szöveg kerül be');
  assert(hasKey(i, 'y', 'hu') && !hasKey(i, 'x', 'hu'), 'hasKey');
  addTexts(i, { hu: { y: 'új' } });
  assert(translate(i, 'y') === 'új' && i.dups.includes('hu:y'), 'felülírás + dups');
  addTexts(i, { en: { z: 'Z' } }, 'p.');
  assert(hasKey(i, 'p.z', 'en'), 'előtag');
});

test('i18n: auditTexts', () => {
  const r = auditTexts(mk());
  assert(r.missing.en.includes('b') && r.missing.hu.length === 0 && r.ok === false, 'hiányzó en kulcs');
  const i = createI18n({ texts: { hu: { k: 'a {x}', e: ' ' }, en: { k: 'a {y}', e: 'x' } } });
  const r2 = auditTexts(i);
  assert(r2.params.join() === 'k' && r2.empty.join() === 'hu:e', 'paraméter-eltérés, üres szöveg');
});

test('i18n: az alap szövegek teljesek (HU = EN kulcsok, azonos paraméterek)', () => {
  const r = auditTexts(createI18n({ texts: BASE_TEXTS }));
  assert(r.ok, 'audit: ' + JSON.stringify(r));
  assert(Object.keys(BASE_TEXTS.hu).length >= 25, 'van tartalom');
  for (const l of LANGS) for (const [k, v] of Object.entries(BASE_TEXTS[l])) assert(typeof v === 'string' && v.length > 0, l + ':' + k);
});

test('i18n: globális példány és t()', () => {
  const before = i18n.lang;
  setLang(i18n, 'hu');
  assert(t('act.enter') === 'Belép' && t('clock.day', { n: 3 }) === '3. nap', 'hu');
  setLang(i18n, 'en');
  assert(t('act.enter') === 'Enter' && t('clock.day', { n: 3 }) === 'Day 3', 'en');
  assert(t('clock.phase.dawn') === 'Dawn', 'fázis');
  setLang(i18n, before);
});

test('i18n: billentyű (F8)', () => {
  assert(langKeyAction({ code: 'F8' }) === 'toggle' && langKeyAction({ code: 'F8', ctrlKey: true }) === null && langKeyAction(null) === null, 'action');
  const i = mk({ lang: 'hu' });
  let h = null; const tg = { addEventListener: (n, f) => { h = f; }, removeEventListener: () => { h = null; } };
  const off = bindLangKeys(i, tg);
  h({ code: 'F8' }); assert(i.lang === 'en', 'váltott');
  h({ code: 'KeyA' }); assert(i.lang === 'en', 'más billentyű nem');
  off(); assert(h === null, 'leválasztva');
  assert(typeof bindLangKeys(i, null) === 'function', 'hibás cél nem dob');
});

// ---------- S091: párbeszéd-rendszer (game-dialogue + render-dialogue) tesztjei ('dialogue:') ----------
import { eq } from './test-index.js';
import {
  DIALOGUE_CONFIG, DIALOGUE_DEFS, DIALOGUE_TEXTS, DIALOGUE_SECTION, validateCond, evalCond, validateDialogueDef, createDialogueRegistry, auditDialogues,
  createDialogue, onDialogue, startDialogue, stepDialogue, dialogueGate, dialogueView, dialogueActive, endDialogue, endAllDialogues, setDialogueFlag, dialogueFlag,
  dialogueState, restoreDialogue, validDialogueState, registerDialogueSave,
} from './game-dialogue.js';
import { drawDialogueBoxes, dialogueBoxRect, revealLines, DIALOGUE_STYLE } from './render-dialogue.js';
import { SECTIONS as SAVE_SECTIONS, captureSave, applySave } from './game-save.js';
import { createGameClock } from './game-clock.js';
import { createSorsko, SORSKO_CONFIG } from './game-sorsko.js';
import { sanitizeField } from './game-field.js';
import { createPlayer } from './game-player.js';
import { createTetherSystem, stepTetherSystem } from './tether-system.js';
import { TetherConfig } from './tether-config.js';
import { mulberry32 } from './world-noise.js';

const DT = 1 / 60;
const dlgTr = (k, p) => (DIALOGUE_TEXTS.hu[k] || k).replace(/\{(\w+)\}/g, (m, n) => (p && n in p ? p[n] : m));
const dPl = () => [createPlayer(0, 0, 0), createPlayer(1, 40, 0)];
const dCtx = (extra = {}) => ({ players: dPl(), ...extra });
const dRaw = o => ({ x: 0, y: 0, interactPressed: false, ability1Pressed: false, ability2Pressed: false, menuPressed: false, ...o });
const dPress = (sys, ctx, i, o = { interactPressed: true }) => { const r = [dRaw(), dRaw()]; r[i] = dRaw(o); return stepDialogue(sys, ctx, r, DT); };
const dIdle = (sys, ctx, n = 1) => { for (let k = 0; k < n; k++) stepDialogue(sys, ctx, [dRaw(), dRaw()], DT); };
const dOpen = (sys, ctx, i, id, opts) => { const r = startDialogue(sys, ctx, i, id, opts); if (r.ok) dIdle(sys, ctx); return r; }; // a megnyitó kocka (fresh) lepörög

test('dialogue: adat, nyilvántartás, HU/EN szövegek (hiányzó/hosszú/paraméter-eltérés), elérhetetlen csomópont nincs', () => {
  const reg = createDialogueRegistry(); eq(reg.errors.length, 0, JSON.stringify(reg.errors)); eq(reg.dups.length, 0); assert(reg.dialogues.size >= 2);
  eq(auditDialogues(reg, DIALOGUE_TEXTS).join(), '', 'audit');
  const i = createI18n({ texts: DIALOGUE_TEXTS, lang: 'hu' }), a = auditTexts(i); assert(a.ok, JSON.stringify(a));
  const bad = { hu: { ...DIALOGUE_TEXTS.hu }, en: { ...DIALOGUE_TEXTS.en } }; delete bad.en['dlg.demo_elder.back']; bad.hu['dlg.demo_elder.late'] = 'x'.repeat(181);
  const au = auditDialogues(reg, bad); assert(au.includes('text:en:dlg.demo_elder.back') && au.includes('long:hu:dlg.demo_elder.late'), au.join());
  const orphan = createDialogueRegistry([{ id: 'orph', nameKey: 'k.n', start: 'a', nodes: { a: { text: 'k.a' }, b: { text: 'k.b' } } }]);
  assert(auditDialogues(orphan, { hu: {}, en: {} }).includes('unreachable:orph:b'));
});
test('dialogue: validáció – hibás definíciók kiesnek, a jó átmegy, sosem dob', () => {
  const ok = (extra = {}, nodes) => ({ id: 'tdlg', nameKey: 'k.n', start: 'a', nodes: nodes || { a: { text: 'k.a', next: 'b' }, b: { text: 'k.b' } }, ...extra });
  assert(validateDialogueDef(ok()).ok);
  const cases = [
    [null, 'id'], [ok({ id: 'X' }), 'id'], [ok({ nameKey: '1x' }), 'nameKey'], [ok({ nodes: {} }), 'nodes'], [ok({ nodes: [] }), 'nodes'], [ok({ start: 'zz' }), 'start'], [ok({ start: [] }), 'start'],
    [ok({ start: [{ if: { who: 0 }, node: 'a' }] }), 'start'], [ok({ start: [{ if: { who: 5 }, node: 'a' }, { node: 'a' }] }), 'start'],
    [ok({}, { a: { text: 'k.a', next: 'nincs' } }), 'node:a:goto'], [ok({}, { a: { speaker: 'x', text: 'k.a' } }), 'node:a:speaker'], [ok({}, { a: { text: 'rossz kulcs' } }), 'node:a:text'],
    [ok({}, { a: { text: ['k.1', 'k.2', 'k.3', 'k.4', 'k.5'] } }), 'node:a:text'], [ok({}, { a: { choices: [{ text: 'k.c' }] } }), 'node:a:choices'],
    [ok({}, { a: { text: 'k.a', choices: [] } }), 'node:a:choices'], [ok({}, { a: { text: 'k.a', choices: Array(7).fill({ text: 'k.c' }) } }), 'node:a:choices'],
    [ok({}, { a: { text: 'k.a', choices: [{ text: 'k.c', if: { flag: 'Rossz' } }] } }), 'node:a:choices'], [ok({}, { a: { text: 'k.a', branch: [{ goto: 'a' }] } }), 'node:a:branch'],
    [ok({}, { a: { on: [{ flag: 'x', value: {} }] , text: 'k.a' } }), 'node:a:on'], [ok({}, { a: { on: [{ act: 'Rossz' }], text: 'k.a' } }), 'node:a:on'], [ok({}, { a: { on: [{ foo: 1 }], text: 'k.a' } }), 'node:a:on'],
    [ok({}, { a: { text: 'k.a', params: { x: { bad: 1 } } } }), 'node:a:params'], [ok({}, { a: { next: 'b' }, b: { next: 'a' } }), 'loop'], [ok({}, { a: { branch: [{ goto: 'a' }] } }), 'loop'],
    [ok({}, { a: { text: 'k.a', on: Array(9).fill({ flag: 'x', value: 1 }) } }), 'node:a:on'],
  ];
  for (const [d, err] of cases) { const r = validateDialogueDef(d); assert(!r.ok && r.error === err, JSON.stringify(d) + ' -> ' + r.error + ' (várt ' + err + ')'); }
  for (const g of [undefined, 5, 'x', [], {}]) assert(!validateDialogueDef(g).ok);
  const reg = createDialogueRegistry([ok(), ok({ id: 'rossz', start: 'nincs' }), ok()]); eq(reg.dialogues.size, 1); eq(reg.errors.join(), 'rossz:start'); eq(reg.dups.join(), 'tdlg');
});
test('dialogue: feltételek – minden alak, hibás bemenet = hamis, horgok hibája = nincs adat', () => {
  const env = (o = {}) => ({ flags: { a: 3, b: true, s: 'x' }, seen: { 'd1/n1': 1 }, who: 1, id: 'd1', hooks: { quest: id => (id === 'q1' ? 'active' : undefined), count: (w, it) => (it === 'wood' ? 5 : 0), coins: () => 10, rel: () => 2, phase: () => 'night', hour: () => 23 }, ...o });
  const T = c => evalCond(c, env()), V = c => validateCond(c);
  const yes = [{ flag: 'b' }, { flag: 'a', gte: 3 }, { flag: 'a', lte: 3 }, { flag: 'x', lte: 0 }, { flag: 's', eq: 'x' }, { quest: 'q1', is: 'active' }, { quest: 'q2', is: 'none' }, { quest: 'q1', is: ['ready', 'active'] },
    { item: 'wood', n: 5 }, { coins: 10 }, { rel: 'npc1', gte: 2 }, { phase: 'night' }, { phase: ['dusk', 'night'] }, { hour: [22, 4] }, { hour: [20, 24] }, { who: 1 }, { seen: 'n1' }, { seen: 'd1/n1' },
    { not: { flag: 'zz' } }, { all: [{ flag: 'b' }, { who: 1 }] }, { any: [{ flag: 'zz' }, { who: 1 }] }, undefined, null];
  for (const c of yes) { if (c != null) assert(!V(c), 'érvényes: ' + JSON.stringify(c)); assert(T(c), 'igaz: ' + JSON.stringify(c)); }
  const no = [{ flag: 'zz' }, { flag: 'a', gte: 4 }, { flag: 's', eq: 'y' }, { quest: 'q1', is: 'done' }, { item: 'wood', n: 6 }, { item: 'iron' }, { coins: 11 }, { rel: 'n', lte: 1 }, { phase: 'day' }, { hour: [8, 18] },
    { who: 0 }, { seen: 'n2' }, { not: { who: 1 } }, { all: [{ who: 1 }, { who: 0 }] }, { any: [] }, { bogus: 1 }, 5, 'x', []];
  for (const c of no) assert(!T(c), 'hamis: ' + JSON.stringify(c));
  for (const c of [{}, { flag: 'a', quest: 'q1' }, { flag: 'A' }, { flag: 'a', eq: {} }, { quest: 'q1' }, { quest: 'q1', is: [] }, { item: 'w', n: 0 }, { coins: -1 }, { coins: 1.5 }, { rel: 'n' }, { phase: 'noon' }, { hour: [1] }, { hour: [-1, 5] }, { who: 2 }, { seen: 'A/b' }, { not: {} }, { all: [] }, { all: [{}] }, 7])
    assert(V(c) === 'cond', 'hibás: ' + JSON.stringify(c));
  let deep = { flag: 'b' }; for (let k = 0; k < 9; k++) deep = { not: deep }; assert(V(deep) === 'cond' && typeof evalCond(deep, env()) === 'boolean', 'mélység-korlát');
  const boom = env({ hooks: { quest() { throw new Error('x'); }, count() { throw new Error('x'); }, phase() { throw new Error('x'); } } });
  assert(evalCond({ quest: 'q', is: 'none' }, boom) && !evalCond({ item: 'wood' }, boom) && !evalCond({ phase: 'day' }, boom) && !evalCond({ coins: 0 }, env({ hooks: {} })), 'horog-hiba');
  assert(!evalCond({ flag: 'constructor' }, { flags: {}, hooks: {} }) && !evalCond({ seen: 'toString' }, { seen: {}, id: 'd', hooks: {} }), 'prototípus-kulcs nem találat');
});
test('dialogue: menet – kezdő feltétel, oldalak, választás, elágazás, jelzők, once, események', () => {
  const sys = createDialogue(), ctx = dCtx({ tr: dlgTr, phase: () => 'day' }), ev = []; onDialogue(sys, e => ev.push(e));
  const r = startDialogue(sys, ctx, 0, 'demo_elder', { npc: { nameKey: 'dlg.speaker.elder' } }); assert(r.ok && dialogueActive(sys, 0) && !dialogueActive(sys, 1));
  eq(ev[0].type, 'start'); eq(dialogueFlag(sys, 'elder.met'), true, 'on-hatás a belépéskor');
  const press = () => dPress(sys, ctx, 0);
  let v = dialogueView(sys, ctx, 0); eq(v.node, 'hello'); eq(v.pages, 2); eq(v.page, 0);
  press(); eq(dialogueView(sys, ctx, 0).page, 0, 'a megnyitó kockában nincs művelet'); dIdle(sys, ctx, 200);
  v = dialogueView(sys, ctx, 0); assert(v.full && v.hint === 'next', 'kiírva (gépelés vége)');
  press(); v = dialogueView(sys, ctx, 0); eq(v.page, 1); eq(v.chars, 0, 'új oldal: újra gépel');
  dIdle(sys, ctx, 5); v = dialogueView(sys, ctx, 0); assert(v.chars > 0 && !v.full && v.hint === 'skip', 'gépelés közben'); press(); v = dialogueView(sys, ctx, 0); assert(v.full && v.page === 1, 'interakció: azonnal kiírja, nincs oldalváltás');
  press(); v = dialogueView(sys, ctx, 0); eq(v.node, 'menu'); dIdle(sys, ctx, 100); v = dialogueView(sys, ctx, 0); eq(v.choices.length, 4, 'work látszik (nincs q_intro), report nem'); eq(v.choices[0].key, 'dlg.demo_elder.c.who');
  assert(v.choices.map(c => c.key).includes('dlg.demo_elder.c.work') && !v.choices.map(c => c.key).includes('dlg.demo_elder.c.report'));
  dPress(sys, ctx, 0, { y: 1 }); dIdle(sys, ctx); eq(dialogueView(sys, ctx, 0).cursor, 1, 'lefelé'); dIdle(sys, ctx);
  dPress(sys, ctx, 0, { y: 1 }); dIdle(sys, ctx); dPress(sys, ctx, 0, { y: 1 }); dIdle(sys, ctx); eq(dialogueView(sys, ctx, 0).cursor, 3, 'alsó korlát'); dPress(sys, ctx, 0, { y: -1 }); dIdle(sys, ctx); dPress(sys, ctx, 0, { y: -1 }); dIdle(sys, ctx);
  dPress(sys, ctx, 0, { y: -1 }); dIdle(sys, ctx); dPress(sys, ctx, 0, { y: -1 }); dIdle(sys, ctx); eq(dialogueView(sys, ctx, 0).cursor, 0, 'felső korlát');
  dPress(sys, ctx, 0, { y: 1 }); dIdle(sys, ctx); press(); eq(dialogueView(sys, ctx, 0).node, 'thread'); eq(dialogueView(sys, ctx, 0).speaker, 'npc');
  dIdle(sys, ctx, 200); press(); v = dialogueView(sys, ctx, 0); eq(v.node, 'thread2'); eq(v.speaker, 'other'); eq(v.nameKey, 'dlg.player'); eq(v.nameParams.n, 2, 'a társ megjegyzése: a másik játékos neve'); eq(v.params.other, 'P2');
  dIdle(sys, ctx, 200); press(); dIdle(sys, ctx, 100); v = dialogueView(sys, ctx, 0); eq(v.node, 'menu'); assert(!v.choices.map(c => c.key).includes('dlg.demo_elder.c.thread'), 'once: a második körben nincs');
  eq(JSON.stringify(ev.filter(e => e.type === 'choice').map(e => e.index)), '[1]'); assert(ev.some(e => e.type === 'node' && e.node === 'thread2'));
  // work -> act események
  dPress(sys, ctx, 0, { y: 1 }); dIdle(sys, ctx);
  press(); eq(dialogueView(sys, ctx, 0).node, 'work'); assert(ev.some(e => e.type === 'action' && e.act === 'quest.offer' && e.params.id === 'q_intro' && e.player === 0));
  dIdle(sys, ctx, 200); press(); eq(ev.filter(e => e.type === 'action' && e.act === 'quest.start').length, 1); eq(dialogueView(sys, ctx, 0).node, 'accepted');
  dIdle(sys, ctx, 200); press(); dIdle(sys, ctx, 100); eq(dialogueView(sys, ctx, 0).node, 'menu');
  // kilépés: bye (utolsó választás), a szöveg után a végén lezár
  dPress(sys, ctx, 0, { y: 1 }); dIdle(sys, ctx); dPress(sys, ctx, 0, { y: 1 }); dIdle(sys, ctx); press(); eq(dialogueView(sys, ctx, 0).node, 'bye');
  dIdle(sys, ctx, 200); assert(dialogueView(sys, ctx, 0).hint === 'close'); press(); assert(!dialogueActive(sys, 0)); eq(ev[ev.length - 1].reason, 'done'); eq(sys.stats.started, 1); eq(sys.stats.ended, 1);
  // újraindítás: a jelző miatt 'again' -> nappal 'back'; este 'late'
  assert(startDialogue(sys, ctx, 0, 'demo_elder').ok); eq(sys.players[0].node, 'back'); endDialogue(sys, 0, 'abort');
  assert(startDialogue(sys, { ...ctx, phase: () => 'night' }, 0, 'demo_elder').ok); eq(sys.players[0].node, 'late'); eq(dialogueView(sys, { ...ctx, phase: () => 'night' }, 0).params.me, 'P1');
  // küldetés-feltétel: aktív küldetésnél a 'report' jelenik meg, a 'work' nem; a szöveg paramétere az inventoryból jön
  endDialogue(sys, 0); const qc = { ...ctx, quest: () => 'active', count: () => 7 }; startDialogue(sys, qc, 0, 'demo_elder'); dIdle(sys, qc, 200);
  dPress(sys, qc, 0); dIdle(sys, qc, 100); const keys = dialogueView(sys, qc, 0).choices.map(c => c.key); assert(keys.includes('dlg.demo_elder.c.report') && !keys.includes('dlg.demo_elder.c.work'), keys.join());
});
test('dialogue: az indító beszél – a társ bemenete nem lép, két párhuzamos beszélgetés, kapu, indítási elutasítások', () => {
  const sys = createDialogue(), ctx = dCtx({ tr: dlgTr });
  eq(startDialogue(sys, ctx, 2, 'demo_sign').reason, 'player'); eq(startDialogue(sys, ctx, 0, 'nincs').reason, 'dialogue'); eq(startDialogue(sys, { ...ctx, busy: i => i === 0 }, 0, 'demo_sign').reason, 'busy');
  ctx.players[0].dead = true; eq(startDialogue(sys, ctx, 0, 'demo_sign').reason, 'down'); ctx.players[0].dead = false;
  assert(startDialogue(sys, ctx, 0, 'demo_sign').ok); eq(startDialogue(sys, ctx, 0, 'demo_sign').reason, 'busy', 'már beszél'); eq(dialogueFlag(sys, 'sign.read'), true);
  dIdle(sys, ctx, 3); const before = JSON.stringify(dialogueView(sys, ctx, 0));
  for (let k = 0; k < 5; k++) dPress(sys, ctx, 1, { interactPressed: true, y: 1 }); { const a = dialogueView(sys, ctx, 0), b = JSON.parse(before); eq(a.node + a.page + a.cursor, b.node + b.page + b.cursor, 'a társ gombjai nem hatnak'); assert(!a.full || a.chars >= 0); }
  assert(dialogueView(sys, ctx, 0).speaker === 'narrator' && dialogueView(sys, ctx, 0).nameKey === null);
  assert(startDialogue(sys, ctx, 1, 'demo_elder').ok, 'a társ külön beszélgetést indíthat'); assert(dialogueActive(sys, 0) && dialogueActive(sys, 1));
  const held = [dRaw({ x: 1, interact: true }), dRaw({ x: -1, interact: true })], snap = JSON.stringify(held), g = dialogueGate(sys, held);
  assert(g[0].x === 0 && !g[0].interact && g[1].x === 0, 'mindkettő beszél: mindkettő áll'); eq(JSON.stringify(held), snap, 'másolat'); eq(dialogueGate(sys, null).length, 0);
  endDialogue(sys, 1); const g2 = dialogueGate(sys, held); assert(g2[0].x === 0 && g2[1].x === -1 && g2[1].interact, 'a szabad társ bemenete érintetlen');
  eq(endAllDialogues(sys, 'abort'), 1); assert(!dialogueActive(sys, 0) && dialogueGate(sys, held)[0].x === 1);
});
test('dialogue: lezárás – 2. képesség/menü, messze az NPC-től, elesett játékos; a megnyitó kocka nem lép', () => {
  const mk = () => { const s = createDialogue(), c = dCtx({ tr: dlgTr }); startDialogue(s, c, 0, 'demo_elder', { npc: { x: 0, y: 0 } }); return [s, c]; };
  let [s, c] = mk(); stepDialogue(s, c, [dRaw({ ability2Pressed: true }), dRaw()], DT); assert(dialogueActive(s, 0), 'fresh kocka: nincs kilépés/művelet'); dPress(s, c, 0, { ability2Pressed: true }); assert(!dialogueActive(s, 0));
  [s, c] = mk(); dIdle(s, c); dPress(s, c, 0, { menuPressed: true }); assert(!dialogueActive(s, 0), 'menü gomb');
  [s, c] = mk(); dIdle(s, c); c.players[0].x = DIALOGUE_CONFIG.range + 1; const ev = dIdle(s, c); assert(!dialogueActive(s, 0)); eq(s.events.length, 1); eq(s.events[0].reason, 'far');
  [s, c] = mk(); dIdle(s, c); c.players[0].x = DIALOGUE_CONFIG.range - 1; dIdle(s, c); assert(dialogueActive(s, 0), 'a hatótávon belül marad');
  [s, c] = mk(); dIdle(s, c); c.players[0].dead = true; dIdle(s, c); assert(!dialogueActive(s, 0)); eq(s.events[0].reason, 'down');
  [s, c] = mk(); dIdle(s, c); stepDialogue(s, { tr: dlgTr }, [dRaw(), dRaw()], DT); assert(!dialogueActive(s, 0), 'nincs játékos-adat: lezár');
  const s2 = createDialogue(), c2 = dCtx({ tr: dlgTr }); startDialogue(s2, c2, 0, 'demo_elder'); c2.players[0].x = 1e6; dIdle(s2, c2, 5); assert(dialogueActive(s2, 0), 'NPC-pozíció nélkül nincs hatótáv');
});
test('dialogue: gépelés-effekt (tr nélkül azonnali, hibás tr/dt), felfüggesztett nézet, hibás bemenet', () => {
  const sys = createDialogue(), ctx = dCtx({ tr: dlgTr }); startDialogue(sys, ctx, 0, 'demo_elder'); dIdle(sys, ctx, 2);
  const len = dlgTr('dlg.demo_elder.hello1', dialogueView(sys, ctx, 0).params).length; let v = dialogueView(sys, ctx, 0); eq(v.chars, 1, 'egy kocka = typeSpeed/60 karakter'); dIdle(sys, ctx, 10);
  v = dialogueView(sys, ctx, 0); assert(v.chars > 10 && v.chars < len && !v.full); dIdle(sys, ctx, 300); assert(dialogueView(sys, ctx, 0).full && dialogueView(sys, ctx, 0).chars === len);
  const s2 = createDialogue(); startDialogue(s2, { players: dPl() }, 0, 'demo_elder'); assert(dialogueView(s2, {}, 0).full, 'tr nélkül azonnal kész');
  const s3 = createDialogue(), c3 = dCtx({ tr() { throw new Error('x'); } }); startDialogue(s3, c3, 0, 'demo_elder'); dIdle(s3, c3, 3); assert(dialogueActive(s3, 0), 'a hibázó tr nem dob');
  for (const dt of [NaN, -1, 0, Infinity, 'x', undefined]) { const s = createDialogue(), c = dCtx({ tr: dlgTr }); startDialogue(s, c, 0, 'demo_elder'); stepDialogue(s, c, [dRaw(), dRaw()], dt); stepDialogue(s, c, [dRaw(), dRaw()], dt); assert(Number.isFinite(s.players[0].shown), 'dt: ' + dt); }
  for (const raws of [null, undefined, [], [null, 5], 'x']) { const s = createDialogue(), c = dCtx({ tr: dlgTr }); startDialogue(s, c, 0, 'demo_sign'); stepDialogue(s, c, raws, DT); stepDialogue(s, null, raws, DT); }
  assert(dialogueView(null, {}, 0) === null && dialogueView(createDialogue(), {}, 0) === null && dialogueView(createDialogue(), {}, 9) === null);
});
test('dialogue: jelző-határok, esemény-korlát, hibázó figyelő, végtelen ciklus elleni védelem futásidőben', () => {
  const sys = createDialogue({ cfg: { maxFlags: 3, maxSeen: 5, maxEvents: 4 } });
  assert(setDialogueFlag(sys, 'a', 1) && setDialogueFlag(sys, 'b', true) && setDialogueFlag(sys, 'c', 'x') && !setDialogueFlag(sys, 'd', 1) && setDialogueFlag(sys, 'a', 2), 'plafon: új kulcs nem, meglévő igen');
  for (const [n, v] of [['A', 1], ['a b', 1], ['', 1], [5, 1], ['a', {}], ['a', 'x'.repeat(65)], ['a', NaN]]) assert(!setDialogueFlag(sys, n, v), 'hibás: ' + n + ' ' + String(v).slice(0, 5));
  eq(dialogueFlag(sys, 'a'), 2); eq(dialogueFlag(sys, 'constructor'), undefined); eq(sys.stats.rejected >= 8, true);
  const l = createDialogue({ cfg: { maxEvents: 4 }, reg: createDialogueRegistry([{ id: 'tl', start: 'a', nodes: { a: { on: [{ act: 'x' }, { act: 'y' }, { act: 'z' }], text: 'k.a', choices: [{ text: 'k.c', goto: 'a' }, { text: 'k.d' }] } } }]) });
  let got = 0, boom = 0; onDialogue(l, () => { got++; }); onDialogue(l, () => { boom++; throw new Error('figyelő'); });
  startDialogue(l, dCtx(), 0, 'tl'); eq(l.events.length, 4, 'esemény-korlát'); assert(got > 4 && boom === got && l.lastError, 'a figyelők mind megkapják, a hiba nem állít meg');
  // silentLoop-ot a validáció elkapja; a futásidejű maxSteps-et egy hosszú, szöveg nélküli láncon ellenőrizzük
  const nodes = {}; for (let k = 0; k < 40; k++) nodes['n' + k] = { next: k < 39 ? 'n' + (k + 1) : undefined, on: [{ add: 'cnt', n: 1 }] };
  nodes.n39 = { text: 'k.end' }; const lc = createDialogue({ cfg: { maxSteps: 32, maxNodes: 64 }, reg: createDialogueRegistry([{ id: 'chain', start: 'n0', nodes }]) });
  const r = startDialogue(lc, dCtx(), 0, 'chain'); assert(!r.ok && r.reason === 'empty' && !dialogueActive(lc, 0), 'a lánc 32 lépésnél megszakad'); eq(dialogueFlag(lc, 'cnt'), 32);
  const e = createDialogue({ reg: createDialogueRegistry([{ id: 'ends', start: 'a', nodes: { a: { on: [{ flag: 'f', value: 1 }] } } }]) });
  assert(!startDialogue(e, dCtx(), 0, 'ends').ok && dialogueFlag(e, 'f') === 1, 'szöveg nélküli párbeszéd: a hatások lefutnak, nincs doboz');
});
test('dialogue: mentés – körút, régi mentés, hibás adat atomi elutasítás, a futó beszélgetés lezárul, game-save szekció', () => {
  const sec = []; assert(registerDialogueSave(sec) && !registerDialogueSave(sec) && sec[0] === DIALOGUE_SECTION);
  const added = !SAVE_SECTIONS.includes(DIALOGUE_SECTION); if (added) registerDialogueSave(SAVE_SECTIONS);
  try {
  const sys = createDialogue(), ctx = dCtx({ tr: dlgTr }); startDialogue(sys, ctx, 0, 'demo_elder'); dIdle(sys, ctx, 200); dPress(sys, ctx, 0); dIdle(sys, ctx, 200); dPress(sys, ctx, 0); dIdle(sys, ctx, 200); dPress(sys, ctx, 0);
  setDialogueFlag(sys, 'n', 7); setDialogueFlag(sys, 's', 'szöveg'); const st = dialogueState(sys); assert(validDialogueState(st) && validDialogueState(JSON.parse(JSON.stringify(st))), 'érvényes + JSON-körút'); assert(st.seen.includes('demo_elder/hello'));
  const s2 = createDialogue(), c2 = dCtx({ tr: dlgTr }); startDialogue(s2, c2, 1, 'demo_sign'); assert(restoreDialogue(s2, JSON.parse(JSON.stringify(st))), 'restore'); assert(!dialogueActive(s2, 1), 'a futó beszélgetés lezárul'); eq(s2.events.at(-1).reason, 'load');
  eq(JSON.stringify(dialogueState(s2)), JSON.stringify(st), 'azonos állapot'); eq(dialogueFlag(s2, 'elder.met'), true);
  for (const bad of [null, 5, {}, { v: 2, flags: {}, seen: [] }, { v: 1, flags: [], seen: [] }, { v: 1, flags: { Rossz: 1 }, seen: [] }, { v: 1, flags: { a: {} }, seen: [] }, { v: 1, flags: {}, seen: ['A/b'] }, { v: 1, flags: {}, seen: 'x' },
    { v: 1, flags: {}, seen: Array(1025).fill('a1/b') }, { v: 1, flags: Object.fromEntries(Array.from({ length: 257 }, (_, k) => ['f' + k, 1])), seen: [] }]) {
    const before = JSON.stringify(dialogueState(s2)); assert(!validDialogueState(bad) && !restoreDialogue(s2, bad) && JSON.stringify(dialogueState(s2)) === before, 'hibás: ' + JSON.stringify(bad).slice(0, 60));
  }
  const P = dPl(), clock = createGameClock(), so = () => createSorsko(sanitizeField({ id: 'sorsko', x: 0, y: 0, radius: SORSKO_CONFIG.levels[0] }));
  const cap = captureSave({ players: P, clock, sorsko: so(), seed: 12014, dialogue: sys }, 1); assert(cap.dlg && cap.dlg.v === 1 && cap.dlg.flags.n === 7, 'a mentésben a dlg szekció');
  const s3 = createDialogue(), r = applySave({ players: P, clock, sorsko: so(), seed: 12014, dialogue: s3 }, JSON.parse(JSON.stringify(cap))); assert(r.ok, JSON.stringify(r)); eq(dialogueFlag(s3, 'n'), 7);
  const old = JSON.parse(JSON.stringify(cap)); delete old.dlg; const s4 = createDialogue(); setDialogueFlag(s4, 'keep', 1); assert(applySave({ players: P, clock, sorsko: so(), seed: 12014, dialogue: s4 }, old).ok && dialogueFlag(s4, 'keep') === 1, 'régi mentés: a munkamenet marad');
  const bad = JSON.parse(JSON.stringify(cap)); bad.dlg.flags = { Rossz: 1 }; const s5 = createDialogue(), r5 = applySave({ players: P, clock, sorsko: so(), seed: 12014, dialogue: s5 }, bad); assert(!r5.ok && r5.error === 'dialogue', JSON.stringify(r5));
  assert(applySave({ players: P, clock, sorsko: so(), seed: 12014 }, cap).ok, 'dialogue nélküli ctx: a szekció kimarad');
  } finally { if (added) SAVE_SECTIONS.splice(SAVE_SECTIONS.indexOf(DIALOGUE_SECTION), 1); }
});
test('dialogue: rajz – doboz az indító sarkában a képernyőn belül, gépelés, választások, két doboz, nyelv, hamis ctx', () => {
  const rec = () => { const c = { texts: [], rects: [], fillStyle: '', font: '', textAlign: '', textBaseline: '' }; c.fillRect = (x, y, w, h) => c.rects.push({ x, y, w, h }); c.fillText = (s, x, y) => c.texts.push({ s, x, y, a: c.textAlign }); return c; };
  const sys = createDialogue(), ctx = dCtx({ tr: dlgTr }); eq(drawDialogueBoxes(rec(), sys, ctx, 960, 540, dlgTr), 0, 'nincs aktív: nincs rajz');
  startDialogue(sys, ctx, 0, 'demo_elder', { npc: { nameKey: 'dlg.speaker.elder' } }); dIdle(sys, ctx, 5);
  let c = rec(); eq(drawDialogueBoxes(c, sys, ctx, 960, 540, dlgTr), 1); assert(c.texts.some(t => t.s === 'Falu bölcse'), 'név'); const typed = c.texts.find(t => t.s.startsWith('Üd'));
  assert(typed && typed.s.length < 40, 'gépelés: csak a kiírt rész: ' + (typed && typed.s)); const r0 = dialogueBoxRect(0, 960, 540, 2, 0); assert(r0.x === 8 && r0.y > 0 && r0.y + r0.h <= 540 - 50, 'a HUD fölött, bal sarok');
  dIdle(sys, ctx, 300); dPress(sys, ctx, 0); dIdle(sys, ctx, 300); dPress(sys, ctx, 0); dIdle(sys, ctx, 300);
  c = rec(); drawDialogueBoxes(c, sys, ctx, 960, 540, dlgTr, 0); assert(c.texts.filter(t => t.s.startsWith('> ') || t.s.startsWith('  ')).length === 4, 'négy választás'); assert(c.texts.some(t => t.s === '> Ki vagy te?'), 'a kijelölt jelölve');
  startDialogue(sys, ctx, 1, 'demo_sign'); dIdle(sys, ctx, 300); c = rec(); eq(drawDialogueBoxes(c, sys, ctx, 960, 540, dlgTr, 0), 2); const r1 = dialogueBoxRect(1, 960, 540, 1, 0); assert(r1.x + r1.w === 960 - 8, 'P2 jobb sarok');
  for (const r of c.rects) assert([r.x, r.y, r.w, r.h].every(Number.isFinite) && r.x >= 0 && r.y >= 0 && r.x + r.w <= 960 && r.y + r.h <= 540, 'képernyőn belül ' + JSON.stringify(r));
  assert(!c.texts.some(t => /NaN|undefined/.test(t.s)), 'nincs NaN/undefined szöveg');
  eq(JSON.stringify(revealLines(['abc', 'def'], 5)), '["abc","d"]'); eq(revealLines(['abc'], 0).length, 0); eq(revealLines(['abc'], NaN).length, 0);
  const max = DIALOGUE_STYLE.maxLines; const long = createDialogue({ reg: createDialogueRegistry([{ id: 'lg', start: 'a', nodes: { a: { text: 'k.long' } } }]) }), lc = dCtx({ tr: () => 'szó '.repeat(80) });
  startDialogue(long, lc, 0, 'lg'); dIdle(long, lc, 5); c = rec(); drawDialogueBoxes(c, long, lc, 960, 540, () => 'szó '.repeat(80), 0); assert(c.texts.filter(t => t.s.startsWith('szó')).length <= max, 'sor-korlát'); assert(c.rects.every(r => r.y >= 0), 'a hosszú szöveg sem lóg ki');
});
test('dialogue: póráz – a beszélő karakter áll, de a társ elhúzza; a társ bemenete szabad; a táv <= L', () => {
  const tc = new TetherConfig(null), sys = createTetherSystem(tc.systemConfig({ walls: [] })), players = [createPlayer(0, 0, 0), createPlayer(1, 0, 0)], ln = tc.lNormal();
  players[1].x = ln.x; const d = createDialogue(), ctx = { players, tr: dlgTr }; startDialogue(d, ctx, 0, 'demo_elder'); const x0 = players[0].x;
  for (let k = 0; k < 90; k++) {
    const rawIn = [dRaw({ x: 1 }), dRaw({ x: 1 })]; stepDialogue(d, ctx, rawIn, DT);
    stepTetherSystem(sys, players, dialogueGate(d, rawIn), DT);
    assert(Number.isFinite(players[0].x) && Number.isFinite(players[1].x) && players[1].x - players[0].x <= ln.x + 1e-6, 'táv <= L');
  }
  assert(players[0].x - x0 > 5, 'a beszélőt a társ elhúzza: ' + (players[0].x - x0)); assert(dialogueActive(d, 0), 'nincs hatótáv-korlát NPC-pozíció nélkül'); assert(players[1].x > ln.x + 20, 'a társ szabadon mozog');
});
test('dialogue: fuzz – 2x6000 kocka véletlen bemenettel/indítással/mentéssel: invariánsok és determinizmus', () => {
  const run = seed => {
    const rnd = mulberry32(seed), sys = createDialogue(), ctx = dCtx({ tr: dlgTr, phase: () => (rnd() < 0.5 ? 'day' : 'night'), quest: () => ['none', 'active', 'done'][Math.floor(rnd() * 3)], count: () => Math.floor(rnd() * 9) }), log = [];
    onDialogue(sys, e => log.push(e.type + (e.node || '') + (e.reason || '')));
    for (let k = 0; k < 6000; k++) {
      const r = rnd();
      if (r < 0.03) startDialogue(sys, ctx, Math.floor(rnd() * 2), rnd() < 0.7 ? 'demo_elder' : 'demo_sign', { npc: rnd() < 0.3 ? { x: 0, y: 0 } : undefined });
      else if (r < 0.035) { const st = dialogueState(sys); assert(restoreDialogue(sys, JSON.parse(JSON.stringify(st))), 'restore'); }
      else if (r < 0.04) ctx.players[Math.floor(rnd() * 2)].dead = rnd() < 0.5;
      else if (r < 0.045) ctx.players[0].x = rnd() < 0.5 ? 0 : 500;
      const raws = [0, 1].map(() => dRaw({ x: rnd() < 0.2 ? 1 : rnd() < 0.2 ? -1 : 0, y: rnd() < 0.2 ? 1 : rnd() < 0.2 ? -1 : 0, interactPressed: rnd() < 0.15, ability1Pressed: rnd() < 0.02, ability2Pressed: rnd() < 0.01, menuPressed: rnd() < 0.005 }));
      stepDialogue(sys, ctx, raws, DT);
      for (let i = 0; i < 2; i++) {
        const ps = sys.players[i]; if (!ps.active) { assert(ps.nodeRef === null && ps.d === null, 'inaktív: tiszta'); continue; }
        assert(ps.d.nodes.has(ps.node) && ps.nodeRef.id === ps.node && ps.page >= 0 && ps.page < ps.nodeRef.pages.length, 'érvényes csomópont/oldal');
        assert(Number.isFinite(ps.shown) && ps.shown >= 0 && ps.cursor >= 0 && (!ps.choices.length || ps.cursor < ps.choices.length), 'érvényes kurzor');
        const v = dialogueView(sys, ctx, i); assert(v && v.chars >= 0 && v.choices.every(c => typeof c.key === 'string'), 'nézet');
      }
      assert(Object.keys(sys.flags).length <= 256 && Object.keys(sys.seen).length <= 1024, 'korlátok');
    }
    return JSON.stringify([log, dialogueState(sys), sys.stats]);
  };
  const a = run(91), b = run(91); eq(a, b, 'determinisztikus'); assert(a.length > 500, 'volt aktivitás'); assert(run(92) !== a);
});
