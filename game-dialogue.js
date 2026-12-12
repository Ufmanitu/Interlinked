// game-dialogue.js (S091) – csomópont-alapú, lokalizált párbeszéd-rendszer. Tiszta logika, DOM és i18n nélkül (a szöveget a ctx.tr fordítja).
// Importja: game-menu (menuDir), game-craftui (blankRaw). Az adat (DIALOGUE_DEFS, DIALOGUE_TEXTS) a fájl végén van (S099 külön data-dialogues.js-be viheti).
// A párbeszédet az INDÍTÓ játékos vezeti: az ő szövegdobozában jelenik meg minden sor (NPC, a társ megjegyzése, a saját válaszai), az ő bemenete lép
// (a kapu miatt a karaktere áll, de a pórázon húzható); a társ közben szabadon játszik. Nincs pause.
import { menuDir } from './game-menu.js';
import { blankRaw } from './game-craftui.js';

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const isArr = Array.isArray;
const num = v => typeof v === 'number' && Number.isFinite(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const scalar = v => typeof v === 'boolean' || num(v) || (typeof v === 'string' && v.length <= 64);
const ID_RE = /^[a-z][a-z0-9_]{1,31}$/, NODE_RE = /^[a-z0-9_]{1,32}$/, KEY_RE = /^[A-Za-z][A-Za-z0-9_.]{0,63}$/;
const FLAG_RE = /^[a-z][a-z0-9_.]{0,47}$/, ACT_RE = /^[a-z][a-z0-9_.]{0,31}$/, PARAM_RE = /^[a-z][A-Za-z0-9_]{0,23}$/, ST_RE = /^[a-z][a-z_]{0,15}$/;
const SEEN_RE = /^([a-z][a-z0-9_]{1,31}\/)?[a-z0-9_]{1,32}(#[0-9]{1,2})?$/;
export const DIALOGUE_PHASES = ['dawn', 'day', 'dusk', 'night'];
export const DIALOGUE_SPEAKERS = ['npc', 'self', 'other', 'narrator'];

export const DIALOGUE_CONFIG = Object.freeze({
  maxChars: 180, maxPages: 4, maxChoices: 6, maxNodes: 64, maxSteps: 32, maxFlags: 256, maxSeen: 1024, maxEffects: 8, maxDialogues: 256,
  range: 160, typeSpeed: 70, deadzone: 0.5, maxDt: 0.25, maxEvents: 64,
});
const cfgOf = src => { const d = DIALOGUE_CONFIG, s = isObj(src) ? src : {}, o = {}; for (const k of Object.keys(d)) o[k] = num(s[k]) && s[k] >= 0 ? s[k] : d[k]; return Object.freeze(o); };
const call = (fn, ...a) => { if (typeof fn !== 'function') return undefined; try { return fn(...a); } catch (e) { return undefined; } };

// ---------- feltételek ----------
const MAINS = ['not', 'all', 'any', 'flag', 'quest', 'item', 'coins', 'rel', 'phase', 'hour', 'who', 'seen'];
const MODS = { flag: ['eq', 'gte', 'lte'], quest: ['is'], item: ['n'], rel: ['gte', 'lte'] };
const strList = (v, re) => (typeof v === 'string' ? re.test(v) : isArr(v) && v.length > 0 && v.length <= 8 && v.every(x => typeof x === 'string' && re.test(x)));
/** Feltétel-szerkezet ellenőrzése -> null | 'cond'. Alakok: {flag[,eq|gte|lte]} {quest,is} {item[,n]} {coins} {rel,gte|lte} {phase} {hour:[a,b]} {who} {seen} {not} {all:[]} {any:[]}. */
export function validateCond(c, depth = 0) {
  if (depth > 6 || !isObj(c)) return 'cond';
  const ks = Object.keys(c), main = ks.filter(k => MAINS.includes(k));
  if (main.length !== 1 || ks.some(k => k !== main[0] && !(MODS[main[0]] || []).includes(k))) return 'cond';
  const m = main[0], v = c[m];
  if (m === 'not') return validateCond(v, depth + 1);
  if (m === 'all' || m === 'any') { if (!isArr(v) || !v.length || v.length > 8) return 'cond'; for (const x of v) { const e = validateCond(x, depth + 1); if (e) return e; } return null; }
  if (m === 'flag') return typeof v === 'string' && FLAG_RE.test(v) && (!('eq' in c) || scalar(c.eq)) && (!('gte' in c) || num(c.gte)) && (!('lte' in c) || num(c.lte)) ? null : 'cond';
  if (m === 'quest') return ID_RE.test(v) && strList(c.is, ST_RE) ? null : 'cond';
  if (m === 'item') return typeof v === 'string' && ID_RE.test(v) && (!('n' in c) || (Number.isInteger(c.n) && c.n >= 1 && c.n <= 9999)) ? null : 'cond';
  if (m === 'coins') return Number.isInteger(v) && v >= 0 && v <= 1e9 ? null : 'cond';
  if (m === 'rel') return typeof v === 'string' && ID_RE.test(v) && ('gte' in c || 'lte' in c) && (!('gte' in c) || num(c.gte)) && (!('lte' in c) || num(c.lte)) ? null : 'cond';
  if (m === 'phase') return strList(v, /^(dawn|day|dusk|night)$/) ? null : 'cond';
  if (m === 'hour') return isArr(v) && v.length === 2 && v.every(x => num(x) && x >= 0 && x <= 24) ? null : 'cond';
  if (m === 'who') return v === 0 || v === 1 ? null : 'cond';
  return typeof v === 'string' && SEEN_RE.test(v) ? null : 'cond'; // seen
}
/** Feltétel kiértékelése. env = {flags, seen, who (0|1), id (párbeszéd), hooks {quest(id,who)->állapot, count(who,item), coins(who), rel(npc,who), phase(), hour()}}. Hibás/ismeretlen -> hamis; a hibázó horog = nincs adat. */
export function evalCond(c, env, depth = 0) {
  if (c === undefined || c === null) return true;
  if (depth > 6 || !isObj(c) || !isObj(env)) return false;
  const h = env.hooks || {}, flags = env.flags || {};
  if ('not' in c) return !evalCond(c.not, env, depth + 1);
  if (isArr(c.all)) return c.all.every(x => evalCond(x, env, depth + 1));
  if (isArr(c.any)) return c.any.some(x => evalCond(x, env, depth + 1));
  if ('flag' in c) {
    const v = own(flags, c.flag) ? flags[c.flag] : undefined, n = typeof v === 'number' ? v : 0;
    if ('eq' in c) return v === c.eq;
    if ('gte' in c || 'lte' in c) return n >= ('gte' in c ? c.gte : -Infinity) && n <= ('lte' in c ? c.lte : Infinity);
    return !!v;
  }
  if ('quest' in c) { const st = call(h.quest, c.quest, env.who); return (isArr(c.is) ? c.is : [c.is]).includes(typeof st === 'string' ? st : 'none'); }
  if ('item' in c) { const n = call(h.count, env.who, c.item); return num(n) && n >= (c.n || 1); }
  if ('coins' in c) { const n = call(h.coins, env.who); return num(n) && n >= c.coins; }
  if ('rel' in c) { const r = call(h.rel, c.rel, env.who); return num(r) && r >= ('gte' in c ? c.gte : -Infinity) && r <= ('lte' in c ? c.lte : Infinity); }
  if ('phase' in c) { const p = call(h.phase); return typeof p === 'string' && (isArr(c.phase) ? c.phase : [c.phase]).includes(p); }
  if ('hour' in c) { const hr = call(h.hour), [a, b] = c.hour; return num(hr) && (a <= b ? hr >= a && hr < b : hr >= a || hr < b); }
  if ('who' in c) return env.who === c.who;
  if ('seen' in c) return !!(env.seen && own(env.seen, c.seen.includes('/') ? c.seen : env.id + '/' + c.seen));
  return false;
}

// ---------- adat-ellenőrzés ----------
function normEffects(list, cfg) {
  if (list === undefined) return { list: Object.freeze([]) };
  if (!isArr(list) || list.length > cfg.maxEffects) return { error: 'effects' };
  const out = [];
  for (const e of list) {
    if (!isObj(e)) return { error: 'effects' };
    const ks = Object.keys(e);
    if ('flag' in e) { if (!(ks.length === 2 && 'value' in e && FLAG_RE.test(e.flag) && scalar(e.value))) return { error: 'effects' }; out.push(Object.freeze({ flag: e.flag, value: e.value })); }
    else if ('add' in e) { if (!(ks.length === 2 && 'n' in e && FLAG_RE.test(e.add) && num(e.n) && Math.abs(e.n) <= 1e6)) return { error: 'effects' }; out.push(Object.freeze({ add: e.add, n: e.n })); }
    else if ('act' in e) {
      const rest = ks.filter(k => k !== 'act');
      if (!(typeof e.act === 'string' && ACT_RE.test(e.act) && rest.length <= 8 && rest.every(k => PARAM_RE.test(k) && scalar(e[k])))) return { error: 'effects' };
      out.push(Object.freeze({ ...e }));
    } else return { error: 'effects' };
  }
  return { list: Object.freeze(out) };
}
const gotoOk = (g, nodes) => g == null || (typeof g === 'string' && nodes.has(g));
function silentLoop(nodes) { // csupa szöveg nélküli csomópontokból álló kör (végtelen ciklus)
  const color = new Map();
  const visit = id => {
    const n = nodes.get(id);
    if (!n || n.pages.length) return false;
    if (color.get(id) === 1) return true;
    if (color.get(id) === 2) return false;
    color.set(id, 1);
    for (const o of (n.branch ? n.branch.map(c => c.goto) : [n.next])) if (o && visit(o)) return true;
    color.set(id, 2);
    return false;
  };
  for (const id of nodes.keys()) if (visit(id)) return true;
  return false;
}
/** Egy párbeszéd-definíció ellenőrzése -> {ok, dialogue (fagyasztott, nodes: Map), error ('id'|'nameKey'|'start'|'nodes'|'loop'|'node:<id>:<mező>')}. Sosem dob. */
export function validateDialogueDef(def, cfgSrc) {
  const cfg = cfgSrc && cfgSrc.maxNodes ? cfgSrc : DIALOGUE_CONFIG, bad = error => ({ ok: false, dialogue: null, error });
  try {
    if (!isObj(def) || typeof def.id !== 'string' || !ID_RE.test(def.id)) return bad('id');
    if (def.nameKey !== undefined && !(typeof def.nameKey === 'string' && KEY_RE.test(def.nameKey))) return bad('nameKey');
    if (!isObj(def.nodes)) return bad('nodes');
    const ids = Object.keys(def.nodes);
    if (!ids.length || ids.length > cfg.maxNodes || !ids.every(k => NODE_RE.test(k))) return bad('nodes');
    const nodes = new Map(), raw = [];
    for (const id of ids) {
      const n = def.nodes[id], e = f => bad('node:' + id + ':' + f);
      if (!isObj(n)) return e('node');
      const speaker = n.speaker === undefined ? 'npc' : n.speaker;
      if (!DIALOGUE_SPEAKERS.includes(speaker)) return e('speaker');
      const textList = n.text === undefined ? [] : isArr(n.text) ? n.text : [n.text];
      if (textList.length > cfg.maxPages || !textList.every(k => typeof k === 'string' && KEY_RE.test(k))) return e('text');
      let params = null;
      if (n.params !== undefined) {
        if (!isObj(n.params) || Object.keys(n.params).length > 6) return e('params');
        params = {};
        for (const [k, s] of Object.entries(n.params)) {
          const ok = PARAM_RE.test(k) && isObj(s) && Object.keys(s).length === 1 && ((typeof s.flag === 'string' && FLAG_RE.test(s.flag)) || (typeof s.count === 'string' && ID_RE.test(s.count)) || s.coins === true);
          if (!ok) return e('params');
          params[k] = Object.freeze({ ...s });
        }
      }
      const on = normEffects(n.on, cfg); if (on.error) return e('on');
      let branch = null, choices = [];
      if (n.branch !== undefined) {
        if (textList.length || n.choices !== undefined || n.next !== undefined || !isArr(n.branch) || !n.branch.length || n.branch.length > 8) return e('branch');
        branch = [];
        for (const c of n.branch) { if (!isObj(c) || (c.if !== undefined && validateCond(c.if))) return e('branch'); branch.push(Object.freeze({ if: c.if, goto: c.goto == null ? null : c.goto })); }
      }
      if (n.choices !== undefined) {
        if (!textList.length || !isArr(n.choices) || !n.choices.length || n.choices.length > cfg.maxChoices) return e('choices');
        n.choices.forEach((c, index) => {
          if (!isObj(c) || typeof c.text !== 'string' || !KEY_RE.test(c.text) || (c.if !== undefined && validateCond(c.if)) || (c.once !== undefined && typeof c.once !== 'boolean')) { choices = null; return; }
          const d = normEffects(c.do, cfg);
          if (choices && !d.error) choices.push(Object.freeze({ index, text: c.text, goto: c.goto == null ? null : c.goto, if: c.if, do: d.list, once: c.once === true })); else choices = null;
        });
        if (!choices) return e('choices');
      }
      if (n.next !== undefined && n.next !== null && typeof n.next !== 'string') return e('next');
      raw.push([id, branch, choices, n.next]);
      nodes.set(id, Object.freeze({ id, speaker, pages: Object.freeze(textList.slice()), params: params && Object.freeze(params), on: on.list, branch: branch && Object.freeze(branch), choices: Object.freeze(choices), next: n.next == null ? null : n.next }));
    }
    for (const [id, branch, choices, next] of raw) {
      if (!gotoOk(next, nodes) || (branch && !branch.every(c => gotoOk(c.goto, nodes))) || !choices.every(c => gotoOk(c.goto, nodes))) return bad('node:' + id + ':goto');
    }
    const startList = typeof def.start === 'string' ? [{ node: def.start }] : def.start;
    if (!isArr(startList) || !startList.length || startList.length > 8) return bad('start');
    const starts = [];
    for (let k = 0; k < startList.length; k++) {
      const s = startList[k];
      if (!isObj(s) || typeof s.node !== 'string' || !nodes.has(s.node) || (s.if !== undefined && validateCond(s.if)) || (k === startList.length - 1 && s.if !== undefined)) return bad('start');
      starts.push(Object.freeze({ if: s.if, node: s.node }));
    }
    if (silentLoop(nodes)) return bad('loop');
    return { ok: true, error: null, dialogue: Object.freeze({ id: def.id, nameKey: def.nameKey || null, start: Object.freeze(starts), nodes }) };
  } catch (e) { return bad('def'); }
}
/** Nyilvántartás: hibás kiesik, duplikált id felülír. -> {dialogues: Map, errors ['id:hiba'], dups} */
export function createDialogueRegistry(defs = DIALOGUE_DEFS, cfg) {
  const reg = { dialogues: new Map(), errors: [], dups: [] };
  const list = isArr(defs) ? defs : isObj(defs) ? Object.values(defs) : [];
  for (const d of list.slice(0, DIALOGUE_CONFIG.maxDialogues)) {
    const r = validateDialogueDef(d, cfg);
    if (!r.ok) { reg.errors.push((isObj(d) && typeof d.id === 'string' ? d.id : '?') + ':' + r.error); continue; }
    if (reg.dialogues.has(r.dialogue.id)) reg.dups.push(r.dialogue.id);
    reg.dialogues.set(r.dialogue.id, r.dialogue);
  }
  return reg;
}
export const getDialogue = (reg, id) => (reg && reg.dialogues && reg.dialogues.get(id)) || null;
/** Szöveg-/szerkezet-audit (tables = {hu:{kulcs:szöveg}, en:{..}}) -> ['text:hu:kulcs'|'long:en:kulcs'|'unreachable:id:csomópont'|'speaker:id']; üres = rendben. */
export function auditDialogues(reg, tables, cfg = DIALOGUE_CONFIG) {
  const out = [], tb = isObj(tables) ? tables : {};
  for (const d of reg.dialogues.values()) {
    const keys = new Set(), seen = new Set();
    if (d.nameKey) keys.add(d.nameKey);
    const walk = id => {
      if (id == null || seen.has(id)) return;
      seen.add(id);
      const n = d.nodes.get(id);
      n.pages.forEach(k => keys.add(k)); n.choices.forEach(c => { keys.add(c.text); walk(c.goto); });
      (n.branch || []).forEach(c => walk(c.goto)); walk(n.next);
    };
    d.start.forEach(s => walk(s.node));
    for (const id of d.nodes.keys()) if (!seen.has(id)) out.push('unreachable:' + d.id + ':' + id);
    if (!d.nameKey && [...d.nodes.values()].some(n => n.speaker === 'npc' && n.pages.length)) out.push('speaker:' + d.id);
    for (const lang of ['hu', 'en']) for (const k of keys) {
      const s = tb[lang] && tb[lang][k];
      if (typeof s !== 'string' || !s.trim()) out.push('text:' + lang + ':' + k); else if (s.length > cfg.maxChars) out.push('long:' + lang + ':' + k);
    }
  }
  return out.sort();
}

// ---------- rendszer ----------
const mkPs = () => ({ active: false, d: null, node: null, nodeRef: null, page: 0, shown: 0, cursor: 0, choices: [], hold: 0, fresh: false, npc: null });
export function createDialogue(o = {}) {
  const cfg = cfgOf(o.cfg), reg = o.reg || createDialogueRegistry(DIALOGUE_DEFS);
  return { cfg, reg, players: [mkPs(), mkPs()], flags: Object.create(null), seen: Object.create(null), listeners: [], events: [], stats: { started: 0, ended: 0, chosen: 0, actions: 0, rejected: 0 }, lastError: null };
}
export function onDialogue(sys, fn) {
  if (typeof fn !== 'function') return () => {};
  sys.listeners.push(fn);
  return () => { const k = sys.listeners.indexOf(fn); if (k >= 0) sys.listeners.splice(k, 1); };
}
function emit(sys, ev) {
  if (sys.events.length < sys.cfg.maxEvents) sys.events.push(ev);
  for (const fn of sys.listeners.slice()) { try { fn(ev); } catch (e) { sys.lastError = e; } }
}
/** Egy mentett jelző (bool|szám|szöveg) beállítása; teli tár / hibás név -> hamis. */
export function setDialogueFlag(sys, name, value) {
  if (typeof name !== 'string' || !FLAG_RE.test(name) || !scalar(value)) { sys.stats.rejected++; return false; }
  if (!(name in sys.flags) && Object.keys(sys.flags).length >= sys.cfg.maxFlags) { sys.stats.rejected++; return false; }
  sys.flags[name] = value;
  return true;
}
export const dialogueFlag = (sys, name) => (sys && sys.flags && name in sys.flags ? sys.flags[name] : undefined);
const markSeen = (sys, key) => { if (!own(sys.seen, key) && Object.keys(sys.seen).length < sys.cfg.maxSeen) sys.seen[key] = 1; };
const envOf = (sys, ctx, i, id) => ({ flags: sys.flags, seen: sys.seen, who: i, id, hooks: ctx || {} });

function runEffects(sys, i, d, node, list) {
  for (const e of list) {
    if ('flag' in e) setDialogueFlag(sys, e.flag, e.value);
    else if ('add' in e) setDialogueFlag(sys, e.add, Math.max(-1e9, Math.min(1e9, (typeof sys.flags[e.add] === 'number' ? sys.flags[e.add] : 0) + e.n)));
    else { sys.stats.actions++; const { act, ...params } = e; emit(sys, { type: 'action', player: i, id: d.id, node, act, params }); }
  }
}
/** A csomópont szövegének paraméterei: {me, other} + a node.params források. */
export function dialogueParams(sys, ctx, i, node) {
  const nm = k => { const v = call(ctx && ctx.nameOf, k); return typeof v === 'string' ? v : 'P' + (k + 1); };
  const out = { me: nm(i), other: nm(1 - i) };
  if (node && node.params) {
    for (const [k, s] of Object.entries(node.params)) {
      const v = 'flag' in s ? sys.flags[s.flag] : 'count' in s ? call(ctx && ctx.count, i, s.count) : call(ctx && ctx.coins, i);
      out[k] = scalar(v) ? v : 0;
    }
  }
  return out;
}
function visibleChoices(sys, ctx, i, d, node) {
  const env = envOf(sys, ctx, i, d.id), out = [];
  for (const c of node.choices) if (!(c.once && own(sys.seen, d.id + '/' + node.id + '#' + c.index)) && evalCond(c.if, env)) out.push(c.index);
  return out;
}
/** A játékos párbeszédének vége (reason: done|user|far|down|loop|missing|load|abort). -> volt-e aktív. */
export function endDialogue(sys, i, reason = 'abort') {
  const ps = sys.players[i];
  if (!ps || !ps.active) return false;
  const id = ps.d.id, node = ps.node;
  Object.assign(ps, mkPs());
  sys.stats.ended++;
  emit(sys, { type: 'end', player: i, id, node, reason });
  return true;
}
function advanceTo(sys, ctx, i, nodeId) {
  const ps = sys.players[i], d = ps.d;
  let id = nodeId, steps = 0;
  while (id != null) {
    if (++steps > sys.cfg.maxSteps) return endDialogue(sys, i, 'loop');
    const node = d.nodes.get(id);
    if (!node) return endDialogue(sys, i, 'missing');
    markSeen(sys, d.id + '/' + id);
    emit(sys, { type: 'node', player: i, id: d.id, node: id });
    runEffects(sys, i, d, id, node.on);
    if (node.branch) { const c = node.branch.find(b => evalCond(b.if, envOf(sys, ctx, i, d.id))); id = c ? c.goto : null; continue; }
    if (node.pages.length) {
      Object.assign(ps, { node: id, nodeRef: node, page: 0, shown: 0, cursor: 0, choices: visibleChoices(sys, ctx, i, d, node) });
      return true;
    }
    id = node.next;
  }
  return endDialogue(sys, i, 'done');
}
/** Párbeszéd indítása az i. játékosnak (ő az indító: ő beszél, az ő bemenete lép). opts {npc: {nameKey?, x?, y?}}. -> {ok, reason null|player|dialogue|busy|down|empty}. ctx hook: busy(i), quest, count, coins, rel, phase, hour, nameOf. */
export function startDialogue(sys, ctx, i, id, opts = {}) {
  const ps = sys && sys.players && sys.players[i], c = ctx || {};
  if (!ps) return { ok: false, reason: 'player' };
  const d = getDialogue(sys.reg, id);
  if (!d) return { ok: false, reason: 'dialogue' };
  const p = c.players && c.players[i];
  if (ps.active || call(c.busy, i) === true) return { ok: false, reason: 'busy' };
  if (p && p.dead) return { ok: false, reason: 'down' };
  const env = envOf(sys, c, i, id), s = d.start.find(x => evalCond(x.if, env)), npc = isObj(opts.npc) ? opts.npc : null;
  if (!s) return { ok: false, reason: 'empty' };
  Object.assign(ps, mkPs(), { active: true, d, fresh: true, npc: npc ? { nameKey: typeof npc.nameKey === 'string' && KEY_RE.test(npc.nameKey) ? npc.nameKey : null, x: num(npc.x) ? npc.x : null, y: num(npc.y) ? npc.y : null } : null });
  sys.stats.started++;
  emit(sys, { type: 'start', player: i, id, node: s.node });
  advanceTo(sys, c, i, s.node);
  return ps.active ? { ok: true, reason: null } : { ok: false, reason: 'empty' };
}
export const dialogueActive = (sys, i) => !!(sys && sys.players[i] && sys.players[i].active);
export function endAllDialogues(sys, reason = 'abort') { let n = 0; for (let i = 0; i < 2; i++) if (endDialogue(sys, i, reason)) n++; return n; }
/** A beszélő játékos bemenete üres (a karaktere áll, de a pórázon húzható); a társé és az eredeti érintetlen (másolat). */
export function dialogueGate(sys, raws) { return isArr(raws) ? raws.map((r, i) => (dialogueActive(sys, i) ? blankRaw(r) : r)) : []; }
function pageLen(sys, ctx, i, ps) {
  const tr = ctx && ctx.tr;
  if (typeof tr !== 'function') return 0;
  try { return String(tr(ps.nodeRef.pages[ps.page], dialogueParams(sys, ctx, i, ps.nodeRef))).length; } catch (e) { return 0; }
}
function choose(sys, ctx, i, k) {
  const ps = sys.players[i], d = ps.d, node = ps.nodeRef, ch = node.choices[ps.choices[k]];
  if (!ch) return;
  if (ch.once) markSeen(sys, d.id + '/' + node.id + '#' + ch.index);
  sys.stats.chosen++;
  emit(sys, { type: 'choice', player: i, id: d.id, node: node.id, index: ch.index, goto: ch.goto });
  runEffects(sys, i, d, node.id, ch.do);
  if (ch.goto == null) endDialogue(sys, i, 'done'); else advanceTo(sys, ctx, i, ch.goto);
}
/** Léptetés a NYERS (kapu ELŐTTI) bemenettel; ctx: {players, tr(kulcs,params), anchor?, hookok}. Interakció/1. képesség: gyorsít -> tovább -> választ; fel/le: választás; 2. képesség/menü: kilép; messze/elesett: lezár. -> a kocka eseményei. */
export function stepDialogue(sys, ctx, raws, dt) {
  sys.events = [];
  const c = ctx || {}, step = num(dt) && dt > 0 ? Math.min(dt, sys.cfg.maxDt) : 0;
  for (let i = 0; i < 2; i++) {
    const ps = sys.players[i];
    if (!ps.active) continue;
    const p = c.players && c.players[i], raw = (raws && raws[i]) || {};
    const pos = ps.npc && num(ps.npc.x) && num(ps.npc.y) ? ps.npc : null;
    if (!p || p.dead) { endDialogue(sys, i, 'down'); continue; }
    if (pos && (!num(p.x) || !num(p.y) || Math.hypot(p.x - pos.x, p.y - pos.y) > sys.cfg.range)) { endDialogue(sys, i, 'far'); continue; }
    if (!ps.fresh && (raw.ability2Pressed || raw.menuPressed)) { endDialogue(sys, i, 'user'); continue; }
    const dir = menuDir(raw.x, raw.y, sys.cfg.deadzone);
    if (ps.fresh) { ps.fresh = false; ps.hold = dir.dy; continue; } // a megnyitó gombnyomás kockájában nincs művelet
    const node = ps.nodeRef, len = pageLen(sys, c, i, ps), last = ps.page >= node.pages.length - 1;
    ps.shown = Math.min(len, ps.shown + sys.cfg.typeSpeed * step);
    const full = ps.shown >= len;
    if (full && last && ps.choices.length > 1 && dir.dy && dir.dy !== ps.hold) ps.cursor = Math.max(0, Math.min(ps.choices.length - 1, ps.cursor + dir.dy));
    ps.hold = dir.dy;
    if (!(raw.interactPressed || raw.ability1Pressed)) continue;
    if (!full) ps.shown = len;
    else if (!last) { ps.page++; ps.shown = 0; }
    else if (ps.choices.length) choose(sys, c, i, ps.cursor);
    else if (node.next != null) advanceTo(sys, c, i, node.next); else endDialogue(sys, i, 'done');
  }
  return sys.events;
}
/** Nézet-modell a rajzhoz (sosem dob): {id,node,speaker,nameKey,nameParams,textKey,params,chars,full,page,pages,last,choices[{key,selected}],cursor,hint skip|next|choose|close} | null. */
export function dialogueView(sys, ctx, i) {
  const ps = sys && sys.players && sys.players[i];
  if (!ps || !ps.active || !ps.nodeRef) return null;
  const n = ps.nodeRef, last = ps.page >= n.pages.length - 1, len = pageLen(sys, ctx, i, ps), full = ps.shown >= len, params = dialogueParams(sys, ctx, i, n);
  const who = n.speaker === 'self' ? i + 1 : n.speaker === 'other' ? 2 - i : 0;
  const choices = last && full ? ps.choices.map((k, j) => ({ key: n.choices[k].text, selected: j === ps.cursor })) : [];
  return {
    id: ps.d.id, node: n.id, speaker: n.speaker, nameKey: n.speaker === 'npc' ? (ps.npc && ps.npc.nameKey) || ps.d.nameKey : who ? 'dlg.player' : null, nameParams: who ? { n: who } : null,
    textKey: n.pages[ps.page], params, chars: Math.floor(ps.shown), full, page: ps.page, pages: n.pages.length, last, choices, cursor: ps.cursor,
    hint: !full ? 'skip' : !last ? 'next' : ps.choices.length ? 'choose' : n.next != null ? 'next' : 'close',
  };
}

// ---------- mentés ----------
/** {v:1, flags:{név:érték}, seen:[kulcs]} (a futó beszélgetések nem mentettek). */
export function dialogueState(sys) { return { v: 1, flags: { ...sys.flags }, seen: Object.keys(sys.seen) }; }
export function validDialogueState(st, cfg = DIALOGUE_CONFIG) {
  if (!isObj(st) || st.v !== 1 || !isObj(st.flags) || !isArr(st.seen)) return false;
  const fk = Object.keys(st.flags);
  return fk.length <= cfg.maxFlags && fk.every(k => FLAG_RE.test(k) && scalar(st.flags[k])) && st.seen.length <= cfg.maxSeen && st.seen.every(k => typeof k === 'string' && SEEN_RE.test(k));
}
/** Atomi visszatöltés (a futó beszélgetések lezárulnak, reason 'load'); hibás -> hamis, érintetlen. */
export function restoreDialogue(sys, st) {
  if (!validDialogueState(st, sys.cfg)) return false;
  endAllDialogues(sys, 'load');
  sys.flags = Object.assign(Object.create(null), st.flags);
  sys.seen = Object.create(null);
  for (const k of st.seen) sys.seen[k] = 1;
  return true;
}
export const DIALOGUE_SECTION = { key: 'dlg', err: 'dialogue', has: ctx => !!(ctx && ctx.dialogue && ctx.dialogue.flags), cap: ctx => dialogueState(ctx.dialogue), ok: d => validDialogueState(d), put: (ctx, d) => restoreDialogue(ctx.dialogue, d) };
export function registerDialogueSave(sections) {
  if (!isArr(sections) || sections.some(s => s && s.key === DIALOGUE_SECTION.key)) return false;
  sections.push(DIALOGUE_SECTION);
  return true;
}

// ---------- adat (IDEIGLENES példák; az S099 a valódi Tier 1 párbeszédeket adja) ----------
// Csomópont: {speaker 'npc'|'self'|'other'|'narrator', text kulcs|[kulcs] (oldalak), params {név:{flag|count|coins}}, on [hatás], choices [{text, goto, if, do, once}], next, branch [{if, goto}]}.
// Hatás: {flag,value} | {add,n} | {act:'név', ...} (esemény: a küldetés-/gazdaság-rendszer, S092+ köti). Kezdés: csomópont-id | [{if?, node}] (az utolsó feltétel nélküli).
export const DIALOGUE_DEFS = [
  { id: 'demo_elder', nameKey: 'dlg.speaker.elder', start: [{ if: { flag: 'elder.met' }, node: 'again' }, { node: 'hello' }], nodes: {
    hello: { on: [{ flag: 'elder.met', value: true }], text: ['dlg.demo_elder.hello1', 'dlg.demo_elder.hello2'], next: 'menu' },
    again: { branch: [{ if: { phase: ['dusk', 'night'] }, goto: 'late' }, { goto: 'back' }] },
    late: { text: 'dlg.demo_elder.late', next: 'menu' },
    back: { text: 'dlg.demo_elder.back', next: 'menu' },
    menu: { text: 'dlg.demo_elder.menu', choices: [
      { text: 'dlg.demo_elder.c.who', goto: 'who', if: { not: { flag: 'elder.who', eq: 2 } }, do: [{ add: 'elder.who', n: 1 }] },
      { text: 'dlg.demo_elder.c.thread', goto: 'thread', once: true },
      { text: 'dlg.demo_elder.c.work', goto: 'work', if: { quest: 'q_intro', is: 'none' } },
      { text: 'dlg.demo_elder.c.report', goto: 'report', if: { quest: 'q_intro', is: ['active', 'ready'] } },
      { text: 'dlg.demo_elder.c.bye', goto: 'bye' }] },
    who: { text: 'dlg.demo_elder.who', next: 'menu' },
    thread: { text: 'dlg.demo_elder.thread', next: 'thread2' },
    thread2: { speaker: 'other', text: 'dlg.demo_elder.thread2', next: 'menu' },
    work: { text: 'dlg.demo_elder.work', on: [{ act: 'quest.offer', id: 'q_intro' }], choices: [{ text: 'dlg.demo_elder.c.yes', goto: 'accepted', do: [{ act: 'quest.start', id: 'q_intro' }] }, { text: 'dlg.demo_elder.c.later', goto: 'menu' }] },
    accepted: { text: 'dlg.demo_elder.accepted', next: 'menu' },
    report: { text: 'dlg.demo_elder.report', params: { wood: { count: 'wood' } }, next: 'menu' },
    bye: { text: 'dlg.demo_elder.bye' },
  } },
  { id: 'demo_sign', start: 'sign', nodes: { sign: { speaker: 'narrator', text: 'dlg.demo_sign.text', on: [{ flag: 'sign.read', value: true }] } } },
];
export const DIALOGUE_TEXTS = {
  hu: {
    'dlg.speaker.elder': 'Falu bölcse', 'dlg.player': '{n}. játékos', 'save.err.dialogue': 'Hibás párbeszéd-adat a mentésben',
    'dlg.hint.skip': 'Gyorsít: interakció', 'dlg.hint.next': 'Tovább: interakció', 'dlg.hint.choose': 'Fel/le: válassz · interakció: kiválaszt', 'dlg.hint.close': 'Bezár: interakció', 'dlg.hint.exit': 'Kilép: 2. képesség',
    'dlg.demo_elder.hello1': 'Üdv, utazók! A fonal köt össze benneteket, de a Sorskő mellett megpihenhet.', 'dlg.demo_elder.hello2': 'Nézzetek körül a faluban, aztán gyertek vissza hozzám.',
    'dlg.demo_elder.late': 'Késő van, de a tűz még ég. Mi járatban, {me}?', 'dlg.demo_elder.back': 'Visszatértetek! Mi újság?', 'dlg.demo_elder.menu': 'Kérdezz nyugodtan.',
    'dlg.demo_elder.c.who': 'Ki vagy te?', 'dlg.demo_elder.c.thread': 'Mi ez a fonal köztünk?', 'dlg.demo_elder.c.work': 'Van valami munka?', 'dlg.demo_elder.c.report': 'Hol tartok a megbízással?', 'dlg.demo_elder.c.bye': 'Viszlát.',
    'dlg.demo_elder.c.yes': 'Elvállalom.', 'dlg.demo_elder.c.later': 'Majd később.',
    'dlg.demo_elder.who': 'A Sorskő őre vagyok. A falu régebbi, mint az emlékezetem.', 'dlg.demo_elder.thread': 'Ősi varázs: a sorsotokat köti össze. Nem szakad el, de megfeszülhet.',
    'dlg.demo_elder.thread2': 'Ez nem hangzik megnyugtatónak, {other} nevében is mondom.', 'dlg.demo_elder.work': 'Hozz nekem fát a tűzhöz, és megtalálod a helyed a faluban.', 'dlg.demo_elder.accepted': 'Jó. A fát a tűz mellé tedd.',
    'dlg.demo_elder.report': 'Most {wood} fa van nálad. Még kell néhány, hogy kitartson az éjszakán.', 'dlg.demo_elder.bye': 'Vigyázzatok egymásra.',
    'dlg.demo_sign.text': 'Faragott tábla: „A fonalat ne vágd el, csak lazítsd.”',
  },
  en: {
    'dlg.speaker.elder': 'Village elder', 'dlg.player': 'Player {n}', 'save.err.dialogue': 'Invalid dialogue data in the save',
    'dlg.hint.skip': 'Speed up: interact', 'dlg.hint.next': 'Continue: interact', 'dlg.hint.choose': 'Up/down: choose · interact: select', 'dlg.hint.close': 'Close: interact', 'dlg.hint.exit': 'Leave: ability 2',
    'dlg.demo_elder.hello1': 'Welcome, travellers! A thread binds you together, but by the Fate Stone it may rest.', 'dlg.demo_elder.hello2': 'Look around the village, then come back to me.',
    'dlg.demo_elder.late': 'It is late, but the fire still burns. What brings you here, {me}?', 'dlg.demo_elder.back': 'You are back! What news?', 'dlg.demo_elder.menu': 'Ask away.',
    'dlg.demo_elder.c.who': 'Who are you?', 'dlg.demo_elder.c.thread': 'What is this thread between us?', 'dlg.demo_elder.c.work': 'Is there any work?', 'dlg.demo_elder.c.report': 'How is the task going?', 'dlg.demo_elder.c.bye': 'Goodbye.',
    'dlg.demo_elder.c.yes': 'I will take it.', 'dlg.demo_elder.c.later': 'Maybe later.',
    'dlg.demo_elder.who': 'I keep the Fate Stone. This village is older than my memory.', 'dlg.demo_elder.thread': 'An ancient charm binding your fates. It will not snap, but it may grow taut.',
    'dlg.demo_elder.thread2': 'That does not sound reassuring, and I say so for {other} too.', 'dlg.demo_elder.work': 'Bring me wood for the fire, and you will earn your place in the village.', 'dlg.demo_elder.accepted': 'Good. Put the wood by the fire.',
    'dlg.demo_elder.report': 'You carry {wood} wood now. A few more will last the night.', 'dlg.demo_elder.bye': 'Look after each other.',
    'dlg.demo_sign.text': 'A carved sign: "Do not cut the thread, only loosen it."',
  },
};
