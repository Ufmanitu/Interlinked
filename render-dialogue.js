// render-dialogue.js (S091) – a párbeszéd szövegdoboza: az INDÍTÓ játékos sarkában (P1 bal, P2 jobb), a HUD fölött; nincs measureText/gradiens (a szélesség becsült).
// Importja: i18n (t), game-dialogue (dialogueView), render-fasttravel (wrapLines).
import { t as defaultT } from './i18n.js';
import { dialogueView } from './game-dialogue.js';
import { wrapLines } from './render-fasttravel.js';

export const DIALOGUE_STYLE = Object.freeze({
  w: 420, margin: 8, bottom: 62, pad: 8, nameH: 16, lineH: 14, choiceH: 15, hintH: 14, maxChars: 58, maxLines: 3,
  colors: ['#4a8fe8', '#e85a5a'], npc: '#d8b24a', narrator: '#8fa0b8', back: 'rgba(8,12,20,0.94)', text: '#e6eef9', dim: '#7f93b0', sel: '#ffe08a',
});

/** A doboz téglalapja ({x,y,w,h}): lent, a HUD fölött; a magasság a sorok és a választások számától függ. */
export function dialogueBoxRect(i, vw, vh, lines = 1, nChoices = 0, st = DIALOGUE_STYLE) {
  const h = st.pad * 2 + st.nameH + Math.max(1, lines) * st.lineH + (nChoices > 0 ? 4 + nChoices * st.choiceH : 0) + st.hintH;
  return { x: i === 0 ? st.margin : vw - st.margin - st.w, y: vh - st.bottom - h, w: st.w, h };
}
/** A sorokból az első n karakter (a szóköz is számít) – a gépelés-effekt. */
export function revealLines(lines, n) {
  const out = [];
  let left = Number.isFinite(n) ? n : 0;
  for (const ln of lines) { if (left <= 0) break; out.push(ln.slice(0, left)); left -= ln.length + 1; }
  return out;
}
const edgeColor = (v, i, st) => (v.speaker === 'self' ? st.colors[i] : v.speaker === 'other' ? st.colors[1 - i] : v.speaker === 'narrator' ? st.narrator : st.npc);

/** Mindkét játékos aktív doboza; -> kirajzolt dobozok száma. dctx = a stepDialogue ctx-e. time (mp): a "tovább" jelző villogása. */
export function drawDialogueBoxes(ctx, dlg, dctx, vw, vh, tr = defaultT, time = 0, st = DIALOGUE_STYLE) {
  let n = 0;
  for (let i = 0; i < 2; i++) {
    const v = dialogueView(dlg, dctx, i);
    if (!v) continue;
    const full = wrapLines(tr(v.textKey, v.params), st.maxChars, st.maxLines), lines = revealLines(full, v.chars || (v.full ? 1e9 : 0));
    const r = dialogueBoxRect(i, vw, vh, full.length, v.choices.length, st), col = edgeColor(v, i, st), x = r.x + st.pad;
    ctx.fillStyle = st.back; ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.fillStyle = col; ctx.fillRect(r.x, r.y, r.w, 2); ctx.fillRect(r.x, r.y, 2, r.h);
    ctx.textBaseline = 'top'; ctx.textAlign = 'left';
    let y = r.y + st.pad;
    if (v.nameKey) { ctx.font = '12px monospace'; ctx.fillStyle = col; ctx.fillText(tr(v.nameKey, v.nameParams || undefined), x, y); }
    y += st.nameH;
    ctx.font = '11px monospace'; ctx.fillStyle = v.speaker === 'narrator' ? st.dim : st.text;
    for (const ln of lines) { ctx.fillText(ln, x, y); y += st.lineH; }
    y = r.y + st.pad + st.nameH + Math.max(1, full.length) * st.lineH + 4;
    for (const c of v.choices) { ctx.fillStyle = c.selected ? st.sel : st.dim; ctx.fillText((c.selected ? '> ' : '  ') + tr(c.key, v.params), x, y); y += st.choiceH; }
    ctx.font = '10px monospace'; ctx.fillStyle = st.dim; ctx.fillText(tr('dlg.hint.' + v.hint) + ' · ' + tr('dlg.hint.exit'), x, r.y + r.h - st.hintH - 2 + 2);
    if (v.full && (!v.last || v.hint !== 'choose') && Math.floor(time * 2) % 2 === 0) { ctx.textAlign = 'right'; ctx.fillStyle = col; ctx.fillText('v', r.x + r.w - st.pad, r.y + r.h - st.hintH); ctx.textAlign = 'left'; }
    n++;
  }
  return n;
}
