// render-shard.js – Sorsszilánk és a felállítás előnézete (S082; greybox, a sprite: S103).
import { t } from './i18n.js';

export const SHARD_STYLE = {
  body: '#7fd8e8', edge: '#1d4a5c', shadow: 'rgba(0,0,0,0.3)', w: 20, h: 36,
  okFill: 'rgba(80,220,110,0.35)', okLine: '#50dc6e', badFill: 'rgba(230,70,70,0.35)', badLine: '#e64646',
  textBack: 'rgba(0,0,0,0.7)', font: '12px monospace', charW: 7.2,
};
const inView = (x, y, r, ox, oy, vw, vh) => x + r >= ox && x - r <= ox + vw && y + r >= oy && y - r <= oy + vh;

// y-sort elemek a drawList-be
export function visibleShards(sys, ox, oy, vw, vh, out = []) {
  for (const s of sys.list) if (inView(s.x, s.y, SHARD_STYLE.h, ox, oy, vw, vh)) out.push({ shard: s, x: s.x, y: s.y, w: 0, h: 0 });
  return out;
}

function crystal(ctx, x, y) {
  const st = SHARD_STYLE, hw = st.w / 2;
  ctx.beginPath();
  ctx.moveTo(x, y - st.h);
  ctx.lineTo(x + hw, y - st.h * 0.6);
  ctx.lineTo(x + hw * 0.6, y);
  ctx.lineTo(x - hw * 0.6, y);
  ctx.lineTo(x - hw, y - st.h * 0.6);
  ctx.closePath();
}

export function drawShard(ctx, e, ox, oy) {
  const x = Math.round(e.x - ox), y = Math.round(e.y - oy);
  ctx.save();
  ctx.fillStyle = SHARD_STYLE.shadow;
  ctx.fillRect(x - 12, y - 3, 24, 6);
  crystal(ctx, x, y);
  ctx.fillStyle = SHARD_STYLE.body;
  ctx.fill();
  ctx.strokeStyle = SHARD_STYLE.edge;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

// previews: shardPreviews() eredménye. Zöld = felállítható, piros = nem (az ok kiírva). -> rajzolt előnézetek
export function drawShardPreview(ctx, previews, ox, oy, vw, vh, tr = t) {
  const st = SHARD_STYLE;
  let n = 0;
  for (const p of previews) {
    if (!inView(p.x, p.y, st.h, ox, oy, vw, vh)) continue;
    const x = Math.round(p.x - ox), y = Math.round(p.y - oy);
    const line = p.ok ? st.okLine : st.badLine;
    ctx.save();
    ctx.strokeStyle = line;
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.arc(x, y, p.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    crystal(ctx, x, y);
    ctx.fillStyle = p.ok ? st.okFill : st.badFill;
    ctx.fill();
    ctx.stroke();
    const text = tr(p.ok ? 'shard.ok' : 'shard.r.' + p.reason);
    const w = Math.ceil(text.length * st.charW) + 8;
    const tx = Math.max(0, Math.min(vw - w, x - w / 2));
    const ty = Math.max(0, y - st.h - 22);
    ctx.fillStyle = st.textBack;
    ctx.fillRect(Math.round(tx), ty, w, 16);
    ctx.fillStyle = line;
    ctx.font = st.font;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, Math.round(tx) + 4, ty + 8);
    ctx.restore();
    n++;
  }
  return n;
}
