/**
 * 2.5D 等距战场 · 从 jsdh-scrape/game-full.js 抽出的纯逻辑（无剧情/数值/素材）
 *   投影：src/core/projection.js 的 Projector
 *   绘制：src/render/draw.js 的立绘/地面环/阴影等工具
 *   场地：src/game/world.js 的 ARENA（50×50 结界竞技场：中央十字 + 四角方墙 + 四边中线墙）
 * 由 _work/iso3d/extract.js 生成，请勿手改。
 */

const TAU = Math.PI * 2;
const TILE = 60;
const TILE_H = 30;
const UNIT = 26;
const SQRT1_2 = Math.SQRT1_2;
/* draw.js 的临时投影对象（原模块里的 _t1~_t3） */
const _t1 = { x: 0, y: 0, scale: 1, z: 0 };
const _t2 = { x: 0, y: 0, scale: 1, z: 0 };
const _t3 = { x: 0, y: 0, scale: 1, z: 0 };

/* draw.js 的 billboardAura 依赖 bullets.js 的 auraSprite(color)：这里补一份等价实现（径向光圈缓存） */
var __auraCache = Object.create(null);
function auraSprite(color) {
  var k = String(color || "#8b5cf6"), triple = k;
  if (k.charAt(0) === "#") {
    var h = k.slice(1);
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    triple = ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255);
  } else { triple = k.replace("rgb(", "").replace(")", ""); }
  if (__auraCache[triple]) return __auraCache[triple];
  var S = 64, c = document.createElement("canvas");
  c.width = S; c.height = S;
  var g = c.getContext("2d");
  var grd = g.createRadialGradient(S/2, S/2, 0, S/2, S/2, S/2);
  grd.addColorStop(0, "rgba(255,255,255,0.85)");
  grd.addColorStop(0.30, "rgba(" + triple + ",0.55)");
  grd.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grd; g.fillRect(0, 0, S, S);
  __auraCache[triple] = c; return c;
}

class Projector {
  constructor() {
    this.width = 1600;
    this.height = 900;
    this.tile = TILE;
    this.tileH = TILE_H;
    this.unit = UNIT;
    this.squash = TILE_H / TILE;   // 地面圆在屏幕上的纵向压缩比
    this.camX = 0;
    this.camZ = 0;
    this.ox = 0;
    this.oy = 0;
    this._v = { x: 0, y: 0, scale: UNIT };
  }

  resize(w, h) {
    this.width = w;
    this.height = h;
    return this;
  }

  /** 相机跟随 (x,z)，把该点放在屏幕中心略偏下 */
  setCamera(x, z) {
    this.camX = x;
    this.camZ = z;
    const sx = (x - z) * this.tile * 0.5;
    const sy = (x + z) * this.tileH * 0.5;
    this.ox = this.width * 0.5 - sx;
    this.oy = this.height * 0.54 - sy;
  }

  /** y 为世界单位高度 */
  project(x, y, z, out) {
    const o = out || this._v;
    o.x = (x - z) * this.tile * 0.5 + this.ox;
    o.y = (x + z) * this.tileH * 0.5 - (y || 0) * this.unit + this.oy;
    o.scale = this.unit;
    return o;
  }

  /** hpx 为像素高度（移植地图建筑/道具时使用） */
  projectPx(x, hpx, z, out) {
    const o = out || this._v;
    o.x = (x - z) * this.tile * 0.5 + this.ox;
    o.y = (x + z) * this.tileH * 0.5 - (hpx || 0) + this.oy;
    o.scale = 1;
    return o;
  }

  projectFresh(x, y, z) {
    return {
      x: (x - z) * this.tile * 0.5 + this.ox,
      y: (x + z) * this.tileH * 0.5 - (y || 0) * this.unit + this.oy,
      scale: this.unit
    };
  }

  /** 地面圆（半径 r，世界单位）在屏幕上的水平半轴 */
  groundR(r) { return r * this.tile * SQRT1_2; }

  /** 屏幕坐标 -> 高度为 planeY 的地面点 */
  unproject(sx, sy, planeY) {
    const a = (sx - this.ox) / (this.tile * 0.5);
    const b = (sy - this.oy + (planeY || 0) * this.unit) / (this.tileH * 0.5);
    return { x: (a + b) * 0.5, z: (b - a) * 0.5 };
  }

  /** 视口覆盖的瓦片范围（含 margin） */
  visibleTileRange(margin) {
    const m = margin === undefined ? 2 : margin;
    const corners = [[0, 0], [this.width, 0], [0, this.height], [this.width, this.height]];
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < corners.length; i++) {
      const q = this.unproject(corners[i][0], corners[i][1], 0);
      if (q.x < minX) minX = q.x;
      if (q.x > maxX) maxX = q.x;
      if (q.z < minZ) minZ = q.z;
      if (q.z > maxZ) maxZ = q.z;
    }
    return {
      x0: Math.floor(minX) - m, x1: Math.ceil(maxX) + m,
      z0: Math.floor(minZ) - m, z1: Math.ceil(maxZ) + m
    };
  }
}

