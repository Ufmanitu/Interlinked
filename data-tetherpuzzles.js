// data-tetherpuzzles.js (S081) – póráz-rejtvények ADATKÉNT: sablon-építők + példa-specifikációk. Tiszta adat, DOM nélkül.
// A spec -> buildTetherPuzzleDef(spec) -> az S080/S081 def (game-tetherpuzzle.js validálja). Koordináták: TILE a rejtvény origójához képest.
// Sablonok: 'two-place' (két helyen álló lap/kar, egyszerre), 'counterweight' (az egyik áll a lapon, a másik a pórázon át húz), 'bridge' (két lap tartása alatt épül a híd).

const empty = id => ({ id, switches: [], plates: [], boxes: [], gates: [], doors: [], keys: [], bridges: [] });
const pt = (v, d = {}) => ({ tx: v.tx, ty: v.ty, ...d });

const TEMPLATES = {
  // a, b: a két hely (lap); door: az ajtó; sw: true -> a lapok helyett kar (állandó), ekkor a két kar együtt kell
  'two-place'(s) {
    const d = empty(s.id), kind = s.lever ? 'switches' : 'plates';
    d[kind] = [{ id: s.id + '_a', ...pt(s.a) }, { id: s.id + '_b', ...pt(s.b) }];
    d.gates = [{ id: s.id + '_and', op: 'and', in: [s.id + '_a', s.id + '_b'] }];
    d.doors = [{ id: s.id + '_door', ...pt(s.door, { w: s.door.w || 1, h: s.door.h || 1 }), in: s.id + '_and' }];
    return d;
  },
  // plate: az ellensúly-lap (need >= 2: egy játékos kevés); door: az ajtó
  counterweight(s) {
    const d = empty(s.id);
    d.plates = [{ id: s.id + '_plate', ...pt(s.plate), need: s.need || 2, tether: true }];
    d.doors = [{ id: s.id + '_door', ...pt(s.door, { w: s.door.w || 1, h: s.door.h || 1 }), in: s.id + '_plate' }];
    return d;
  },
  // a, b: a két lap (egyszerre tartva épül); gap: {tx,ty,w,h,dir}: a szakadék és az építés iránya; hold: elengedve visszahúzódik
  bridge(s) {
    const d = empty(s.id);
    d.plates = [{ id: s.id + '_a', ...pt(s.a) }, { id: s.id + '_b', ...pt(s.b) }];
    d.gates = [{ id: s.id + '_and', op: 'and', in: [s.id + '_a', s.id + '_b'] }];
    d.bridges = [{ id: s.id + '_bridge', tx: s.gap.tx, ty: s.gap.ty, w: s.gap.w, h: s.gap.h, dir: s.gap.dir, in: s.id + '_and', segTime: s.segTime, hold: s.hold !== false }];
    return d;
  },
};

/** spec {kind, id, ...} -> def; ismeretlen sablon/hibás spec -> null (nem dob). */
export function buildTetherPuzzleDef(spec) {
  try {
    if (!spec || typeof spec.id !== 'string' || !Object.prototype.hasOwnProperty.call(TEMPLATES, spec.kind)) return null;
    const d = TEMPLATES[spec.kind](spec);
    if (d.bridges.length === 0) delete d.bridges;
    for (const b of d.bridges || []) if (b.segTime === undefined) delete b.segTime;
    return d;
  } catch (e) { return null; }
}

export const TETHER_PUZZLE_SPECS = [
  { kind: 'two-place', id: 'tp_two', a: { tx: 2, ty: 3 }, b: { tx: 13, ty: 3 }, door: { tx: 7, ty: 0, w: 3, h: 1 } },
  { kind: 'counterweight', id: 'tp_weight', plate: { tx: 8, ty: 6 }, need: 2, door: { tx: 14, ty: 4, w: 1, h: 3 } },
  { kind: 'bridge', id: 'tp_bridge', a: { tx: 2, ty: 2 }, b: { tx: 2, ty: 9 }, gap: { tx: 5, ty: 4, w: 6, h: 3, dir: 'x+' }, segTime: 0.6, hold: true },
];

/** Az összes példa-spec def-ként (a hibás spec kimarad). */
export function tetherPuzzleDefs(specs = TETHER_PUZZLE_SPECS) {
  return specs.map(buildTetherPuzzleDef).filter(Boolean);
}