const ARENA = {
  size: 50,
  wallH: 56,            // 墙像素高度（与城区建筑同量级，视觉突出）
  ground: '#232634',
  grid: 'rgba(70,76,100,.32)',
  bound: 'rgba(125,211,252,.35)',
  wallSide: '#ff9f43',
  wallTop: '#ffbe76',
  wallDark: '#c96f2b',
  // 9 件墙（50×50 等比）：一体式中央十字 + 四角方块 + 上下左右中线墙（四向镜像对称，全部碰撞且不可破坏）
  walls: [
    { id: 'C',   x0: 15, x1: 35, z0: 24, z1: 26, vx0: 24, vx1: 26, vz0: 15, vz1: 35 },
    { id: 'Q-1', x0: 5, x1: 10, z0: 5, z1: 10 },
    { id: 'Q-2', x0: 40, x1: 45, z0: 5, z1: 10 },
    { id: 'Q-3', x0: 5, x1: 10, z0: 40, z1: 45 },
    { id: 'Q-4', x0: 40, x1: 45, z0: 40, z1: 45 },
    { id: 'T',   x0: 15, x1: 35, z0: 3, z1: 5 },
    { id: 'B',   x0: 15, x1: 35, z0: 45, z1: 47 },
    { id: 'L',   x0: 3, x1: 5, z0: 15, z1: 35 },
    { id: 'R',   x0: 45, x1: 47, z0: 15, z1: 35 }
  ],
  _saved: null
};

function arenaRects(w) {
  if (w.vx0 != null) {
    return [
      { x0: w.x0, x1: w.x1, z0: w.z0, z1: w.z1 },
      { x0: w.vx0, x1: w.vx1, z0: w.vz0, z1: w.vz1 }
    ];
  }
  return [w];
}

function drawCover(ctx, img, dx, dy, dw, dh, aspect) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih || dw <= 0 || dh <= 0) return;
  const srcAspect = iw / ih;
  let sx = 0, sy = 0, sw = iw, sh = ih;
  if (srcAspect > aspect) {
    sw = ih * aspect;
    sx = (iw - sw) * 0.5;
  } else {
    sh = iw / aspect;
    sy = (ih - sh) * 0.5;
  }
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

function ringPath(ctx, P, x, z, r, y, segments) {
  const n = segments || 44;
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * TAU;
    const p = P.project(x + Math.cos(a) * r, y || 0, z + Math.sin(a) * r, _t1);
    if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
}

function groundShadow(ctx, P, x, z, radiusX, alpha) {
  const p = P.project(x, 0, z, _t1);
  const rx = P.groundR(radiusX);
  if (rx < 0.6) return;
  const ry = rx * P.squash;
  ctx.save();
  ctx.globalAlpha = alpha === undefined ? 0.35 : alpha;
  ctx.fillStyle = '#000000';
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, rx, ry, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function magicCircle(ctx, P, x, z, radius, time, color, strength) {
  const k = strength === undefined ? 1 : strength;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.5 * k;
  ringPath(ctx, P, x, z, radius, 0.02, 48);
  ctx.stroke();
  ctx.globalAlpha = 0.3 * k;
  ringPath(ctx, P, x, z, radius * 0.7, 0.02, 40);
  ctx.stroke();

  const n = 8;
  ctx.lineWidth = 3;
  ctx.globalAlpha = 0.8 * k;
  for (let i = 0; i < n; i++) {
    const a = time * 0.9 + (i * TAU) / n;
    const p0 = P.project(x + Math.cos(a) * radius * 0.82, 0.02, z + Math.sin(a) * radius * 0.82, _t1);
    const p1 = P.project(x + Math.cos(a) * radius, 0.02, z + Math.sin(a) * radius, _t2);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.42 * k;
  ctx.lineWidth = 2;
  for (let i = 0; i < n; i++) {
    const a = -time * 1.4 + (i * TAU) / n + 0.4;
    const p0 = P.project(x + Math.cos(a) * radius * 0.34, 0.02, z + Math.sin(a) * radius * 0.34, _t1);
    const p1 = P.project(x + Math.cos(a) * radius * 0.62, 0.02, z + Math.sin(a) * radius * 0.62, _t2);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
  }
  ctx.restore();
}

function billboardBox(P, opt) {
  const p = P.project(opt.x, 0, opt.z, _t1);
  const s = p.scale;
  const w = opt.width * s;
  const h = opt.height * s;
  const bottom = p.y - (opt.y || 0) * s;
  return { x: p.x, y: bottom, w: w, h: h, top: bottom - h, left: p.x - w * 0.5, scale: s };
}

function billboardAura(ctx, box, color, strength, time, border) {
  const k = strength === undefined ? 1 : strength;
  if (k <= 0.02) return;
  const cx = box.x;
  const cy = box.top + box.h * 0.5;
  const pulse = 0.88 + 0.12 * Math.sin((time || 0) * 3.4);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.62 * k * pulse;
  const size = Math.max(box.w, box.h) * 1.85;
  ctx.drawImage(auraSprite(color), cx - size * 0.5, cy - size * 0.5, size, size);

  if (border !== false) {
    const bw = box.w * 1.14;
    const bh = box.h * 1.09;
    const bx = cx - bw * 0.5;
    const by = cy - bh * 0.5;
    const r = Math.min(bw, bh) * 0.1;
    ctx.globalAlpha = 0.34 * k;
    ctx.strokeStyle = '#d8ccff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(bx + r, by);
    ctx.lineTo(bx + bw - r, by);
    ctx.quadraticCurveTo(bx + bw, by, bx + bw, by + r);
    ctx.lineTo(bx + bw, by + bh - r);
    ctx.quadraticCurveTo(bx + bw, by + bh, bx + bw - r, by + bh);
    ctx.lineTo(bx + r, by + bh);
    ctx.quadraticCurveTo(bx, by + bh, bx, by + bh - r);
    ctx.lineTo(bx, by + r);
    ctx.quadraticCurveTo(bx, by, bx + r, by);
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}

function drawAvatarToken(ctx, P, opt) {
  const p = P.project(opt.x, 0, opt.z, _t1);
  const s = p.scale;
  const d = opt.size * s;
  if (d < 4) return null;
  const r = d * 0.5;
  const cx = p.x;
  const cy = p.y - r - (opt.y || 0) * s;
  const alpha = opt.alpha === undefined ? 1 : opt.alpha;
  const lw = opt.ringWidth !== undefined ? opt.ringWidth : Math.max(2, d * 0.062);

  const box = { x: cx, y: cy + r, top: cy - r, left: cx - r, w: d, h: d, scale: s, cx: cx, cy: cy, r: r };

  // 背后的咒力光晕（帮助深色头像在暗场里也看得清）
  if (opt.glowStrength !== 0) {
    billboardAura(ctx, box, opt.glowColor || '#8b5cf6',
      (opt.glowStrength === undefined ? 1 : opt.glowStrength) * alpha, 0, false);
  }

  // 圆形裁切 + 头像
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.closePath();
  if (opt.face === -1) {
    ctx.translate(cx, 0);
    ctx.scale(-1, 1);
    ctx.translate(-cx, 0);
  }
  ctx.clip();
  if (opt.image) {
    drawCover(ctx, opt.image, cx - r, cy - r, d, d, 1);
  } else {
    ctx.fillStyle = opt.fallback || 'rgba(139,92,246,0.9)';
    ctx.fillRect(cx - r, cy - r, d, d);
  }
  if (opt.flash > 0.02) {
    ctx.fillStyle = 'rgba(255,255,255,' + Math.min(0.78, opt.flash * 0.78).toFixed(3) + ')';
    ctx.fillRect(cx - r, cy - r, d, d);
  }
  ctx.restore();

  // 白色外框
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = opt.ringColor || '#ffffff';
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.arc(cx, cy, r + lw * 0.5, 0, TAU);
  ctx.stroke();

  // 外框外的柔光，白昼浅色地面上也能看清轮廓
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = alpha * 0.3;
  ctx.lineWidth = lw * 0.55;
  ctx.beginPath();
  ctx.arc(cx, cy, r + lw * 1.25, 0, TAU);
  ctx.stroke();
  ctx.restore();

  return box;
}

function drawBillboard(ctx, P, opt) {
  const p = P.project(opt.x, 0, opt.z, _t1);
  const s = p.scale;
  const w = opt.width * s;
  const h = opt.height * s;
  const cx = p.x;
  const bottom = p.y - (opt.y || 0) * s;
  const dy = bottom - h;
  const dx = cx - w * 0.5;

  ctx.save();
  if (opt.alpha !== undefined && opt.alpha !== 1) ctx.globalAlpha = opt.alpha;
  if (opt.face === -1) {
    ctx.translate(cx, 0);
    ctx.scale(-1, 1);
    ctx.translate(-cx, 0);
  }
  if (opt.image) {
    drawCover(ctx, opt.image, dx, dy, w, h, opt.width / opt.height);
  } else {
    ctx.fillStyle = opt.fallback || 'rgba(139,92,246,0.85)';
    ctx.beginPath();
    ctx.ellipse(cx, bottom - h * 0.5, w * 0.5, h * 0.5, 0, 0, TAU);
    ctx.fill();
  }
  ctx.restore();

  return { x: cx, y: bottom, w: w, h: h, top: dy, left: dx, scale: s };
}

function screenBBoxFromWorld(ctx, P, x, y, z) {
  return P.project(x, y, z, _t3);
}
