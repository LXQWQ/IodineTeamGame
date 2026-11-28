/**
 * 新宿 100×100 像素街区（整份 src/core/projection.js，来自 jsdh-scrape/game-full.js）
 *   —— 街道/建筑生成、等距画笔、地面图集烘焙、建筑小图缓存、碰撞查询、时段着色。
 *   由 _work/iso3d/extract.js 生成，请勿手改。
 *   用法：加载后 window.City3D 可用（内部自带 Projector；坐标世界 1 单位＝1 格）。
 */
(function(){
'use strict';

// =============================================================
//  2.5D 等距投影（来自街区地图的投影体系）
//  地面两轴 (x, z)，高度 y；世界 1 单位 = 1 格
//  屏幕：sx = (x - z) * TILE/2 + ox
//        sy = (x + z) * TILE_H/2 - 高度像素 + oy
//  另提供 projectPx：高度直接用像素（移植地图建筑时使用）
// =============================================================

const TAU = Math.PI * 2;
const TILE = 60;        // 每格宽（像素）
const TILE_H = 30;      // 每格高（像素）＝ 2:1 等距
const UNIT = 26;        // 1 世界单位（立绘/半径）的像素数
const SQRT1_2 = Math.SQRT1_2;

function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function lerp(a, b, t) { return a + (b - a) * t; }
function rand(a, b) { return a + Math.random() * (b - a); }
function randInt(a, b) { return Math.floor(rand(a, b + 1)); }
function pickOne(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

function dist2(ax, az, bx, bz) { const dx = ax - bx, dz = az - bz; return dx * dx + dz * dz; }
function dist(ax, az, bx, bz) { return Math.sqrt(dist2(ax, az, bx, bz)); }

function angleDiff(a, b) {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

function lerpAngle(a, b, t) { return a + angleDiff(b, a) * t; }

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

/* ============== 照搬参考「新宿像素街区_100x100.html」地图子系统（数据生成/等距画笔/模型/地面绘制全照搬） ============== */
const MAP_W = 100, MAP_H = 100;
const MW = 100, MH = 100;
const RAILX = 44, RAILW = 4, START = { x: 53, y: 51 };
const G = { EMPTY: 0, ROAD: 1, WALK: 2, XWALK: 3, PARK: 4, PLAZA: 5, RAIL: 6, WATER: 7 };
const grid = new Uint8Array(MW * MH);
const occ = new Uint8Array(MW * MH);
const objects = [], colliders = [], traffic = [];
const WORLD = { ruin: false, night: false, zoom: 1, quality: 2, coll: false };
const TW = 48, TH = 24;
const INK_R = '#3b3630';
const SOIL = '#4a443a';
function setG(x0, y0, x1, y1, t) {
  for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(MH - 1, Math.ceil(y1)); y++)
    for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(MW - 1, Math.ceil(x1)); x++) grid[y * MW + x] = t;
}
function getG(x, y) { return (x < 0 || y < 0 || x >= MW || y >= MH) ? G.ROAD : grid[y * MW + x]; }

function usHex2rgb(h){h=h.replace('#','');if(h.length===3)h=h.split('').map(c=>c+c).join('');return[parseInt(h.slice(0,2),16),parseInt(h.slice(2,4),16),parseInt(h.slice(4,6),16)];}
function usRgb2hex(a){return '#'+a.map(v=>Math.max(0,Math.min(255,Math.round(v))).toString(16).padStart(2,'0')).join('');}
function usMix(a,b,t){const A=usHex2rgb(a),B=usHex2rgb(b);return usRgb2hex([0,1,2].map(i=>A[i]+(B[i]-A[i])*t));}
function usShade(c,t){return usMix(c,t>0?'#ffffff':'#000000',Math.abs(t));}
function usBurn(c,amt){return usMix(usMix(c,'#574f43',amt==null?.52:amt),'#221f1b',.16);}
function usHash(n){const x=Math.sin(n*127.1+311.7)*43758.5453;return x-Math.floor(x);}
function usClamp(v,a,b){return v<a?a:v>b?b:v;}
function usLerp(a,b,t){return a+(b-a)*t;}

/* 灯光 / 发光色：夜间不再压暗 */
const GLOW=new Set(['#ffd88e','#ffe3a8','#ffe9b8','#fff2c8','#f2d154','#e0578f','#4fb6e8','#63c98a','#f2c14e','#f6dd72','#e8564a','#f2d06a','#f2efe0','#f4f1e4','#e8e2cc','#d8eee0','#cfe0d8','#fff0d7','#ffe0a2','#ffd9a0','#eab04c','#f6f1e2','#f2d06a','#d8eee0']);
/* 等距画笔：所有建筑、地图共用同一套投影与绘制原语 */
function makePen(ctx,s,ox,oy,opt){
  opt = opt || {};
  const ruin = !!opt.ruin, night = !!opt.night;
  const P = {
    ctx, s, ox, oy, ruin, night,
    iso:(x,y,z)=>{const q=p(x,y,(z||0)*(TILE/48));return[q[0],q[1]];},
    tex:(c)=>{
      if(c==null)return c;
      let v=c;
      if(ruin)v=usBurn(v,.5);
      v=shade(v);
      return v;
    },
    ink:()=>ruin?INK_R:INK,
    lw:(w)=>Math.max(.5,(w==null?1:w)*Math.max(.55,s)),
    /* 空间多边形 */
    poly(pts,fill,stroke,lw){
      ctx.beginPath();
      pts.forEach((p,i)=>{const q=P.iso(p[0],p[1],p[2]||0);i?ctx.lineTo(q[0],q[1]):ctx.moveTo(q[0],q[1]);});
      ctx.closePath();
      if(fill){ctx.fillStyle=P.tex(fill);ctx.fill();}
      if(stroke!==null){ctx.strokeStyle=stroke==='auto'||stroke===undefined?P.ink():P.tex(stroke);ctx.lineWidth=P.lw(lw==null?1:lw);ctx.lineJoin='miter';ctx.stroke();}
    },
    line(a,b,color,width){
      const A=P.iso(a[0],a[1],a[2]||0),B=P.iso(b[0],b[1],b[2]||0);
      ctx.beginPath();ctx.moveTo(A[0],A[1]);ctx.lineTo(B[0],B[1]);
      ctx.strokeStyle=P.tex(color);ctx.lineWidth=P.lw(width==null?1:width);ctx.lineCap='butt';ctx.stroke();
    },
    ell(x,y,z,rx,ry,color,stroke,lw){
      const q=P.iso(x,y,z);
      ctx.beginPath();ctx.ellipse(q[0],q[1],rx*s,ry*s,0,0,Math.PI*2);
      ctx.fillStyle=P.tex(color);ctx.fill();
      if(stroke){ctx.strokeStyle=P.tex(stroke);ctx.lineWidth=P.lw(lw||1);ctx.stroke();}
    },
    /* 水平面（地板 / 屋顶板） */
    quad(x,y,z,w,d,color,stroke,lw){P.poly([[x,y,z],[x+w,y,z],[x+w,y+d,z],[x,y+d,z]],color,stroke==null?null:stroke,lw);},
    /* 立面：固定在 x 平面，沿 y 延伸 */
    fy(x,y0,y1,z,h,color,stroke,lw){P.poly([[x,y0,z],[x,y1,z],[x,y1,z+h],[x,y0,z+h]],color,stroke==null?'auto':stroke,lw);},
    /* 立面：固定在 y 平面，沿 x 延伸 */
    fx(y,x0,x1,z,h,color,stroke,lw){P.poly([[x0,y,z],[x1,y,z],[x1,y,z+h],[x0,y,z+h]],color,stroke==null?'auto':stroke,lw);},
    /* 立方体：先封底与背面，再画顶与两个朝向镜头的立面 */
    box(x,y,z,w,d,h,top,fa,fb,stroke,lw){
      P.fy(x,y,y+d,z,h,usShade(fb,-.34),stroke==='none'?null:'auto',lw);     // -x 背面
      P.fx(y,x,x+w,z,h,usShade(fa,-.34),stroke==='none'?null:'auto',lw);     // -y 背面
      P.quad(x,y,z,w,d,'#5d655c',stroke==='none'?null:'auto',lw);          // 底面
      P.quad(x,y,z+h,w,d,top,stroke==='none'?null:'auto',lw);              // 顶面
      P.fy(x+w,y,y+d,z,h,fa,stroke==='none'?null:'auto',lw);               // +x 主立面
      P.fx(y+d,x,x+w,z,h,fb,stroke==='none'?null:'auto',lw);               // +y 次立面
    },
    shadow(x,y,w,d,a){
      const q=P.iso(x,y,0);
      ctx.save();ctx.globalAlpha=a==null?.16:a;
      ctx.beginPath();ctx.ellipse(q[0]+(w-d)*TW/4*s,q[1]+(w+d)*TH/4*s,(w+d)*TW/3.4*s,(w+d)*TH/3.4*s,0,0,Math.PI*2);
      ctx.fillStyle='#1d2b23';ctx.fill();ctx.restore();
    }
  };
  return P;
}
/* ---------- 窗户 ---------- */
const GLASS='#8fb3ac', GLASS_D='#4d6663', WIN_LIT='#ffd88e', WIN_DARK='#3d4b48';
/* 朝 +y（左下面）的窗：沿 x 展开，w 用格单位 */
function winF(P,y,x,z,w,h,mode){
  const lit = mode==='lit'||(P.night&&mode!=='off');
  P.fx(y,x,x+w,z,h,GLASS_D,null,0);
  P.fx(y-.02,x+.02,x+w-.02,z+.5,h-1,lit?WIN_LIT:(P.night?WIN_DARK:GLASS),'#d6dccb',.5);
  if(lit){P.line([x+w/2,y-.05,z+1],[x+w/2,y-.05,z+h-1],'#f4e3bd',.5);}
  else{P.line([x+w/2,y-.05,z+1],[x+w/2,y-.05,z+h-1],'#e2dccb',.5);}
}
/* 朝 +x（右下面）的窗：沿 y 展开 */
function winS(P,x,y,z,d,h,mode){
  const lit = mode==='lit'||(P.night&&mode!=='off');
  P.fy(x,y,y+d,z,h,GLASS_D,null,0);
  P.fy(x+.02,y+.02,y+d-.02,z+.5,h-1,lit?WIN_LIT:(P.night?WIN_DARK:usShade(GLASS,-.12)),'#d6dccb',.5);
  if(!lit)P.line([x+.05,y+d/2,z+1],[x+.05,y+d/2,z+h-1],'#e2dccb',.5);
}

/* ---------- 损毁装饰 ---------- */
function scorch(P,x,y,w,d,seed){
  for(let i=0;i<3;i++){
    const rx=.18+usHash(seed+i*3)*.3, ry=.14+usHash(seed+i*7)*.25;
    P.ell(x+w*(.2+usHash(seed+i)*.6),y+d*(.2+usHash(seed+i+9)*.6),.4,rx*w*TW/2,ry*d*TH/2,usMix(SOIL,'#2b2723',usHash(seed+i*5)*.6));
  }
}
function rubble(P,x,y,seed,scale){
  scale=scale||1;
  const n=5+Math.floor(usHash(seed)*4);
  for(let i=0;i<n;i++){
    const px=x+usHash(seed+i*2.3)*1.6-.4, py=y+usHash(seed+i*5.7)*1.6-.4;
    const w=.14+usHash(seed+i*1.9)*.22, h=3+usHash(seed+i*3.1)*7*scale;
    P.box(px,py,0,w,w*.8,h,usMix('#8e8779','#5d574c',usHash(seed+i)*.7),usMix('#736c60','#4c463d',usHash(seed+i)*.6),usMix('#8b8476','#5a5449',usHash(seed+i)*.6),'auto',.6);
  }
}
function rebar(P,x,y,z,w,d,seed){
  const n=3+Math.floor(usHash(seed)*3);
  for(let i=0;i<n;i++){
    const px=x+.2+usHash(seed+i*3.7)*(w-.4), py=y+.2+usHash(seed+i*8.1)*(d-.4);
    const h=8+usHash(seed+i*2.2)*16;
    P.line([px,py,z],[px+(usHash(seed+i)-.5)*1.2,py+(usHash(seed+i+3)-.5)*1.2,z+h],'#6b6154',1.2);
  }
}
function crack(P,face,x,y,z,len,h,seed){
  const n=2+Math.floor(usHash(seed)*2);
  for(let i=0;i<n;i++){
    let px=x+usHash(seed+i*4.4)*len, pz=z+usHash(seed+i*6.6)*h*.6;
    let pts=[[px,pz]];
    for(let k=0;k<4;k++){
      px+=(usHash(seed+i+k*1.7)-.5)*.5; pz+=h*.14;
      pts.push([px,pz]);
    }
    for(let k=0;k<pts.length-1;k++){
      if(face==='x')P.line([pts[k][0],y,pts[k][1]],[pts[k+1][0],y,pts[k+1][1]],'#2f2b26',1);
      else P.line([x,pts[k][0],pts[k][1]],[x,pts[k+1][0],pts[k+1][1]],'#2f2b26',1);
    }
  }
}
/* 楼板断裂：塔楼顶部被削掉后的残骸 */
function brokenTop(P,x,y,z,w,d,seed){
  const n=Math.max(3,Math.round(w*1.2));
  for(let i=0;i<n;i++){
    const x0=x+w*i/n, x1=x+w*(i+1)/n, dz=-6-usHash(seed+i*3.3)*26;
    if(usHash(seed+i*9.1)<.22)continue;           // 缺口
    P.box(x0,y,z+dz,x1-x0,d,6+usHash(seed+i*2.7)*10,usMix('#8a8375','#544e44',usHash(seed+i)*.6),'#6a6355','#7d7668','auto',.8);
  }
  rebar(P,x,y,z,w,d,seed);
}
/* 立面破洞（玻璃幕墙被打穿） */
function holes(P,face,x,y,z,w,h,seed){
  const n=2+Math.floor(usHash(seed)*3), avail=Math.max(3,h||10);
  for(let i=0;i<n;i++){
    const len=.5+usHash(seed+i*2.9)*1.3;
    let hh=Math.min(8+usHash(seed+i*4.1)*16, avail*.55);      // 破洞不得穿透残骸顶部
    hh=Math.max(2.5,hh);
    const px=x+.15+usHash(seed+i*6.3)*Math.max(.1,w-len-.3), pz=z+usHash(seed+i*7.7)*Math.max(0,avail-hh-1);
    if(face==='x')P.fy(x,y+px,y+px+len,pz,hh,'#241f1b','#15120f',.7);
    else P.fx(y,x+px,x+px+len,pz,hh,'#241f1b','#15120f',.7);
  }
}
function smoke(P,x,y,z,seed,t){
  const k=(t*0.00022+usHash(seed))%1;
  for(let i=0;i<4;i++){
    const f=(k+i*.25)%1, r=(6+f*26)*(1+usHash(seed+i)*.5);
    P.ctx.save();P.ctx.globalAlpha=(1-f)*.30;
    P.ell(x+Math.sin(f*6+seed)*4,y+Math.cos(f*5+seed)*3,z+30+f*120,r*.9,r*.72,'#8d887c');
    P.ctx.restore();
  }
}

/* =========================================================================
   损毁比例 / 绘制包围盒测量
   ========================================================================= */
/* 损毁后残骸高度：默认只留 8%~26%（近乎夷为平地） */
function ruinH(h,seed,lo,hi){
  lo=lo==null?.08:lo; hi=hi==null?.20:hi;
  return Math.max(Math.min(12,h*.35),h*(lo+usHash((seed||1)*2.7)*(hi-lo)));
}
/* 用真实绘制流程量出物体「贴地那一层」的实际占位，供碰撞体使用。
   只取最低处的几何，避免悬空屋檐 / 雨棚在地面产生看不见的空气墙。 */
function measureObject(o,ruin){
  const items=[];
  const add=(x0,y0,x1,y1,z0,z1)=>{
    if(![x0,y0,x1,y1,z0,z1].every(v=>typeof v==='number'&&isFinite(v)))return;
    items.push({x0:Math.min(x0,x1),y0:Math.min(y0,y1),x1:Math.max(x0,x1),y1:Math.max(y0,y1),
      z0:Math.min(z0,z1),z1:Math.max(z0,z1)});
  };
  const noop=()=>{};
  const stub={beginPath:noop,moveTo:noop,lineTo:noop,closePath:noop,fill:noop,stroke:noop,
    save:noop,restore:noop,ellipse:noop,fillStyle:'',strokeStyle:'',lineWidth:1,
    lineJoin:'',lineCap:'',globalAlpha:1};
  const P=makePen(stub,1,0,0,{ruin:!!ruin,night:false});
  P.poly=(pts)=>{let a=1e9,b=1e9,c=-1e9,d=-1e9,z0=1e9,z1=-1e9;
    for(const p of pts){const X=p[0],Y=p[1],Z=p[2]||0;
      if(!isFinite(X)||!isFinite(Y))continue;
      a=Math.min(a,X);b=Math.min(b,Y);c=Math.max(c,X);d=Math.max(d,Y);z0=Math.min(z0,Z);z1=Math.max(z1,Z);}
    if(a<c||b<d)add(a,b,c,d,z0,z1);};
  P.box=(x,y,z,w,d,h)=>add(x,y,x+w,y+d,z,z+h);
  P.quad=(x,y,z,w,d)=>add(x,y,x+w,y+d,z,z);
  P.fy=(x,a,b,z,h)=>add(x,a,x,b,z,z+h);
  P.fx=(y,a,b,z,h)=>add(a,y,b,y,z,z+h);
  P.line=(p,q)=>add(p[0],p[1],q[0],q[1],p[2]||0,q[2]||0);
  P.ell=(x,y,z,rx,ry)=>{const hx=rx/48+ry/24;add(x-hx,y-hx,x+hx,y+hx,z,z);};
  P.shadow=noop;
  const m=MODELS[o.kind];
  if(!m||!m.draw)return null;
  try{m.draw(P,o.x||0,o.y||0,o);}catch(e){return null;}
  if(!items.length)return null;
  let gz=1e9;for(const it of items)gz=Math.min(gz,it.z0);
  const lim=gz+Math.max(6,(o.h||40)*.06);            // 只保留贴地的一层
  let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;
  for(const it of items){
    if(it.z0>lim)continue;
    if(it.x0<x0)x0=it.x0; if(it.x1>x1)x1=it.x1;
    if(it.y0<y0)y0=it.y0; if(it.y1>y1)y1=it.y1;
  }
  if(!(x0<x1&&y0<y1))return null;
  return {x0:x0,y0:y0,x1:x1,y1:y1};
}
/* =========================================================================
   1. 屋顶 / 塔楼 / 住宅 绘制器
   ========================================================================= */
/* ---------- 屋顶 ---------- */
function roofGable(P,x,y,w,d,z,color,seed){
  const ruin=P.ruin, mid=y+d/2, ridge=z+Math.min(20,d*7+9);
  P.poly([[x,y,z],[x+w,y,z],[x+w,mid,ridge],[x,mid,ridge]],color,'auto',1.4);
  P.poly([[x,mid,ridge],[x+w,mid,ridge],[x+w,y+d,z],[x,y+d,z]],usShade(color,-.2),'auto',1.4);
  for(let i=1;i<6;i++){
    const xx=x+w*i/6;
    P.line([xx,y,z+1],[xx,mid,ridge-1],usShade(color,.12),.6);
    P.line([xx,mid,ridge-1],[xx,y+d,z+1],usShade(color,-.04),.6);
  }
  P.line([x-.12,mid,ridge+.6],[x+w+.12,mid,ridge+.6],usShade(color,.2),1.6);
  if(ruin){
    for(let i=0;i<3;i++){
      const bx=x+w*(.12+usHash(seed+i*3.7)*.6), bw=w*(.1+usHash(seed+i*5.1)*.16);
      const t=usHash(seed+i*2.3)*.7+.15;
      P.poly([[bx,y+usLerp(0,mid,t),usLerp(z,ridge,t)],[bx+bw,y+usLerp(0,mid,t),usLerp(z,ridge,t)],
              [bx+bw,y+usLerp(0,mid,t)+d*.1,usLerp(z,ridge,t)-6],[bx,y+usLerp(0,mid,t)+d*.1,usLerp(z,ridge,t)-6]],'#241f1b','none',0);
    }
    rebar(P,x,mid,ridge,w*.3,d*.2,seed+7);
  }
  return ridge;
}
function roofHip(P,x,y,w,d,z,color,seed){
  const ruin=P.ruin;
  const ix=x+w*.2, iy=y+d*.2, iw=w*.6, id=d*.6, ridge=z+Math.min(18,d*6+8);
  P.poly([[x,y+d,z],[x+w,y+d,z],[ix+iw,iy+id,ridge],[ix,iy+id,ridge]],color,'auto',1.4);
  P.poly([[x+w,y,z],[x+w,y+d,z],[ix+iw,iy+id,ridge],[ix+iw,iy,ridge]],usShade(color,-.16),'auto',1.4);
  P.poly([[x,y,z],[x,y+d,z],[ix,iy+id,ridge],[ix,iy,ridge]],usShade(color,-.28),'auto',1.2);
  P.quad(ix,iy,ridge,iw,id,usShade(color,.1),'auto',1.2);
  for(let i=1;i<5;i++){
    const xx=x+w*i/5;
    P.line([xx,y+d,z+1],[usLerp(ix,ix+iw,usClamp((xx-x)/w,.0,1)),iy+id,ridge],usShade(color,.1),.6);
  }
  if(ruin){
    P.poly([[ix+iw*.2,iy+id*.2,ridge],[ix+iw*.8,iy+id*.2,ridge],[ix+iw*.7,iy+id*.75,ridge],[ix+iw*.3,iy+id*.6,ridge]],'#221e1a','none',0);
    rebar(P,ix,iy,ridge,iw,id,seed+3);
  }
  return ridge;
}
function roofFlat(P,x,y,w,d,z,color,seed){
  P.quad(x,y,z,w,d,color,'auto',1.2);
  P.box(x,y,z,w,d,4,usShade(color,.08),usShade(color,-.1),usShade(color,-.02),'auto',1);           // 女儿墙
  if(!P.ruin){
    P.box(x+w*.22,y+d*.22,z+4,w*.42,d*.4,9,'#b3b8b4','#949a95','#a5aaa6','auto',.9);          // 设备房
    if(usHash(seed)>0.5)P.line([x+w*.5,y+d*.5,z+13],[x+w*.5,y+d*.5,z+30],'#8b9290',1.4);
  }else{
    P.box(x+w*.22,y+d*.22,z+4,w*.42,d*.4,5,'#7d7669','#605b51','#736c60','auto',.9);
    rebar(P,x,y,z+4,w*.5,d*.5,seed+11);
  }
}

/* ---------- 损毁：塌落的屋顶 ---------- */
function collapsedRoof(P,x,y,w,d,z,seed){
  const mid=y+d/2, rz=z+2.5+usHash(seed*1.7)*3.5;
  P.poly([[x,y,z],[x+w*.66,y,z],[x+w*.66,y+d*.5,rz],[x,y+d*.5,rz]],'#3f484a','auto',1.2);
  P.poly([[x,y+d*.5,rz],[x+w*.66,y+d*.5,rz],[x+w*.58,y+d,z-1.5],[x,y+d,z-1.5]],'#333b3d','auto',1.2);
  P.poly([[x+w*.66,y,z],[x+w,y,z],[x+w,y+d*.34,z-1],[x+w*.66,y+d*.28,z]],'#241f1b','none',0);   // 塌空的缺口
  P.line([x+w*.12,mid,rz],[x+w*.26,y+d+.6,0],'#6b6156',2);                                      // 坠落的大梁
  P.line([x+w*.48,mid,rz-1],[x+w*.9,y+d+.75,1],'#6b6156',1.8);
  for(let i=0;i<3;i++){                                                                          // 外露的断筋
    const px=x+.22+usHash(seed+i*3.7)*(w-.44), py=y+d*.3+usHash(seed+i*8.1)*d*.4;
    P.line([px,py,rz],[px+(usHash(seed+i)-.5)*.8,py+(usHash(seed+i+3)-.5)*.8,rz+2+usHash(seed+i*2)*3.5],'#6b6154',1.2);
  }
  rubble(P,x+w*.12,y+d*.42,seed+3,.9);
}
/* ---------- 损毁：整栋塌成废墟壳 ---------- */
const RUIN_SHELL={
  wood:{top:'#8a6845',fa:'#966f48',fb:'#6f5238'},
  plaster:{top:'#b3a894',fa:'#c0b5a0',fb:'#9d9280'},
  rc:{top:'#c2c0b6',fa:'#cfcdc3',fb:'#a6a49a'},
  tile:{top:'#8e9290',fa:'#9aa09c',fb:'#767c78'}
};
function ruinShellOf(kind){
  if(kind==='machiya'||kind==='nagaya'||kind==='izakaya'||kind==='ramen')return RUIN_SHELL.wood;
  if(kind==='suburban'||kind==='home')return RUIN_SHELL.plaster;
  if(kind==='shrine'||kind==='dept')return RUIN_SHELL.tile;
  return RUIN_SHELL.rc;
}
function drawRuin(P,x,y,o,shell){
  const seed=o.seed||1, w=o.w, d=o.d;
  const S=shell||ruinShellOf(o.kind||o.type||'');
  const H=ruinH(o.h||40,seed,.08,.20);
  P.shadow(x,y,w,d+.3,.24);
  P.box(x,y,0,w,d,H,S.top,S.fa,S.fb,'auto',1.3);
  /* 错落的残墙垛：让废墟有断裂的轮廓，而不是一块平整的矮墩 */
  const n=Math.max(2,Math.round(w/1.8));
  for(let i=0;i<n;i++){
    const bx=x+.15+i*(w-.3)/n, bw=(w-.3)/n*.55;
    const hh=H*(.6+usHash(seed+i*4.3)*.35);
    P.box(bx,y+d*.06,0,bw,.14,hh,S.top,usShade(S.fa,-.06),usShade(S.fa,-.16),'auto',1);
  }
  holes(P,'x',x+w,y,1,d,Math.max(4,H-2),seed+2);
  holes(P,'y',x,y+d,1,w,Math.max(4,H-3),seed+5);
  collapsedRoof(P,x,y,w,d,H,seed);
  rubble(P,x-.4,y-.3,seed+13,.85);
  rubble(P,x+w*.5,y+d*.7,seed+21,.8);
  rubble(P,x+w*.12,y+d+.45,seed+33,.7);
  scorch(P,x-.3,y-.28,w+.55,d+.6,seed+31);
  if((o.h||40)>70||usHash(seed*5.3)>.72)smoke(P,x+w*.5,y+d*.5,H,seed,performance.now());
}

/* ---------- 塔楼 ---------- */
function towerMass(P,x,y,z,w,d,h,S,seed,lod){
  P.box(x,y,z,w,d,h,S.top,S.fa,S.fb,'auto',1.4);
  const fh=S.fh||23, n=Math.max(2,Math.round(h/fh));
  if(lod===0){
    for(let i=1;i<4;i++){const zz=z+h*i/4;P.fy(x+w+.02,y+.2,y+d-.2,zz,4,S.glass,null,0);}
    return;
  }
  for(let i=0;i<n;i++){
    const zz=z+4+(h-10)*i/n, zh=(h-10)/n*.6;
    if(zh<2.5)continue;
    P.fy(x+w+.02,y+.16,y+d-.16,zz,zh,S.glass,null,0);
    P.fx(y+d+.02,x+.16,x+w-.16,zz,zh,usShade(S.glass,-.12),null,0);
    if(lod>=2){
      const c1=Math.max(2,Math.round(d/.72));
      for(let c=1;c<c1;c++){const yy=y+.16+(d-.32)*c/c1;P.line([x+w+.05,yy,zz],[x+w+.05,yy,zz+zh],S.wall,1);}
      const c2=Math.max(2,Math.round(w/.72));
      for(let c=1;c<c2;c++){const xx=x+.16+(w-.32)*c/c2;P.line([xx,y+d+.05,zz],[xx,y+d+.05,zz+zh],usShade(S.wall,-.05),1);}
    }
    if(P.night){
      const c1=Math.max(2,Math.round(d/.72));
      for(let c=0;c<c1;c++)if(usHash(seed*3.7+i*7.3+c*2.1)>.5){
        const a=y+.16+(d-.32)*c/c1+.05,b=y+.16+(d-.32)*(c+1)/c1-.05;
        P.fy(x+w+.07,a,b,zz+1,zh-2,WIN_LIT,null,0);
      }
      const c2=Math.max(2,Math.round(w/.72));
      for(let c=0;c<c2;c++)if(usHash(seed*5.9+i*3.1+c*4.7)>.5){
        const a=x+.16+(w-.32)*c/c2+.05,b=x+.16+(w-.32)*(c+1)/c2-.05;
        P.fx(y+d+.07,a,b,zz+1,zh-2,usShade(WIN_LIT,-.08),null,0);
      }
    }
  }
  if(P.ruin){holes(P,'x',x+w,y,6,d,h-10,seed+2);holes(P,'y',x,y+d,6,w,h-10,seed+5);}
}
function crown(P,x,y,z,w,d,seed){
  if(P.ruin)return;
  P.box(x+w*.24,y+d*.24,z,w*.52,d*.5,11,'#adada9','#8f9490','#9ea39f','auto',1);
  P.line([x+w*.5,y+d*.5,z+11],[x+w*.5,y+d*.5,z+30+usHash(seed)*26],'#828a87',1.5);
  P.ell(x+w*.5,y+d*.5,z+30+usHash(seed)*26,2.4,2.4,'#cf5a48');
}
function drawTower(P,x,y,o,style){
  const seed=o.seed||1, lod=o.lod==null?2:o.lod;
  let w=o.w,d=o.d,h0=o.h;
  const ruin=P.ruin;
  const H=ruin?ruinH(h0,seed,.06,.16):h0;
  const S={fa:'#d5d8d1',fb:'#b6bcb4',top:'#c6cbc3',glass:'#7d9ea6',wall:'#cfd6d3',fh:23};
  if(style==='govt'){Object.assign(S,{fa:'#ded7c6',fb:'#c1bba9',top:'#ccc5b4',glass:'#9db1ac',wall:'#d6cfbe',fh:19});}
  else if(style==='cocoon'){Object.assign(S,{fa:'#e9e5da',fb:'#ccc8bc',top:'#e0dbcd',glass:'#aabfba',wall:'#e2ded2',fh:34});}
  else if(style==='dark'){Object.assign(S,{fa:'#6b6459',fb:'#4f4a41',top:'#7a7367',glass:'#41484a',wall:'#615b51',fh:21});}
  else if(style==='blue'){Object.assign(S,{fa:'#8aa8b2',fb:'#688792',top:'#9dbcc4',glass:'#6d93a2',wall:'#8aa8b2',fh:25});}
  else if(style==='twin'){Object.assign(S,{fa:'#dcd8cc',fb:'#beb8aa',top:'#cec9ba',glass:'#8fa5a6',wall:'#d3cec1',fh:22});}
  else if(style==='arch'){Object.assign(S,{fa:'#d8d6cb',fb:'#bab8ad',top:'#c9c7bc',glass:'#7f9d9c',wall:'#cfccc1',fh:26});}
  else if(style==='slab'){Object.assign(S,{fa:'#cdd2cc',fb:'#adb3ac',top:'#bfc5be',glass:'#7a9aa1',wall:'#c6ccc5',fh:20});}
  else if(style==='office'){Object.assign(S,{fa:'#e2dccd',fb:'#c3bdad',top:'#d2ccbc',glass:'#8fa8a4',wall:'#dad4c5',fh:22});}
  P.shadow(x,y,w,d,.19);
  if(style==='govt'){
    const base=H*.3;
    P.box(x,y,0,w,d,base,'#c9c3b3',usShade(S.fa,-.06),usShade(S.fb,-.06),'auto',1.4);
    for(let i=0;i<3;i++)for(let c=0;c<6;c++)
      P.fx(y+d+.02,x+.3+c*(w-.6)/6,x+.3+(c+1)*(w-.6)/6-.12,6+i*base/3.4,base/5,S.glass,null,0);
    const tw=w*.44;
    towerMass(P,x+w*.03,y+d*.08,base,tw,d*.84,H-base,S,seed,lod);
    towerMass(P,x+w*.53,y+d*.08,base,tw,d*.84,H-base-8,S,seed+3,lod);
    if(!ruin){crown(P,x+w*.03,y+d*.08,H,tw,d*.84,seed);crown(P,x+w*.53,y+d*.08,H-8,tw,d*.84,seed+1);}
  }else if(style==='twin'){
    const g=d*.46;
    towerMass(P,x,y,0,w,g,H,S,seed,lod);
    towerMass(P,x,y+g+d*.08,0,w,g,H-14,S,seed+5,lod);
    if(!ruin){crown(P,x,y,H,w,g,seed);crown(P,x,y+g+d*.08,H-14,w,g,seed+2);}
    else{brokenTop(P,x,y,H,w,g,seed);brokenTop(P,x,y+g+d*.08,H-14,w,g,seed+4);}
  }else if(style==='cocoon'){
    P.box(x,y,0,w,d,H,S.top,S.fa,S.fb,'auto',1.4);
    if(lod>0){
      const step=Math.max(9,20-lod*4);
      for(let i=-6;i<24;i++){
        const z0=i*step;
        if(z0>H)break;
        P.line([x+w+.02,y+.1,Math.max(0,z0)],[x+w+.02,y+d-.1,Math.max(0,z0)+d*11],'#b9b3a4',1);
        P.line([x+w+.02,y+d-.1,Math.max(0,z0)],[x+w+.02,y+.1,Math.max(0,z0)+d*11],'#c6c0b1',1);
        P.line([x+.1,y+d+.02,Math.max(0,z0)],[x+w-.1,y+d+.02,Math.max(0,z0)+w*11/1.6],'#b3ada0',1);
      }
      for(let i=0;i<4;i++){const zz=H*.2+i*H*.22;P.fy(x+w+.03,y+.14,y+d-.14,zz,H*.06,S.glass,null,0);}
    }
    if(P.night)for(let i=0;i<14;i++)if(usHash(seed+i)>.5){const zz=6+i*H/15;P.fy(x+w+.06,y+.2+usHash(seed+i*3)*(d-.4),y+.5+usHash(seed+i*3)*(d-.4),zz,H/22,WIN_LIT,null,0);}
    if(!ruin)P.ell(x+w*.5,y+d*.5,H+3,w*.3,d*.3,'#dcd8c9');
    else{brokenTop(P,x,y,H,w,d,seed);holes(P,'x',x+w,y,8,d,H-20,seed+2);}
  }else if(style==='dark'){
    towerMass(P,x,y,0,w,d,H,S,seed,lod);
    if(lod>=2){
      const n1=Math.max(3,Math.round(w/.55)), n2=Math.max(3,Math.round(d/.55));
      for(let c=0;c<n1;c++){const xx=x+.2+c*(w-.4)/n1;P.line([xx,y+d+.03,3],[xx,y+d+.03,H-2],'#3f3a33',1.2);}
      for(let c=0;c<n2;c++){const yy=y+.2+c*(d-.4)/n2;P.line([x+w+.03,yy,3],[x+w+.03,yy,H-2],'#3f3a33',1.2);}
    }
    if(!ruin)crown(P,x,y,H,w,d,seed);else brokenTop(P,x,y,H,w,d,seed);
  }else if(style==='arch'){
    const base=H*.28;
    P.box(x,y,0,w,d,base,'#c9c7bc','#d3d1c6','#b6b4a9','auto',1.4);
    // 拱廊
    const n=Math.max(3,Math.round(w/1.5));
    for(let i=0;i<n;i++){
      const cx=x+.3+i*(w-.6)/n, cw=(w-.6)/n-.3;
      P.fy(x+w+.02,y+.14+0,y+d-.14,0,0,'#000',null,0);
      P.poly([[x+w+.02,cx,2],[x+w+.02,cx,base*.8],[x+w+.02,cx+cw,base*.8],[x+w+.02,cx+cw,2]],'#3c4a48','auto',1);
      P.poly([[x+w+.02,cx+cw*.5,base*.8],[x+w+.02,cx+cw,base*.8],[x+w+.02,cx+cw,base*.95],[x+w+.02,cx+cw*.5,base*.95]],'#6d8f8b',null,0);
    }
    towerMass(P,x+w*.06,y+d*.1,base,w*.88,d*.8,H-base,S,seed,lod);
    if(!ruin)crown(P,x+w*.06,y+d*.1,H,w*.88,d*.8,seed);else brokenTop(P,x+w*.06,y+d*.1,H,w*.88,d*.8,seed);
  }else{
    towerMass(P,x,y,0,w,d,H,S,seed,lod);
    if(!ruin)crown(P,x,y,H,w,d,seed);else brokenTop(P,x,y,H,w,d,seed);
  }
  if(ruin){
    rubble(P,x-.45,y-.4,seed+13,Math.min(1.4,w/4));
    rubble(P,x+w*.45,y+d*.72,seed+21,Math.min(1.2,w/5));
    scorch(P,x-.3,y-.3,w+.6,d+.65,seed+31);
    smoke(P,x+w*.5,y+d*.5,H,seed,performance.now());
  }
}
/* ---------- 住宅 ---------- */
function drawHouse(P,x,y,o,kind){
  const seed=o.seed||1, ruin=P.ruin;
  let w=o.w,d=o.d,h=o.h;
  if(ruin){drawRuin(P,x,y,o,ruinShellOf(kind));return;}
  P.shadow(x,y,w,d,.16);
  if(kind==='machiya'){
    const z1=h*.55;
    P.box(x,y,0,w,d,z1,'#a07a58','#ad8459','#c19166','auto',1.2);
    roofGable(P,x-.16,y-.14,w+.32,d+.28,z1,ruin?'#3f4a4c':'#46575b',seed);
    for(let i=0;i<5;i++)P.line([x+.2+i*(w-.4)/4,y+d+.03,3],[x+.2+i*(w-.4)/4,y+d+.03,z1-3],'#8d6a4c',1);
    winF(P,y+d+.02,x+.35,z1*.32,w*.34,h*.2,P.night?'lit':'off');
    winF(P,y+d+.02,x+w*.55,z1*.32,w*.3,h*.2,(P.night&&usHash(seed)>.4)?'lit':'off');
    winS(P,x+w+.02,y+.35,8,d*.42,13,(P.night&&usHash(seed+2)>.5)?'lit':'off');
    // 暖帘 / 店门
    P.box(x+w*.3,y+d+.02,0,w*.42,.06,26,'#4c3b32','#3d2f28','#5b4739','auto',1);
    if(!ruin)P.box(x+w*.33,y+d+.06,20,w*.36,.04,9,'#c04c40','#93382f','#cf5b4c','auto',.8);
    if(!ruin&&P.night)P.ell(x+w*.5,y+d+1.2,34,5,4,'#f2b55e');
    if(ruin){rubble(P,x-.4,y+d*.4,seed+9,1);holes(P,'y',x,y+d,4,w,z1-6,seed+4);}
  }else if(kind==='suburban'){
    const z1=h*.72;
    P.box(x,y,0,w,d,z1,'#e7e0d0','#ded7c6','#efe9db','auto',1.2);
    roofHip(P,x-.12,y-.1,w+.24,d+.2,z1,ruin?'#414c4e':'#4c5c60',seed);
    winF(P,y+d+.02,x+.35,14,w*.3,17,(P.night&&usHash(seed)>.35)?'lit':'off');
    winF(P,y+d+.02,x+w*.62,14,w*.26,17,(P.night&&usHash(seed+1)>.6)?'lit':'off');
    winS(P,x+w+.02,y+.4,14,d*.4,17,(P.night&&usHash(seed+3)>.5)?'lit':'off');
    // 玄关 + 车库
    P.box(x+w*.62,y+d+.02,0,w*.3,.08,27,'#6b574c','#54463d','#7b6656','auto',1);
    if(!ruin){
      P.box(x+.05,y+d+.02,0,w*.4,.06,22,'#cfcabd','#adaa9d','#dcd7cb','auto',1);
      P.quad(x+.15,y+d*.55,z1*.62,w*.28,d*.3,'#3f5f6e','auto',.8);   // 太阳能板
    }
    if(ruin){rubble(P,x+w*.3,y+d*.9,seed+6,1);holes(P,'y',x,y+d,4,w*.8,z1-8,seed+2);}
  }else if(kind==='nagaya'){
    const z1=h*.6, n=Math.max(3,Math.round(w/2.3));
    P.box(x,y,0,w,d,z1,'#b0875f','#a67f57','#bd9166','auto',1.2);
    roofGable(P,x-.14,y-.12,w+.28,d+.24,z1,ruin?'#3e484a':'#48575a',seed);
    for(let i=0;i<n;i++){
      const cx=x+.2+i*(w-.4)/n;
      winF(P,y+d+.02,cx,10,(w-.6)/n-.35,h*.22,(P.night&&usHash(seed+i)>.45)?'lit':'off');
      P.box(cx,y+d+.03,0,(w-.6)/n-.3,.06,22,'#57443a','#45352d','#634e40','auto',.9);
      if(!ruin)P.box(cx+.05,y+d+.08,15,(w-.6)/n-.4,.03,7,i%2?'#c04c40':'#3f6d62',i%2?'#93382f':'#2f5450',i%2?'#cf5b4c':'#4a7b74','auto',.7);
    }
    if(ruin)rubble(P,x+w*.2,y+d,seed+5,1);
  }else if(kind==='mansion'){
    const floors=Math.max(5,Math.round(h/24));
    P.box(x,y,0,w,d,h,'#d8d5cb','#e6e2d7','#c8c5ba','auto',1.3);
    for(let f=0;f<floors;f++){
      const z=6+f*(h-12)/floors, zh=(h-12)/floors*.62;
      P.fy(x+w+.02,y+.12,y+d-.12,z,zh,'#7f9ea2',null,0);
      P.fx(y+d+.02,x+.12,x+w-.12,z,zh,'#75939a',null,0);
      P.fy(x+w+.06,y+.1,y+d-.1,z+zh,z*.0+4,'#cfccc0','auto',.7);      // 阳台栏板
      P.fx(y+d+.06,x+.1,x+w-.1,z+zh,4,'#c4c1b5','auto',.7);
      if(P.night){
        for(let c=0;c<3;c++)if(usHash(seed+f*3.1+c)>.5){
          const a=y+.14+(d-.28)*c/3,b=y+.14+(d-.28)*(c+1)/3-.04;
          P.fy(x+w+.08,a,b,z+1,zh-1,WIN_LIT,null,0);
        }
      }
    }
    roofFlat(P,x,y,w,d,h,'#c7c4b9',seed);
    if(ruin){holes(P,'x',x+w,y,6,d,h-20,seed+2);rubble(P,x+w*.2,y+d,seed+8,1.6);}
  }else{ // danchi 团地
    const floors=Math.max(4,Math.round(h/26));
    P.box(x,y,0,w,d,h,'#ded9c9','#e8e3d4','#cbc6b6','auto',1.3);
    for(let f=0;f<floors;f++){
      const z=5+f*(h-10)/floors, zh=(h-10)/floors*.5;
      for(let i=0;i<4;i++){
        const cx=x+.25+i*(w-.6)/4;
        winF(P,y+d+.02,cx,z,(w-.6)/4-.28,zh,(P.night&&usHash(seed+f*5+i)>.45)?'lit':'off');
        winS(P,x+w+.02,y+.3+i*(d-.6)/4,z,(d-.6)/4-.2,zh,(P.night&&usHash(seed+f*7+i*3)>.6)?'lit':'off');
      }
      P.fy(x+w+.04,y+.08,y+d-.08,z+zh,3,'#d8d3c4','auto',.7);
    }
    P.box(x+w*.44,y+d+.02,0,w*.16,d+.06,h+6,'#cfc9b8','#b9b3a2','#ded8c8','auto',1);   // 楼梯间
    roofFlat(P,x,y,w,d,h,'#c6c1b4',seed);
    if(ruin){rubble(P,x+w*.3,y+d,seed+4,1.4);holes(P,'y',x,y+d,5,w*.7,h-24,seed+6);}
  }
}
/* =========================================================================
   2. 店铺 / 车辆 / 绿化 / 街道设施 / 地标
   ========================================================================= */
/* ---------- 招牌与霓虹 ---------- */
function signBoard(P,x,y,z,w,h,color,text){
  P.box(x,y,z,w,.12,h,usShade(color,.1),usShade(color,-.12),color,'auto',1);
  if(!P.ruin&&text){
    const n=Math.max(2,Math.round(w*1.2));
    for(let i=0;i<n;i++)if(usHash(i*3.1+x)>0.35)
      P.fx(y+.14,x+.14+i*(w-.28)/n,x+.14+(i+.6)*(w-.28)/n,z+h*.28,h*.42,'#f6f1e2',null,0);
  }
}
function neonBar(P,x,y,z,w,h,color){
  if(P.ruin){P.fy(x,y,y+w,z,h,'#4a443c','auto',.6);return;}
  P.ctx.save();
  if(P.night){P.ctx.globalAlpha=.34;P.ell(x,y+w/2,z+h/2,14,14,color);P.ctx.globalAlpha=1;}
  P.fy(x,y,y+w,z,h,P.night?usShade(color,.25):color,'auto',.8);
  P.ctx.restore();
}
/* ---------- 店铺 ---------- */
function drawShop(P,x,y,o,kind){
  const seed=o.seed||1, ruin=P.ruin, w=o.w, d=o.d, h=o.h;
  if(ruin){drawRuin(P,x,y,o,ruinShellOf(kind));return;}
  P.shadow(x,y,w,d,.17);
  if(kind==='dept'){                                   // 百货店（伊势丹 / 高岛屋）
    const z1=h*.84;
    P.box(x,y,0,w,d,z1,'#d9d2c0','#e2dbc9','#c8c1b0','auto',1.4);
    for(let c=0;c<Math.round(w/1.6);c++){               // 壁柱
      const xx=x+.25+c*(w-.5)/Math.round(w/1.6);
      P.line([xx,y+d+.03,6],[xx,y+d+.03,z1-8],'#efe8d8',1.6);
      const yy=y+.25+c*(d-.5)/Math.max(2,Math.round(d/1.6));
      P.line([x+w+.03,yy,8],[x+w+.03,yy,z1-10],'#efe8d8',1.5);
    }
    const floors=Math.max(3,Math.round(z1/38));
    for(let f=0;f<floors;f++){
      const zz=10+f*(z1-16)/floors, zh=(z1-16)/floors*.55;
      P.fy(x+w+.02,y+.18,y+d-.18,zz,zh,'#7fa0a4',null,0);
      P.fx(y+d+.02,x+.18,x+w-.18,zz,zh,'#89a9ac',null,0);
      if(P.night){
        for(let c=0;c<3;c++)if(usHash(seed+f*3.7+c)>.4){
          const a=y+.2+(d-.36)*c/3,b=y+.2+(d-.36)*(c+1)/3-.05;
          P.fy(x+w+.06,a,b,zz+1,zh-2,WIN_LIT,null,0);
        }
        for(let c=0;c<4;c++)if(usHash(seed+f*5.1+c*2)>.4){
          const a=x+.2+(w-.36)*c/4,b=x+.2+(w-.36)*(c+1)/4-.05;
          P.fx(y+d+.06,a,b,zz+1,zh-2,WIN_LIT,null,0);
        }
      }
    }
    P.box(x-.1,y+d+.02,z1*.62,w+.2,.22,h-z1*.62,'#efe9da','#cdc6b4','#f4eee1','auto',1.2);   // 檐口
    if(!ruin){
      P.box(x+.1,y+d+.05,z1-4,w-.2,.16,4,'#b9b3a1','#b9b3a1','#b9b3a1','none',0);
      for(let i=0;i<3;i++)P.ell(x+.5+i*(w-1)/2,y+d+.4,h+6,10,7,i%2?'#7c9a6c':'#8aa877');      // 屋顶庭园
    }
    // 入口雨棚
    P.box(x+w*.2,y+d+.06,0,w*.6,.5,26,'#4f5a56','#3f4946','#5e6a63','auto',1);
    P.box(x+w*.2,y+d+.5,24,w*.6,.6,4,'#e8e2d2','#c8c2b2','#efe9da','auto',.9);
    signBoard(P,x+w*.22,y+d+.62,32,w*.56,20,ruin?'#5c544a':'#3f6f66','三越伊势丹');
    if(ruin){rubble(P,x+w*.1,y+d+.8,seed+3,1.6);holes(P,'y',x,y+d,6,w*.8,z1-20,seed+7);}
  }else if(kind==='marui'){                             // 丸井 0101
    P.box(x,y,0,w,d,h,'#f0ece1','#f4f0e6','#ded9cd','auto',1.4);
    for(let f=0;f<Math.max(3,Math.round(h/40));f++){
      const zz=8+f*(h-14)/Math.max(3,Math.round(h/40)), zh=(h-14)/Math.max(3,Math.round(h/40))*.6;
      P.fy(x+w+.02,y+.16,y+d-.16,zz,zh,'#8aabae',null,0);
      P.fx(y+d+.02,x+.16,x+w-.16,zz,zh,'#93b2b4',null,0);
      if(P.night){for(let c=0;c<3;c++)if(usHash(seed+f*3+c)>.45){const a=y+.18+(d-.32)*c/3;P.fy(x+w+.06,a,a+(d-.32)/3-.05,zz+1,zh-2,WIN_LIT,null,0);}}
    }
    if(!ruin){
      P.box(x-.06,y+d+.04,h*.72,w+.12,.2,16,'#c04a3f','#8f342c','#d4594d','auto',1);
      for(let i=0;i<4;i++)P.box(x+w*.18+i*w*.2,y+d+.24,h*.72+3,w*.13,.03,10,i%2?'#f6f2e6':'#f6f2e6',usShade(i%2?'#f6f2e6':'#f6f2e6',-.18),usShade(i%2?'#f6f2e6':'#f6f2e6',.06),'auto',.7);
      neonBar(P,x+w+.04,y+.2,h*.3,d*.6,10,'#e0578f');
    }else{P.box(x-.06,y+d+.04,h*.72,w*.12,.2,10,'#6a5b53',usShade('#6a5b53',-.18),usShade('#6a5b53',.06),'auto',1);}
    P.box(x+w*.15,y+d+.06,0,w*.7,.5,24,'#555f5b','#454e4b','#64706a','auto',1);
    if(ruin)rubble(P,x+w*.2,y+d+.9,seed+5,1.2);
  }else if(kind==='lumine'){                            // LUMINE
    P.box(x,y,0,w,d,h,'#f2efe6','#f7f4ec','#e0ddd2','auto',1.4);
    for(let f=0;f<Math.max(3,Math.round(h/36));f++){
      const zz=6+f*(h-12)/Math.max(3,Math.round(h/36)), zh=(h-12)/Math.max(3,Math.round(h/36))*.62;
      P.fy(x+w+.02,y+.14,y+d-.14,zz,zh,'#7ea3a6',null,0);
      P.fx(y+d+.02,x+.14,x+w-.14,zz,zh,'#88adae',null,0);
      if(P.night){for(let c=0;c<4;c++)if(usHash(seed+f*4.1+c)>.45){const a=x+.16+(w-.32)*c/4;P.fx(y+d+.06,a,a+(w-.32)/4-.05,zz+1,zh-2,WIN_LIT,null,0);}}
    }
    if(!ruin){
      P.box(x-.05,y+d+.04,h*.62,w+.1,.18,13,'#4d7f63','#3b6750','#5c8f70','auto',1);
      for(let i=0;i<6;i++)P.fx(y+d+.22,x+.2+i*(w-.4)/6,x+.2+(i+.55)*(w-.4)/6,h*.62+3,8,'#f4f1e4',null,0);
    }
    P.box(x+w*.2,y+d+.06,0,w*.6,.5,22,'#4d5854','#3f4945','#5b6761','auto',1);
    if(ruin)rubble(P,x+w*.3,y+d+1,seed+9,1);
  }else if(kind==='yodobashi'){                         // 友都八喜
    P.box(x,y,0,w,d,h,'#f0d96a','#f4e07c','#dcc158','auto',1.4);
    for(let f=0;f<Math.max(3,Math.round(h/38));f++){
      const zz=6+f*(h-14)/Math.max(3,Math.round(h/38)), zh=(h-14)/Math.max(3,Math.round(h/38))*.55;
      P.fy(x+w+.02,y+.14,y+d-.14,zz,zh,'#3d4b4c',null,0);
      P.fx(y+d+.02,x+.14,x+w-.14,zz,zh,'#455355',null,0);
      if(P.night)for(let c=0;c<5;c++)if(usHash(seed+f*2.7+c)>.4){const a=x+.16+(w-.32)*c/5;P.fx(y+d+.06,a,a+(w-.32)/5-.04,zz+1,zh-2,WIN_LIT,null,0);}
    }
    if(!ruin){
      P.box(x-.08,y+d+.05,h,w+.16,.24,26,'#2f3a3c','#232b2d','#3a4648','auto',1.2);
      for(let i=0;i<5;i++)P.fx(y+d+.3,x+.25+i*(w-.5)/5,x+.25+(i+.6)*(w-.5)/5,h+7,14,['#f2d154','#f2d154','#e0578f','#f2d154','#f2d154'][i],null,0);
      neonBar(P,x+w+.04,y+.2,h*.2,d*.5,8,'#f2c14e');
    }
    if(ruin){holes(P,'y',x,y+d,6,w*.7,h*.6,seed+2);rubble(P,x+w*.5,y+d+1,seed+6,1.4);}
  }else if(kind==='konbini'){                           // 便利店
    P.box(x,y,0,w,d,h,'#f1efe4','#f5f3ea','#e2dfd3','auto',1.3);
    P.fy(x+w+.02,y+.16,y+d-.16,h*.22,h*.5,'#8fb3ac',null,0);
    P.fx(y+d+.02,x+.16,x+w-.16,h*.22,h*.5,'#9abdb6',null,0);
    if(P.night){P.fy(x+w+.04,y+.2,y+d-.2,h*.24,h*.46,'#ffe9b8',null,0);P.fx(y+d+.04,x+.2,x+w-.2,h*.24,h*.46,'#ffe9b8',null,0);}
    for(let i=0;i<3;i++)P.line([x+w+.03,y+.2+(d-.4)*i/2,h*.22],[x+w+.03,y+.2+(d-.4)*i/2,h*.72],'#cfcabb',1);
    if(!ruin){
      const bands=['#e07b2c','#3f7a52','#c04a3f'];
      for(let i=0;i<3;i++)P.box(x-.06,y+d+.04,h*.5+i*8,w+.12,.14,6,bands[i],usShade(bands[i],-.18),usShade(bands[i],.06),'auto',.8);
      P.box(x-.06,y+d+.05,h*.78,w+.12,.16,7,'#f0f0e6',usShade('#f0f0e6',-.18),usShade('#f0f0e6',.06),'auto',.8);
      neonBar(P,x+w+.04,y+.2,h*.3,d*.4,9,'#4fb6e8');
    }else{P.box(x-.06,y+d+.04,h*.74,w*.5,.14,6,'#6b6156',usShade('#6b6156',-.18),usShade('#6b6156',.06),'auto',.8);}
    P.box(x+w*.1,y+d+.06,0,w*.8,.4,20,'#5b6663','#4a5451','#697570','auto',.9);
    if(ruin)rubble(P,x+w*.2,y+d+.9,seed+4,.9);
  }else if(kind==='ramen'){                             // 拉面店
    const z1=h*.72;
    P.box(x,y,0,w,d,z1,'#b98d63','#c19468','#c99c72','auto',1.2);
    roofGable(P,x-.14,y-.12,w+.28,d+.24,z1,ruin?'#3e484a':'#48565a',seed);
    P.fy(x+w+.02,y+.2,y+d-.2,z1*.25,z1*.4,'#8fb3ac',null,0);
    if(P.night)P.fy(x+w+.04,y+.24,y+d-.24,z1*.27,z1*.36,'#ffe0a2',null,0);
    // 暖帘
    P.box(x+w*.12,y+d+.06,z1*.34,w*.76,.08,z1*.32,ruin?'#5b5349':'#a63d34',ruin?'#4a433a':'#8f312a',ruin?'#645b50':'#b54a3e','auto',.9);
    if(!ruin){
      for(let i=0;i<3;i++)P.fx(y+d+.16,x+w*.2+i*w*.24,x+w*.2+(i+.5)*w*.24,z1*.42,z1*.16,'#f4eee0',null,0);
      P.ell(x+w*.2,y+d+.9,z1*.86,5,6,'#d9534a');P.ell(x+w*.8,y+d+.9,z1*.86,5,6,'#d9534a');
      if(P.night){P.ell(x+w*.2,y+d+.9,z1*.86,8,9,'#f2d06a');P.ell(x+w*.8,y+d+.9,z1*.86,8,9,'#f2d06a');}
    }
    // 立看板
    if(!ruin){P.box(x+w*.9,y+d+.3,0,.5,.1,26,'#d8cbb0','#b8ab92','#e6d9bd','auto',.8);}
    if(ruin)rubble(P,x+w*.3,y+d+.9,seed+2,.8);
  }else if(kind==='izakaya'){                           // 黄金街小酒吧
    const z1=h*.78;
    P.box(x,y,0,w,d,z1,'#8f6a4c','#9a7352','#a67d5a','auto',1.2);
    roofGable(P,x-.12,y-.1,w+.24,d+.2,z1,ruin?'#3c4547':'#47565a',seed);
    for(let i=0;i<4;i++)P.line([x+.2+i*(w-.4)/3,y+d+.03,4],[x+.2+i*(w-.4)/3,y+d+.03,z1-4],'#7a5a3f',1);
    P.fy(x+w+.02,y+.25,y+d*.55,z1*.3,z1*.34,(P.night&&usHash(seed)>.3)?'#ffd9a0':'#7e8f7c',null,0);
    P.box(x+w*.25,y+d+.05,z1*.2,w*.5,.08,22,'#4a3a31','#3b2e27','#57443a','auto',.9);
    if(!ruin){
      P.box(x+w*.28,y+d+.12,z1*.42,w*.44,.06,10,'#c9403a','#98302b','#d4544a','auto',.8);
      P.box(x+w*.66,y+d+.5,14,.42,.42,30,'#e8dcc0','#c9bda2','#f0e4c8','auto',.8);   // 灯箱
      if(P.night){P.ctx.save();P.ctx.globalAlpha=.3;P.ell(x+w*.85,y+d+.7,32,16,16,'#f2c66a');P.ctx.restore();}
      P.ell(x+w*.18,y+d+1,z1*.9,4,5,'#d9534a');
    }
    if(ruin)rubble(P,x+w*.2,y+d+.8,seed+3,.8);
  }else if(kind==='theater'){                           // 电影院
    P.box(x,y,0,w,d,h,'#d5cfc0','#dcd6c7','#c2bcae','auto',1.4);
    P.box(x+.4,y+d+.05,h*.3,w-.8,.3,h*.4,'#3c4a4c','#2f3b3d','#47565a','auto',1);
    if(!ruin){
      for(let i=0;i<4;i++)P.fx(y+d+.36,x+.6+i*(w-1.2)/4,x+.6+(i+.75)*(w-1.2)/4,h*.34,h*.3,['#d9534a','#4fb6e8','#f2c14e','#63c98a'][i],null,0);
      P.box(x-.08,y+d+.06,h*.82,w+.16,.22,22,'#2f3a3c','#232b2d','#3a4648','auto',1);
      for(let i=0;i<6;i++)P.fx(y+d+.28,x+.2+i*(w-.4)/6,x+.2+(i+.6)*(w-.4)/6,h*.84,12,'#f2d154',null,0);
      neonBar(P,x+w+.04,y+.2,h*.2,d*.6,10,'#e0578f');
      neonBar(P,x+w+.04,y+d*.1,h*.55,d*.3,7,'#4fb6e8');
    }else{P.box(x+.4,y+d+.05,h*.3,w*.6,.3,h*.3,'#3a3630',usShade('#3a3630',-.18),usShade('#3a3630',.06),'auto',1);}
    P.box(x+w*.15,y+d+.06,0,w*.7,.6,24,'#4f5a56','#3f4946','#5e6a63','auto',1);
    if(ruin)rubble(P,x+w*.3,y+d+1,seed+8,1.4);
  }else{                                                // ALTA 大屏
    P.box(x,y,0,w,d,h,'#ded9cc','#e6e1d4','#cbc6b8','auto',1.4);
    for(let f=0;f<Math.max(3,Math.round(h/36));f++){
      const zz=6+f*(h-14)/Math.max(3,Math.round(h/36)), zh=(h-14)/Math.max(3,Math.round(h/36))*.5;
      P.fx(y+d+.02,x+.16,x+w-.16,zz,zh,'#8aa8a6',null,0);
      if(P.night)for(let c=0;c<3;c++)if(usHash(seed+f*3+c)>.5){const a=x+.18+(w-.36)*c/3;P.fx(y+d+.06,a,a+(w-.36)/3-.05,zz+1,zh-2,WIN_LIT,null,0);}
    }
    if(!ruin){
      P.box(x+w*.12,y+d+.06,h*.42,w*.76,.28,h*.34,'#2b3335','#22292b','#39454a','auto',1.2);
      for(let r=0;r<4;r++)for(let c=0;c<5;c++){
        const col=P.night?['#f2d154','#e0578f','#4fb6e8','#63c98a','#f2f2ea'][(r*5+c)%5]:['#9fb3b0','#a8bcb8','#9fb3b0','#a8bcb8','#b3c6c2'][(r*5+c)%5];
        P.fx(y+d+.38,x+w*.16+c*w*.14,x+w*.16+(c+.82)*w*.14,h*.46+r*h*.07,h*.05,col,null,0);
      }
      if(P.night){P.ctx.save();P.ctx.globalAlpha=.22;P.ell(x+w*.5,y+d+1,h*.6,60,50,'#f2d154');P.ctx.restore();}
      neonBar(P,x+w+.04,y+.2,h*.16,d*.5,9,'#4fb6e8');
    }else{P.box(x+w*.12,y+d+.06,h*.42,w*.5,.28,h*.3,'#2f2c27',usShade('#2f2c27',-.18),usShade('#2f2c27',.06),'auto',1);}
    if(ruin)rubble(P,x+w*.2,y+d+1,seed+2,1.2);
  }
}
/* ---------- 车辆 ---------- */
function drawCar(P,x,y,o){
  const type=o.type||'sedan', seed=o.seed||1, dir=o.dir||0, ruin=P.ruin;
  const spec={sedan:[2.3,1.05,26,'#3f4a52','#d8d4c8','#2f3a42'],
              taxi:[2.35,1.05,27,'#e8c14e','#2f3a42','#1f272b'],
              kei:[1.75,1.0,28,'#eae6da','#cfcabb','#3f4a4e'],
              van:[2.5,1.15,32,'#e6e2d6','#cfcabb','#4a545a'],
              truck:[2.9,1.2,36,'#e4e0d4','#5b6a70','#4a545a'],
              bus:[4.6,1.3,44,'#4d7f63','#e8e4d8','#3d4f57'],
              train:[11,1.7,46,'#c9d273','#dfe3e0','#3f4a4c']}[type];
  let L=o.len||spec[0], Wd=spec[1], ZH=spec[2];
  const body=spec[3], roofC=spec[4], glass=spec[5];
  const bx=(a0,b0,z,la,lb,h,top,longC,shortC,st,lw)=>{
    if(dir===0)P.box(x+a0,y+b0,z,la,lb,h,top,longC,shortC,st==null?'auto':st,lw==null?1:lw);
    else P.box(x+b0,y+a0,z,lb,la,h,top,shortC,longC,st==null?'auto':st,lw==null?1:lw);
  };
  const pt=(a,b,z)=>dir?[x+b,y+a,z]:[x+a,y+b,z];
  const L2=(a,b)=>dir?[x+b,y+a]:[x+a,y+b];
  P.shadow(x,y,L,Wd,.2);
  const zh0=7;                                            // 底盘高
  bx(0,0,zh0,L,Wd,ZH-zh0,usShade(body,.12),body,usShade(body,-.12),'auto',1);
  // 车厢
  const cabA=L*.2, cabL=L*.56, cabZ=zh0+ZH-zh0, cabH=ZH*.62;
  if(ruin){
    bx(cabA,Wd*.06,zh0+ZH-zh0,cabL,Wd*.88,4,'#5c564c',usShade(body,-.3),'#4e483f','auto',1);
    P.poly([pt(cabA+.2,Wd*.12,ZH+4),pt(cabA+cabL,Wd*.2,ZH+2),pt(cabA+cabL,Wd*.8,ZH+1),pt(cabA,Wd*.9,ZH+5)],'#2e2a25','none',0);
  }else{
    bx(cabA,Wd*.06,zh0+ZH-zh0-4,cabL,Wd*.88,cabH,roofC,glass,usShade(glass,-.1),'auto',1);
    // 车窗
    bx(cabA+.08,Wd*.02,zh0+ZH-zh0-2,cabL*.34,Wd*.96,cabH*.6,glass,glass,usShade(glass,-.12),'none',0);
    bx(cabA+cabL*.42,Wd*.02,zh0+ZH-zh0-2,cabL*.5,Wd*.96,cabH*.6,glass,glass,usShade(glass,-.12),'none',0);
    if(P.night){bx(cabA+.1,Wd*.04,zh0+ZH-zh0-1,cabL*.3,Wd*.92,cabH*.55,'#ffe3a8','#ffe3a8','#ffe3a8','none',0);}
  }
  // 轮子
  for(const [a,b] of [[L*.16,-.02],[L*.16,Wd-.24],[L*.78,-.02],[L*.78,Wd-.24]]){
    if(ruin&&usHash(seed+a*3+b)>0.6)continue;
    bx(a,b,0,.42,.24,zh0+2,'#2b2a28','#232220','#2f2e2b','none',0);
  }
  // 灯
  if(!ruin){
    if(dir===0){P.fy(x+L+.02,y+.12,y+.4,zh0+4,5,P.night?'#fff2c8':'#e8e2cc','none',0);P.fy(x+L+.02,y+Wd-.4,y+Wd-.12,zh0+4,5,P.night?'#fff2c8':'#e8e2cc','none',0);
                P.fy(x+.02,y+.14,y+.38,zh0+4,4,'#c9503f','none',0);P.fy(x+.02,y+Wd-.38,y+Wd-.14,zh0+4,4,'#c9503f','none',0);}
    else{P.fx(y+L+.02,x+.12,x+.4,zh0+4,5,P.night?'#fff2c8':'#e8e2cc','none',0);P.fx(y+L+.02,x+Wd-.4,x+Wd-.12,zh0+4,5,P.night?'#fff2c8':'#e8e2cc','none',0);
         P.fx(y+.02,x+.14,x+.38,zh0+4,4,'#c9503f','none',0);P.fx(y+.02,x+Wd-.38,x+Wd-.14,zh0+4,4,'#c9503f','none',0);}
  }
  if(type==='taxi'&&!ruin){
    bx(L*.42,Wd*.3,ZH+2,.5,Wd*.4,7,'#e8c14e','#c9a33c','#e8c14e','auto',.8);   // 行灯
    if(P.night){P.ctx.save();P.ctx.globalAlpha=.28;P.ell(...[...L2(L*.66,Wd*.5),ZH+6],12,12,'#f2d154');P.ctx.restore();}
  }
  if(type==='bus'){
    for(let i=0;i<5;i++){
      const a0=L*.1+i*(L*.8)/5, w0=(L*.8)/5-.14;
      const col=P.night?'#ffe3a8':'#cfe0d8';
      if(dir===0)P.fx(y+Wd+.03,x+a0,x+a0+w0,ZH*.5,13,col,'none',0);
      else P.fy(x+Wd+.03,y+a0,y+a0+w0,ZH*.5,13,col,'none',0);
    }
    if(!ruin){
      if(dir===0)P.fy(x+L+.03,y+Wd*.12,y+Wd*.34,ZH*.16,8,'#e8e2cc','none',0);
      else P.fx(y+L+.03,x+Wd*.12,x+Wd*.34,ZH*.16,8,'#e8e2cc','none',0);
    }
  }
  if(type==='truck'&&!ruin){
    bx(L*.6,-.02,zh0,L*.4,Wd+0.04,ZH*.9,'#eae6da',usShade(body,-.1),'#d8d4c8','auto',1);
  }
  if(type==='train'&&!ruin){
    const cars=6,cl=L/cars;
    for(let i=0;i<cars;i++){
      const a=i*cl;
      bx(a+.06,Wd*.06,zh0+ZH-zh0-4,cl-.12,Wd*.88,cabH,'#dfe3e0','#c9d273',usShade('#c9d273',-.08),'auto',1);
      for(let j=0;j<4;j++){
        const w0=(cl-.3)/4-.06;
        const a0=a+.22+j*(cl-.3)/4;
        if(dir===0)P.fx(y+Wd+.03,x+a0,x+a0+w0,ZH*.55,11,P.night?'#ffe3a8':'#cfe0d8','none',0);
        else P.fy(x+Wd+.03,y+a0,y+a0+w0,ZH*.55,11,P.night?'#ffe3a8':'#cfe0d8','none',0);
      }
      if(dir===0)P.fx(y+Wd+.04,x+a+cl*.5-.2,x+a+cl*.5+.2,zh0+2,ZH*.4,'#5b6a70','none',0);
      else P.fy(x+Wd+.04,y+a+cl*.5-.2,y+a+cl*.5+.2,zh0+2,ZH*.4,'#5b6a70','none',0);
    }
    // 先头车
    if(dir===0)P.fy(x+L+.02,y+.1,y+Wd-.1,zh0+2,ZH-zh0-2,'#b9c766','auto',1);
    else P.fx(y+L+.02,x+.1,x+Wd-.1,zh0+2,ZH-zh0-2,'#b9c766','auto',1);
  }
  if(ruin){scorch(P,x-.3,y-.3,L+.6,Wd+.6,seed);rubble(P,x+L*.2,y+Wd,seed+5,.5);}
}
/* 自行车 */
function drawBike(P,x,y,o){
  const dir=o.dir||0, ruin=P.ruin;
  const L=1.05, Wd=.36;
  const pt=(a,b,z)=>dir?[x+b,y+a,z||0]:[x+a,y+b,z||0];
  P.shadow(x,y,L,Wd,.14);
  for(const a of [L*.12,L*.88]){
    const c=pt(a,Wd/2,10);
    P.ctx.beginPath();P.ctx.ellipse(c[0],c[1],11*P.s,11*P.s,0,0,Math.PI*2);
    P.ctx.strokeStyle=P.tex(ruin?'#4a443c':'#33322f');P.ctx.lineWidth=Math.max(1,2*P.s);P.ctx.stroke();
  }
  const fr=[[L*.12,Wd/2,10],[L*.45,Wd/2,18],[L*.88,Wd/2,10],[L*.45,Wd/2,18],[L*.62,Wd/2,26],[L*.3,Wd/2,26]];
  P.line(pt(...fr[0]),pt(...fr[1]),ruin?'#5b5349':'#7d7a72',1.6);
  P.line(pt(...fr[2]),pt(...fr[1]),ruin?'#5b5349':'#7d7a72',1.6);
  P.line(pt(...fr[3]),pt(...fr[4]),ruin?'#5b5349':'#7d7a72',1.6);
  P.line(pt(...fr[1]),pt(...fr[5]),ruin?'#5b5349':'#7d7a72',1.6);
  if(!ruin){
    if(dir)P.box(x+Wd*.1,y+L*.28,24,Wd*.16,.3,4,'#3f4a4c','#3f4a4c','#3f4a4c','none',0);else P.box(x+L*.28,y+Wd*.1,24,.3,Wd*.16,4,'#3f4a4c','#3f4a4c','#3f4a4c','none',0);
    P.line(pt(L*.62,Wd*.1,28),pt(L*.62,Wd*.9,28),'#4a545a',1.6);
  }else{P.line(pt(L*.4,Wd*.2,6),pt(L*.5,Wd*.9,4),'#5b5349',1.4);}
}
/* ---------- 绿化 ---------- */
function drawTree(P,x,y,o,kind){
  const seed=o.seed||1, ruin=P.ruin, s=o.scale||1;
  const cx=x+.5*s, cy=y+.5*s;
  P.shadow(x,y,.9*s,.9*s,.2);
  if(kind==='shrub'){
    for(let i=0;i<4;i++)P.ell(x+.3*s+usHash(seed+i*3)*.5*s,y+.3*s+usHash(seed+i*7)*.5*s,(7+usHash(seed+i)*6)*s,.26*TW*s/2,.2*TH*s,i%2?'#6f8f61':'#7d9b6b');
    return;
  }
  if(kind==='planter'){
    P.box(x,y,0,.9*s,.7*s,11*s,'#a89a86','#8d8171','#b5a793','auto',1);
    for(let i=0;i<5;i++)P.ell(x+.16*s+usHash(seed+i*3)*.6*s,y+.12*s+usHash(seed+i*7)*.45*s,13*s,4*s,3.4*s,ruin?['#6b6156','#5f574b','#6b6156','#5f574b','#6b6156'][i%5]:['#d9534a','#f2c14e','#e0578f','#f2f0e6','#c78bb0'][i%5]);
    return;
  }
  const trunkC=ruin?'#4d453c':'#7d5c40';
  if(ruin){                                                // 枯树：断干 + 残枝
    const th=(15+usHash(seed)*9)*s, tw=.3*s;
    P.box(cx-tw/2,cy-tw/2,0,tw,tw,th,'#5c5348',trunkC,usShade(trunkC,-.12),'auto',1);
    for(let i=0;i<4;i++){
      const a=usHash(seed+i*3.7)*Math.PI*2, r=(8+usHash(seed+i)*6)*s;
      P.line([cx,cy,th*(.72+usHash(seed+i*2)*.28)],[cx+Math.cos(a)*r,cy+Math.sin(a)*r,th+(3+usHash(seed+i*4)*7)*s],'#514a41',1.6);
    }
    if(usHash(seed)>.6)P.line([cx,cy,0],[cx+.6*s,cy+.4*s,2],'#5f574b',3);
    return;
  }
  /* 冠层先算出来，再据此定树干高度 —— 保证树冠压在树干上，不悬空 */
  const B=[];
  if(kind==='sakura'){
    for(let i=0;i<5;i++){const ox=(usHash(seed+i*2.3)-.5)*.5*s, oy=(usHash(seed+i*5.1)-.5)*.5*s;
      B.push({x:cx+ox,y:cy+oy,z:(34+usHash(seed+i)*12)*s,rx:(.5+usHash(seed+i*3)*.16)*TW*s/2,ry:(.34+usHash(seed+i)*.1)*TH*s,c:'#e8a9ac'});}
  }else if(kind==='ginkgo'){
    for(let i=0;i<5;i++){const ox=(usHash(seed+i*2.3)-.5)*.5*s, oy=(usHash(seed+i*5.1)-.5)*.5*s;
      B.push({x:cx+ox,y:cy+oy,z:(33+usHash(seed+i)*14)*s,rx:(.46+usHash(seed+i*3)*.14)*TW*s/2,ry:(.32+usHash(seed+i)*.1)*TH*s,c:i%2?'#d9c463':'#c8b455'});}
  }else if(kind==='pine'){
    for(let i=0;i<3;i++)B.push({x:cx,y:cy,z:(20+i*15)*s,rx:(.62-i*.11)*TW*s/2,ry:(.3-i*.03)*TH*s,c:i%2?'#42654a':'#4c7053'});
    B.push({x:cx,y:cy,z:52*s,rx:.14*TW*s/2,ry:.1*TH*s,c:'#5c7b58'});
  }else{                                                   // zelkova 榉树
    for(let i=0;i<6;i++){const ox=(usHash(seed+i*2.3)-.5)*.55*s, oy=(usHash(seed+i*5.1)-.5)*.55*s;
      B.push({x:cx+ox,y:cy+oy,z:(30+usHash(seed+i)*18)*s,rx:(.44+usHash(seed+i*3)*.18)*TW*s/2,ry:(.3+usHash(seed+i)*.12)*TH*s,c:i%2?'#73905f':'#7f9c68'});}
    B.push({x:cx-.2*s,y:cy-.2*s,z:46*s,rx:.2*TW*s/2,ry:.14*TH*s,c:'#8fae74'});
  }
  let zBot=1e9;for(const b of B)zBot=Math.min(zBot,b.z-b.ry);
  const th=Math.max((kind==='pine'?26:20)*s, zBot+(kind==='pine'?9:6)*s);
  const tw=(kind==='pine'?.30:.34)*s;
  P.box(cx-tw/2,cy-tw/2,0,tw,tw,th,'#6b5039',trunkC,usShade(trunkC,-.1),'auto',1);
  /* 主枝：从树干顶端伸进树冠内部，冠层随后盖住枝头 */
  for(const b of B){
    const tip=b.z-b.ry*.35;
    if(tip<=th*.98)continue;                               // 冠层已在树干高度以下，无需枝
    P.line([cx,cy,th*.86],[b.x,b.y,tip],usShade(trunkC,.05),Math.max(1.6,2.2*s));
  }
  for(const b of B)P.ell(b.x,b.y,b.z,b.rx,b.ry,b.c);
  if(kind==='sakura')for(let i=0;i<7;i++)P.ell(x+usHash(seed+i*7)*s,y+usHash(seed+i*3)*s,1,3.5*s,2*s,'#f0c4c6');
}
/* ---------- 街道设施 ---------- */
function drawStreet(P,x,y,o,kind){
  const seed=o.seed||1, ruin=P.ruin, w=o.w||3, d=o.d||3;
  const ASPH='#697370', ASPH2='#757c78';
  if(kind==='road'||kind==='crosswalk'){
    P.quad(x,y,0,w,d,ruin?'#5b5a55':ASPH,null,0);
    P.quad(x,y,.6,w,d,ruin?'#5e5d57':ASPH2,null,0);
    if(kind==='crosswalk'){
      const n=Math.round(d/.85);
      for(let i=0;i<n;i++){
        const y0=y+.35+i*(d-.7)/n;
        P.quad(x+.7,y0,1,w-1.4,(d-.7)/n*.55,ruin?'#8d8779':'#efe9d8',null,0);
      }
    }else{
      for(let i=0;i<Math.round(w);i+=2)P.quad(x+.4+i,y+d*.48,1,.9,.1,ruin?'#8d8779':'#efe9d8',null,0);   // 中央虚线
      P.quad(x,y,1,w,.14,ruin?'#8d8779':'#e2ddd0',null,0);
      P.quad(x,y+d-.14,1,w,.14,ruin?'#8d8779':'#e2ddd0',null,0);
    }
    if(ruin){
      for(let i=0;i<4;i++){
        const px=x+usHash(seed+i*3)*w, py=y+usHash(seed+i*7)*d;
        P.poly([[px,py,1.2],[px+.7,py+.2,1.2],[px+.9,py+.8,1.2],[px+.2,py+.95,1.2]],'#3f3a34','none',0);
      }
      rubble(P,x+w*.3,y+d*.5,seed+2,.7);
      crack(P,'y',x,y+d,1,w,6,seed+9);
    }else{
      if(usHash(seed)>.5)P.ell(x+w*.3,y+d*.7,1.4,7,4,'#5f6867');    // 井盖
      if(usHash(seed+3)>.6)for(let i=0;i<3;i++)P.ell(x+.4+usHash(seed+i)*w*.8,y+.4+usHash(seed+i*5)*d*.8,1.2,2,1.6,'#8f948c');
    }
    return;
  }
  if(kind==='signal'){
    P.box(x+.35,y+.35,0,.3,.3,66,'#8b918e','#767c79','#9aa09c','auto',1);
    const boxTop=ruin?46:66;
    P.box(x+.22,y+.28,boxTop,.56,.2,26,'#3f4a48','#333c3a','#495452','auto',1);
    if(!ruin){
      const cols=[P.night?'#e8564a':'#8a3a34',P.night?'#f2c14e':'#8d7433',P.night?'#63c98a':'#3c6a4f'];
      for(let i=0;i<3;i++)P.ell(x+.5,y+.38,boxTop+20-i*8,3.2,3.2,cols[i]);
      if(P.night){P.ctx.save();P.ctx.globalAlpha=.22;P.ell(x+.5,y+.38,boxTop+12,14,14,'#e8564a');P.ctx.restore();}
    }else{P.line([x+.5,y+.38,boxTop],[x+.9,y+.6,boxTop-14],'#5b5349',1.6);}
    P.line([x+.42,y+.42,boxTop+24],[x+.42,y+.42,boxTop+56],'#8b918e',1.4);   // 横臂
    if(ruin)rubble(P,x+.1,y+.6,seed,.5);
    return;
  }
  if(kind==='pole'){
    P.box(x+.4,y+.4,0,.2,.2,72,'#b9b3a6','#a49e92','#c9c3b6','auto',1);
    if(!ruin){
      P.box(x+.16,y+.34,64,.68,.14,5,'#8d8779','#7a7569','#9c968a','auto',.9);
      P.box(x+.2,y+.52,50,.6,.24,14,'#9aa096','#868c84','#a9afa5','auto',.9);   // 变压器
      P.line([x+.45,y+.45,68],[x+3.2,y+.45,62],'#3f4744',1);
      P.line([x+.45,y+.45,70],[x-2.4,y+.45,64],'#3f4744',1);
    }else{P.line([x+.5,y+.5,52],[x+1.2,y+.9,8],'#6b6156',2);P.line([x+.5,y+.5,52],[x+1.5,y+.2,30],'#3f4744',1);}
    return;
  }
  if(kind==='guardrail'){
    for(let i=0;i<3;i++){
      const px=x+i*(w-.4)/2;
      P.box(px,y+.4,0,.12,.12,16,'#a9afa5','#8f958c','#b8beb4','auto',.9);
    }
    P.box(x-.1,y+.42,10,w+.2,.08,4,ruin?'#6b6258':'#d5d8d4',usShade(ruin?'#6b6258':'#d5d8d4',-.18),usShade(ruin?'#6b6258':'#d5d8d4',.06),'auto',.9);
    P.box(x-.1,y+.42,4,w+.2,.08,3,ruin?'#6b6258':'#c4c8c4',usShade(ruin?'#6b6258':'#c4c8c4',-.18),usShade(ruin?'#6b6258':'#c4c8c4',.06),'auto',.9);
    if(ruin){P.line([x+w*.3,y+.5,14],[x+w*.3,y+.9,0],'#6b6258',1.6);}
    return;
  }
  if(kind==='vending'){
    const tilt=ruin&&usHash(seed)>.5;
    P.shadow(x,y,1,1,.16);
    P.box(x+.15,y+.35,0,1.05,.72,44,'#e8e4d8','#cfcabb','#f2eee4','auto',1);
    if(!ruin){
      P.box(x+.22,y+1.05,6,.9,.06,30,'#5b6a70','#4a585e','#6d7c82','auto',.9);
      for(let r=0;r<3;r++)for(let c=0;c<3;c++)
        P.fy(x+1.2,y+.45+c*.22,y+.45+(c+.8)*.22,10+r*11,8,['#e0578f','#f2c14e','#63c98a','#4fb6e8','#d9534a','#e8e2cc','#8fb3ac','#c9a33c','#7d9b6b'][(r*3+c)%9],null,0);
      P.box(x+.22,y+1.05,37,.9,.04,4,'#f2d154','#c9a33c','#f6dd72','auto',.8);
      if(P.night){P.ctx.save();P.ctx.globalAlpha=.24;P.ell(x+.7,y+1.1,26,20,20,'#f2d154');P.ctx.restore();}
      P.box(x+.25,y+1.06,3,.8,.05,5,'#3f4744','#3f4744','#3f4744','none',0);
    }else{
      P.box(x+.22,y+1.05,6,.6,.06,26,'#4a443c',usShade('#4a443c',-.18),usShade('#4a443c',.06),'auto',.9);
      P.poly([[x+1.2,y+.45,10],[x+1.2,y+.95,10],[x+1.2,y+.9,26],[x+1.2,y+.5,24]],'#2e2a25','none',0);
      rubble(P,x+.3,y+1.1,seed,.5);
    }
    return;
  }
  if(kind==='koban'){
    const z1=38;
    P.box(x+.1,y+.1,0,w-.2,d-.2,z1,'#e2ded2','#eae6da','#d2cec2','auto',1.2);
    roofHip(P,x,y,w,d,z1,ruin?'#3e4749':'#47555a',seed);
    P.fy(x+w-.1,y+d+.02,z1*.3,d*.3,14,(P.night?'lit':'off')==='lit'?'#ffe3a8':'#8fb3ac',null,0);
    if(!ruin){
      P.box(x+w*.35,y+d+.04,0,w*.3,.08,24,'#4a545a','#3f4744','#5b666a','auto',.9);
      P.box(x-.05,y+d+.06,z1-6,w*.5,.14,10,'#3f6f66','#2f5a52','#4a7d72','auto',.9);
      P.ell(x+w*.5,y+d+.2,z1+16,4,4,'#d9534a');
      if(P.night){P.ctx.save();P.ctx.globalAlpha=.24;P.ell(x+w*.5,y+d+.2,z1+16,14,14,'#f2d154');P.ctx.restore();}
    }
    if(ruin)rubble(P,x+w*.2,y+d,seed,.7);
    return;
  }
  if(kind==='bench'){
    P.box(x+.15,y+.3,0,1.7,.5,10,'#8d6a4c','#7a5a3f','#9c7654','auto',1);
    P.box(x+.15,y+.75,10,1.7,.45,14,'#8d6a4c','#7a5a3f','#9c7654','auto',1);
    if(ruin)P.line([x+.4,y+.6,24],[x+1.4,y+.9,6],'#5b5349',1.6);
    return;
  }
  if(kind==='crane'){
    const H=o.h||150;
    P.box(x+.35,y+.35,0,.3,.3,H,'#e8c14e','#c9a33c','#e8c14e','auto',1);
    for(let i=0;i<Math.round(H/18);i++){
      const z=10+i*18;
      P.line([x+.35,y+.35,z],[x+.65,y+.65,z+18],'#c9a33c',1.2);
      P.line([x+.65,y+.35,z],[x+.35,y+.65,z+18],'#c9a33c',1.2);
      P.line([x+.35,y+.35,z+18],[x+.65,y+.35,z+18],'#d8b348',1);
    }
    P.box(x+.3,y+.3,H,3.4,.4,10,'#e8c14e','#c9a33c','#e8c14e','auto',1);
    P.box(x+.3,y+.3,H-16,.4,.4,18,'#c9a33c','#b08f33','#d8b348','auto',1);
    P.line([x+.5,y+.5,H+2],[x+2.6,y+2.6,H-24],'#c9a33c',1.4);
    P.line([x+2.2,y+2.2,H-20],[x+2.4,y+2.4,H-20-16],'#8b918e',1.2);
    if(ruin){P.line([x+.5,y+.5,H*.7],[x+1.4,y+.9,H*.5],'#6b6156',2);rubble(P,x+.6,y+.8,seed,1.2);}
    return;
  }
}
/* ---------- 地标 ---------- */
function drawLandmark(P,x,y,o,kind){
  const seed=o.seed||1, ruin=P.ruin, w=o.w, d=o.d, h=o.h;
  if(kind==='station'){                                  // 新宿站
    if(ruin){drawRuin(P,x,y,o,RUIN_SHELL.rc);return;}
    P.shadow(x,y,w,d,.2);
    const z1=h*.52;
    P.box(x,y,0,w,d,z1,'#d5cfc0','#ded8c9','#c4bdb0','auto',1.5);
    // 大屋顶
    P.quad(x-.5,y-.4,z1,w+1,d+.8,'#3f4a4c','auto',1.4);
    P.box(x-.5,y-.4,z1,w+1,d+.8,10,'#4a5558','#3a4446','#525d60','auto',1.4);
    P.quad(x-.5,y-.4,z1+10,w+1,d+.8,ruin?'#414b4d':'#5e6e72','auto',1.2);
    if(!ruin){
      P.box(x-.3,y+d+.3,z1+10,w+.6,.3,14,'#e2dbc9','#c8c1b0','#ece5d4','auto',1.2);
      // 站名与时钟
      P.box(x+w*.3,y+d+.6,z1+14,w*.4,.16,16,'#2f3a3c','#242c2e','#3a4648','auto',1);
      P.ell(x+w*.5,y+d+.72,z1+22,9,9,'#f2efe0');
      P.line([x+w*.5,y+d+.74,z1+22],[x+w*.5,y+d+.74,z1+28],'#3f4a48',1.4);
      P.line([x+w*.5,y+d+.74,z1+22],[x+w*.58,y+d+.74,z1+25],'#3f4a48',1.2);
    }
    const floors=2;
    for(let f=0;f<floors;f++){
      const zz=14+f*(z1-24)/floors, zh=(z1-24)/floors*.62;
      P.fx(y+d+.02,x+.3,x+w-.3,zz,zh,'#7fa0a4',null,0);
      if(P.night)P.fx(y+d+.05,x+.34,x+w-.34,zz+1,zh-2,WIN_LIT,null,0);
    }
    for(let i=0;i<3;i++){                                 // 拱形入口
      const cx=x+.6+i*(w-1.2)/2;
      P.poly([[cx,y+d+.02,0],[cx+.9,y+d+.02,0],[cx+.9,y+d+.02,26],[cx+.45,y+d+.02,32],[cx,y+d+.02,26]],'#3f4744','auto',1);
      if(!ruin&&P.night)P.poly([[cx+.1,y+d+.04,1],[cx+.8,y+d+.04,1],[cx+.8,y+d+.04,22],[cx+.45,y+d+.04,27],[cx+.1,y+d+.04,22]],'#ffe3a8',null,0);
    }
    if(ruin){P.poly([[x+w*.2,y+d+.02,z1*.6],[x+w*.5,y+d+.02,z1*.6],[x+w*.45,y+d+.02,10],[x+w*.25,y+d+.02,10]],'#221e1a','none',0);
      rubble(P,x+w*.2,y+d+.5,seed,2.4);smoke(P,x+w*.5,y+d*.5,z1,seed,performance.now());}
    return;
  }
  if(kind==='kabukigate'){                                // 歌舞伎町一番街拱门
    const z1=h;
    P.box(x,y,0,.55,d,z1,'#4a3f39','#3d342e','#54483f','auto',1.2);
    P.box(x+w-.55,y,0,.55,d,z1,'#4a3f39','#3d342e','#54483f','auto',1.2);
    if(!ruin){
      P.box(x,y+d*.06,z1*.72,w,.12,z1*.3,'#5b4a41','#4a3c34','#6b584c','auto',1.2);
      P.box(x+.2,y+d*.14,z1*.76,w-.4,.1,z1*.16,'#2f3a3c','#242c2e','#3a4648','auto',1);
      for(let i=0;i<5;i++){
        const col=['#e0578f','#f2c14e','#4fb6e8','#63c98a','#d9534a'][i];
        P.fx(y+d*.3,x+.4+i*(w-.8)/5,x+.4+(i+.7)*(w-.8)/5,z1*.8,z1*.12,P.night?usShade(col,.2):col,null,0);
        if(P.night){P.ctx.save();P.ctx.globalAlpha=.26;P.ell(x+.4+(i+.35)*(w-.8)/5,y+d*.32,z1*.86,16,16,col);P.ctx.restore();}
      }
      for(let i=0;i<6;i++)P.ell(x+.2+i*(w-.4)/5,y+d*.5,z1*.72,5,6,'#d9534a');
    }else{
      P.line([x,y+d*.1,z1*.8],[x+w*.6,y+d*.2,z1*.55],'#6b6156',2.4);
      P.line([x+w,y+d*.1,z1*.75],[x+w*.4,y+d*.3,z1*.5],'#6b6156',2.4);
      rubble(P,x+w*.2,y+d*.4,seed,1.2);
    }
    return;
  }
  if(kind==='torii'){                                     // 鸟居
    const z1=h;
    P.box(x+.1,y+.4,0,.34,.34,z1,'#b03a30','#8f2c24','#c04a3c','auto',1.2);
    P.box(x+w-.44,y+.4,0,.34,.34,z1,'#b03a30','#8f2c24','#c04a3c','auto',1.2);
    if(!ruin){
      P.box(x-.1,y+.28,z1*.82,w+.2,.6,7,'#c04a3c','#8f2c24','#cf5a48','auto',1.2);   // 笠木
      P.box(x+.05,y+.34,z1*.86,w-.1,.44,5,'#a3342b','#7f241e','#b03a30','auto',1.1);
      P.box(x+.16,y+.42,z1*.62,w-.32,.28,7,'#b03a30','#8f2c24','#c04a3c','auto',1);  // 贯
      P.box(x+w*.42,y+.46,z1*.68,w*.16,.14,9,'#e8dcc0','#c9bda2','#f0e4c8','auto',.9); // 额束
    }else{
      P.line([x+.2,y+.5,z1*.9],[x+w*.55,y+.6,z1*.5],'#6b6156',2.4);
      rubble(P,x+w*.3,y+.6,seed,.8);
    }
    return;
  }
  if(kind==='shrine'){                                    // 社殿
    if(ruin){drawRuin(P,x,y,o,RUIN_SHELL.wood);return;}
    const z1=h*.62;
    P.shadow(x,y,w,d,.16);
    P.box(x+.2,y+.2,0,w-.4,d-.4,z1*.7,'#8f6a4c','#9c7654','#a67d5a','auto',1.2);
    P.box(x,y,0,w,d,z1*.28,'#5c4632','#4e3b2b','#6b5240','auto',1.2);     // 基座
    roofGable(P,x-.3,y-.25,w+.6,d+.5,z1*.98,ruin?'#3c4547':'#45535a',seed);
    if(!ruin){
      P.box(x+w*.34,y+d-.1,z1*.28,w*.32,.2,24,'#4a3a31','#3b2e27','#57443a','auto',1);
      P.box(x+w*.38,y+d-.14,z1*.5,w*.24,.14,7,'#c9a33c','#a8842c','#d8b348','auto',.9);
      P.ell(x+w*.5,y+d+.3,z1*.86,5,6,'#d9534a');
      P.box(x+w*.4,y+d+.6,z1*.2,w*.2,.3,14,'#c9a33c','#a8842c','#d8b348','auto',.9);
    }else{rubble(P,x+w*.2,y+d,seed,1.4);}
    return;
  }
  if(kind==='parkgate'){                                  // 新宿御苑门
    const z1=h;
    P.box(x,y,0,.5,.5,z1,'#a89a86','#8d8171','#b5a793','auto',1.2);
    P.box(x+w-.5,y,0,.5,.5,z1,'#a89a86','#8d8171','#b5a793','auto',1.2);
    P.box(x+w*.5-.3,y+.15,0,.6,.2,z1*.6,'#8d8171','#8d8171','#8d8171','none',0);
    if(!ruin){
      for(let i=0;i<8;i++){
        const px=x+.6+i*(w-1.2)/8;
        P.line([px,y+.3,0],[px,y+.3,z1*.55],'#5b6663',1.2);
      }
      P.box(x-.1,y+.2,z1*.55,w+.2,.3,4,'#5b6663','#5b6663','#5b6663','none',0);
      P.box(x+w*.3,y+.3,z1*.62,w*.4,.16,10,'#3f6f66','#2f5a52','#4a7d72','auto',.9);
    }else{P.line([x+.3,y+.4,z1*.7],[x+w*.7,y+.6,z1*.4],'#6b6156',2);rubble(P,x+w*.4,y+.5,seed,.8);}
    return;
  }
  if(kind==='fountain'){                                  // 喷泉
    P.box(x,y,0,w,d,10,'#a89a86','#8d8171','#b5a793','auto',1.2);
    P.quad(x+.35,y+.3,11,w-.7,d-.6,ruin?'#4f5a56':'#74aaad','auto',1);
    if(!ruin){
      for(let i=0;i<5;i++)P.line([x+w*.3+i*(w*.4)/4,y+d*.5,12],[x+w*.3+i*(w*.4)/4,y+d*.5,12],'#9ccfca',1);
      P.box(x+w*.36,y+d*.3,11,w*.28,d*.4,16,'#c8c0ac','#999582','#b7ae98','auto',1);
      P.box(x+w*.42,y+d*.38,27,w*.16,d*.24,10,'#a9a18f','#817e70','#bdb29c','auto',1);
      P.line([x+w*.5,y+d*.5,37],[x+w*.5,y+d*.5,58],'#a8d5ce',2.4);
      P.line([x+w*.5,y+d*.5,40],[x+w*.38,y+d*.42,50],'#bfe4dc',1.6);
      P.line([x+w*.5,y+d*.5,40],[x+w*.62,y+d*.58,50],'#bfe4dc',1.6);
      P.ell(x+w*.5,y+d*.5,58,4,3,'#d8eee0');
      if(P.night){P.ctx.save();P.ctx.globalAlpha=.2;P.ell(x+w*.5,y+d*.5,50,26,22,'#8fd8e8');P.ctx.restore();}
    }else{
      P.quad(x+.35,y+.3,11,w-.7,d-.6,'#3f4744','auto',1);
      P.box(x+w*.36,y+d*.3,11,w*.28,d*.2,8,'#6b6258',usShade('#6b6258',-.18),usShade('#6b6258',.06),'auto',1);
      rubble(P,x+w*.3,y+d*.4,seed,1);
    }
    return;
  }
}
/* =========================================================================
   3. 模型总表（每个模型都有「完好 / 损毁」两态，由画笔 ru​in 决定）
   ========================================================================= */
const GROUPS=[
 {id:'tower',   name:'摩天楼',   icon:'▥'},
 {id:'house',   name:'住宅町屋', icon:'⌂'},
 {id:'shop',    name:'店铺商店', icon:'▣'},
 {id:'vehicle', name:'车辆',     icon:'▤'},
 {id:'green',   name:'绿化',     icon:'♧'},
 {id:'street',  name:'街道设施', icon:'▦'},
 {id:'landmark',name:'地标',     icon:'◇'}
];
const MODELS={
 /* ---- 摩天楼：西新宿超高层群 ---- */
 tocho:{g:'tower',n:'东京都厅舍',desc:'西新宿 2-8-1 · 243m',s:'SRC / 48F · 1991',en:'TOKYO METROPOLITAN GOVERNMENT',
   w:9,d:7.5,h:360,draw:(P,x,y,o)=>drawTower(P,x,y,o,'govt')},
 cocoon:{g:'tower',n:'Mode学园虫茧大厦',desc:'西新宿 1-7-3 · 204m',s:'S / 50F · 2008',en:'MODE GAKUEN COCOON TOWER',
   w:6,d:6,h:300,draw:(P,x,y,o)=>drawTower(P,x,y,o,'cocoon')},
 mitsui:{g:'tower',n:'新宿三井大厦',desc:'西新宿 2-1-1 · 225m',s:'S / 55F · 1974',en:'SHINJUKU MITSUI BUILDING',
   w:7,d:6,h:285,draw:(P,x,y,o)=>drawTower(P,x,y,o,'dark')},
 nomura:{g:'tower',n:'野村大厦',desc:'西新宿 1-26-2 · 209m',s:'S / 50F · 1978',en:'SHINJUKU NOMURA BUILDING',
   w:7,d:6,h:270,draw:(P,x,y,o)=>drawTower(P,x,y,o,'blue')},
 keio:{g:'tower',n:'京王广场酒店',desc:'西新宿 2-2-1 · 170m',s:'S / 47F · 1971',en:'KEIO PLAZA HOTEL',
   w:10,d:5,h:245,draw:(P,x,y,o)=>drawTower(P,x,y,o,'twin')},
 opera:{g:'tower',n:'东京歌剧城',desc:'西新宿 3-20-2 · 234m',s:'S / 54F · 1996',en:'TOKYO OPERA CITY',
   w:9,d:7,h:265,draw:(P,x,y,o)=>drawTower(P,x,y,o,'arch')},
 iland:{g:'tower',n:'新宿 i-Land Tower',desc:'西新宿 6-5-1 · 189m',s:'S / 44F · 1994',en:'SHINJUKU I-LAND TOWER',
   w:6,d:6,h:280,draw:(P,x,y,o)=>drawTower(P,x,y,o,'grid')},
 center:{g:'tower',n:'新宿中心大厦',desc:'西新宿 1-25-1 · 223m',s:'S / 54F · 1979',en:'SHINJUKU CENTER BUILDING',
   w:8,d:6,h:295,draw:(P,x,y,o)=>drawTower(P,x,y,o,'slab')},
 midrise:{g:'tower',n:'西新宿办公楼',desc:'西新宿 · 甲州街道沿线',s:'SRC / 12F',en:'MID-RISE OFFICE / WEST SHINJUKU',
   w:6,d:5,h:125,draw:(P,x,y,o)=>drawTower(P,x,y,o,'office')},
 /* ---- 住宅 ---- */
 machiya:{g:'house',n:'下町町屋',desc:'新宿 · 木造长屋街',s:'木造 / 2F',en:'MACHIYA TOWNHOUSE',
   w:3,d:2.6,h:52,draw:(P,x,y,o)=>drawHouse(P,x,y,o,'machiya')},
 suburban:{g:'house',n:'近郊独栋住宅',desc:'中落合 · 上落合方向',s:'木造 / 2F',en:'SUBURBAN HOUSE',
   w:3.4,d:3,h:50,draw:(P,x,y,o)=>drawHouse(P,x,y,o,'suburban')},
 nagaya:{g:'house',n:'木造长屋',desc:'新宿 · 战前型连排住宅',s:'木造 / 2F · 6 户',en:'NAGAYA ROW HOUSE',
   w:6,d:2.6,h:48,draw:(P,x,y,o)=>drawHouse(P,x,y,o,'nagaya')},
 mansion:{g:'house',n:'高层公寓塔',desc:'西新宿 · 塔式マンション',s:'RC / 28F',en:'RESIDENTIAL TOWER MANSION',
   w:3,d:2.6,h:130,draw:(P,x,y,o)=>drawHouse(P,x,y,o,'mansion')},
 danchi:{g:'house',n:'中层团地',desc:'西落合 · 都营住宅',s:'RC / 5F · 4 户/层',en:'DANCHI HOUSING BLOCK',
   w:6,d:2.6,h:110,draw:(P,x,y,o)=>drawHouse(P,x,y,o,'danchi')},
 /* ---- 店铺 ---- */
 isetan:{g:'shop',n:'伊势丹新宿本店',desc:'新宿 3-14-1 · 本馆',s:'SRC / 8F+B2 · 1933',en:'ISETAN SHINJUKU',
   w:8,d:6,h:140,draw:(P,x,y,o)=>drawShop(P,x,y,o,'dept')},
 marui:{g:'shop',n:'丸井 0101',desc:'新宿 3-30-13 · MARUI',s:'SRC / 8F',en:'MARUI 0101 SHINJUKU',
   w:5,d:4,h:105,draw:(P,x,y,o)=>drawShop(P,x,y,o,'marui')},
 lumine:{g:'shop',n:'LUMINE 新宿',desc:'新宿站南口 · ルミネ',s:'S / 9F',en:'LUMINE SHINJUKU',
   w:6,d:4,h:110,draw:(P,x,y,o)=>drawShop(P,x,y,o,'lumine')},
 yodobashi:{g:'shop',n:'友都八喜 camera',desc:'新宿西口 · ヨドバシ',s:'S / 10F',en:'YODOBASHI CAMERA',
   w:6,d:4.4,h:105,draw:(P,x,y,o)=>drawShop(P,x,y,o,'yodobashi')},
 konbini:{g:'shop',n:'便利店',desc:'街角 · 24H',s:'S / 1F',en:'CONVENIENCE STORE',
   w:3.4,d:2.6,h:42,draw:(P,x,y,o)=>drawShop(P,x,y,o,'konbini')},
 ramen:{g:'shop',n:'拉面店',desc:'西口 · 思い出横丁风',s:'木造 / 1F',en:'RAMEN SHOP',
   w:3,d:2.6,h:44,draw:(P,x,y,o)=>drawShop(P,x,y,o,'ramen')},
 izakaya:{g:'shop',n:'黄金街小酒吧',desc:'新宿黄金街 · 5 席',s:'木造 / 2F',en:'GOLDEN GAI BAR',
   w:2.4,d:2.2,h:40,draw:(P,x,y,o)=>drawShop(P,x,y,o,'izakaya')},
 theater:{g:'shop',n:'电影院',desc:'歌舞伎町 · 东宝系',s:'RC / 6F',en:'CINEMA / KABUKICHO',
   w:6,d:4,h:85,draw:(P,x,y,o)=>drawShop(P,x,y,o,'theater')},
 alta:{g:'shop',n:'ALTA 大屏',desc:'新宿站东口 · 街頭ビジョン',s:'S / 8F · LED',en:'STUDIO ALTA SCREEN',
   w:5,d:3.6,h:100,draw:(P,x,y,o)=>drawShop(P,x,y,o,'alta')},
 /* ---- 车辆 ---- */
 sedan:{g:'vehicle',n:'家用轿车',desc:'白 / 银 · 5 号车格',s:'4.7 × 1.7 × 1.5 m',en:'SEDAN',
   w:2.3,d:1.05,h:34,draw:(P,x,y,o)=>drawCar(P,x,y,Object.assign({type:'sedan'},o))},
 taxi:{g:'vehicle',n:'东京出租车',desc:'车站前 · 待客列',s:'4.8 × 1.7 × 1.5 m',en:'TOKYO TAXI',
   w:2.35,d:1.05,h:36,draw:(P,x,y,o)=>drawCar(P,x,y,Object.assign({type:'taxi'},o))},
 kei:{g:'vehicle',n:'轻型自动车',desc:'巷内 · 白 K-car',s:'3.4 × 1.5 × 1.7 m',en:'KEI CAR',
   w:1.75,d:1,h:36,draw:(P,x,y,o)=>drawCar(P,x,y,Object.assign({type:'kei'},o))},
 van:{g:'vehicle',n:'配送厢型车',desc:'商店街 · 配送中',s:'4.7 × 1.7 × 2.0 m',en:'DELIVERY VAN',
   w:2.5,d:1.15,h:40,draw:(P,x,y,o)=>drawCar(P,x,y,Object.assign({type:'van'},o))},
 truck:{g:'vehicle',n:'小型卡车',desc:'工地 · 2t 车',s:'5.4 × 1.9 × 2.6 m',en:'LIGHT TRUCK',
   w:2.9,d:1.2,h:44,draw:(P,x,y,o)=>drawCar(P,x,y,Object.assign({type:'truck'},o))},
 bus:{g:'vehicle',n:'都营巴士',desc:'新宿站西口 · 往复',s:'10.5 × 2.5 × 3.1 m',en:'TOEI BUS',
   w:4.6,d:1.3,h:52,draw:(P,x,y,o)=>drawCar(P,x,y,Object.assign({type:'bus'},o))},
 train:{g:'vehicle',n:'山手线电车',desc:'新宿站 · 山手线 E235 系',s:'11 辆编成 / 200m',en:'YAMANOTE LINE TRAIN',
   w:11,d:1.7,h:52,draw:(P,x,y,o)=>drawCar(P,x,y,Object.assign({type:'train'},o))},
 bike:{g:'vehicle',n:'自行车',desc:'车站前 · 停放列',s:'1.7 × 0.6 m',en:'BICYCLE',
   w:1.05,d:.36,h:30,draw:(P,x,y,o)=>drawBike(P,x,y,o)},
 /* ---- 绿化 ---- */
 zelkova:{g:'green',n:'行道榉树',desc:'新宿御苑 · 并木',s:'乔木 / 20m',en:'ZELKOVA',
   w:1.2,d:1.2,h:60,draw:(P,x,y,o)=>drawTree(P,x,y,o,'zelkova')},
 sakura:{g:'green',n:'樱花树',desc:'御苑 · 春期限定',s:'落叶乔木 / 8m',en:'CHERRY BLOSSOM',
   w:1.2,d:1.2,h:56,draw:(P,x,y,o)=>drawTree(P,x,y,o,'sakura')},
 ginkgo:{g:'green',n:'银杏',desc:'明治通り · 秋色',s:'落叶乔木 / 25m',en:'GINKGO',
   w:1.2,d:1.2,h:62,draw:(P,x,y,o)=>drawTree(P,x,y,o,'ginkgo')},
 pine:{g:'green',n:'黑松',desc:'和风庭园 · 仕立松',s:'常绿乔木 / 6m',en:'JAPANESE BLACK PINE',
   w:1.2,d:1.2,h:60,draw:(P,x,y,o)=>drawTree(P,x,y,o,'pine')},
 shrub:{g:'green',n:'灌木花箱',desc:'店先 · 植え込み',s:'低木 / 1m',en:'SHRUB',
   w:1,d:1,h:20,draw:(P,x,y,o)=>drawTree(P,x,y,o,'shrub')},
 planter:{g:'green',n:'花坛',desc:'站前广场 · 季节花',s:'花坛 / 0.6m',en:'FLOWER PLANTER',
   w:1,d:.8,h:16,draw:(P,x,y,o)=>drawTree(P,x,y,o,'planter')},
 /* ---- 街道设施 ---- */
 road:{g:'street',n:'车道与白线',desc:'新宿大街 · 片侧 2 车线',s:'沥青 / 16m',en:'ROADWAY',
   w:6,d:6,h:8,draw:(P,x,y,o)=>drawStreet(P,x,y,o,'road')},
 crosswalk:{g:'street',n:'路口斑马线',desc:'靖国通り · 横断歩道',s:'标示 / 6m',en:'CROSSWALK',
   w:6,d:6,h:8,draw:(P,x,y,o)=>drawStreet(P,x,y,o,'crosswalk')},
 signal:{g:'street',n:'交通信号机',desc:'交差点 · 三色灯',s:'钢柱 / 6m',en:'TRAFFIC SIGNAL',
   w:1,d:1,h:96,draw:(P,x,y,o)=>drawStreet(P,x,y,o,'signal')},
 pole:{g:'street',n:'电线杆与变压器',desc:'无电柱化区 · 残留柱',s:'混凝土 / 12m',en:'UTILITY POLE',
   w:1,d:1,h:90,draw:(P,x,y,o)=>drawStreet(P,x,y,o,'pole')},
 guardrail:{g:'street',n:'护栏',desc:'步道境界 · ガードレール',s:'钢制 / 0.7m',en:'GUARD RAIL',
   w:3,d:1,h:22,draw:(P,x,y,o)=>drawStreet(P,x,y,o,'guardrail')},
 vending:{g:'street',n:'自动贩卖机',desc:'街角 · 24H',s:'机器 / 1.8m',en:'VENDING MACHINE',
   w:1.3,d:1,h:50,draw:(P,x,y,o)=>drawStreet(P,x,y,o,'vending')},
 koban:{g:'street',n:'交番',desc:'新宿站东口 · 派出所',s:'RC / 1F',en:'POLICE BOX (KOBAN)',
   w:2.6,d:2.2,h:56,draw:(P,x,y,o)=>drawStreet(P,x,y,o,'koban')},
 bench:{g:'street',n:'长椅',desc:'公园 · 街角休憩',s:'木制 / 1.8m',en:'BENCH',
   w:2,d:1,h:26,draw:(P,x,y,o)=>drawStreet(P,x,y,o,'bench')},
 crane:{g:'street',n:'塔式起重机',desc:'再开发 · 工事中',s:'钢构 / 60m',en:'TOWER CRANE',
   w:1,d:1,h:170,draw:(P,x,y,o)=>drawStreet(P,x,y,o,'crane')},
 /* ---- 地标 ---- */
 station:{g:'landmark',n:'新宿站',desc:'JR / 小田急 / 京王 · 世界一の乗降',s:'S / 4F · 187 万人/日',en:'SHINJUKU STATION',
   w:14,d:8,h:105,draw:(P,x,y,o)=>drawLandmark(P,x,y,o,'station')},
 kabukigate:{g:'landmark',n:'歌舞伎町一番街拱门',desc:'歌舞伎町 1 丁目 · 入口',s:'霓虹拱门 / 8m',en:'KABUKICHO GATE',
   w:4,d:1.2,h:90,draw:(P,x,y,o)=>drawLandmark(P,x,y,o,'kabukigate')},
 torii:{g:'landmark',n:'花園神社鸟居',desc:'歌舞伎町 · 鎮守',s:'朱涂 / 6m',en:'HANAZONO SHRINE TORII',
   w:3.4,d:1.2,h:70,draw:(P,x,y,o)=>drawLandmark(P,x,y,o,'torii')},
 shrine:{g:'landmark',n:'花園神社社殿',desc:'歌舞伎町 · 例大祭',s:'木造 / 铜板葺',en:'HANAZONO SHRINE HALL',
   w:5,d:4,h:70,draw:(P,x,y,o)=>drawLandmark(P,x,y,o,'shrine')},
 parkgate:{g:'landmark',n:'新宿御苑正门',desc:'新宿御苑 · 有料入园',s:'石柱 + 铁栅 / 5m',en:'SHINJUKU GYOEN GATE',
   w:4,d:1,h:60,draw:(P,x,y,o)=>drawLandmark(P,x,y,o,'parkgate')},
 fountain:{g:'landmark',n:'街区公园喷泉',desc:'新宿中央公园 · 水景',s:'石砌 / 喷高 5m',en:'PARK FOUNTAIN',
   w:4,d:3.4,h:60,draw:(P,x,y,o)=>drawLandmark(P,x,y,o,'fountain')}
};
const AREAS=[
 {n:'西新宿 · 摩天楼区',x0:22,y0:38,x1:44,y1:99},
 {n:'新宿站 · 东西口',x0:48,y0:42,x1:56,y1:56},
 {n:'歌舞伎町一番街',x0:58,y0:6,x1:70,y1:30},
 {n:'新宿三丁目 · 东口',x0:58,y0:30,x1:84,y1:52},
 {n:'新宿御苑 · 苑内',x0:72,y0:58,x1:99,y1:99},
 {n:'新宿中央公园',x0:2,y0:58,x1:18,y1:82},
 {n:'户山公园',x0:2,y0:31,x1:18,y1:45},
 {n:'西落合 · 住宅街',x0:0,y0:0,x1:22,y1:33},
 {n:'中落合 · 住宅街',x0:0,y0:33,x1:22,y1:58},
 {n:'南新宿 · 住宅街',x0:0,y0:58,x1:22,y1:99},
 {n:'四谷 · 住宅街',x0:70,y0:0,x1:99,y1:58},
 {n:'新宿 · 铁道走廊',x0:43,y0:0,x1:48,y1:99}
];
function areaAt(x,y){
  for(const a of AREAS)if(x>=a.x0&&x<a.x1&&y>=a.y0&&y<a.y1)return a.n;
  return '新宿区 · 街区';
}

function jBuildWorld() {
/*
   5. 世界：100 × 100 地图生成（参考现实新宿的街区结构 · 紧凑版）
   ========================================================================= */

function roadH(cy,w){const a=Math.floor(w/2);
  setG(0,cy-a,MW-1,cy+w-a-1,G.ROAD);
  setG(0,cy-a-1,MW-1,cy-a-1,G.WALK);
  setG(0,cy+w-a,MW-1,cy+w-a,G.WALK);}
function roadV(cx,w){const a=Math.floor(w/2);
  setG(cx-a,0,cx+w-a-1,MH-1,G.ROAD);
  setG(cx-a-1,0,cx-a-1,MH-1,G.WALK);
  setG(cx+w-a,0,cx+w-a,MH-1,G.WALK);}

/* ---------- 干道网 ---------- */
const ROADS_H=[{c:12,w:3},{c:26,w:4},{c:40,w:3},{c:54,w:4},{c:68,w:3},{c:82,w:3},{c:94,w:3}];
const ROADS_V=[{c:10,w:3},{c:22,w:3},{c:34,w:4},{c:58,w:3},{c:70,w:4},{c:84,w:3},{c:94,w:3}];
ROADS_H.forEach(r=>roadH(r.c,r.w));
ROADS_V.forEach(r=>roadV(r.c,r.w));
setG(RAILX,0,RAILX+RAILW-1,MH-1,G.RAIL);
/* 道口：横向干道穿越铁路处铺成路面（含两侧人行道），护栏在此完全断开 */
const RAILCROSS=[];
for(const h of ROADS_H){
  const a=Math.floor(h.w/2), s=h.c-a-1, e=h.c+h.w-a;
  setG(RAILX,s,RAILX+RAILW-1,e,G.XWALK);
  RAILCROSS.push([s,e+1]);
}
RAILCROSS.sort((p,q)=>p[0]-q[0]);
const RAILGAP=[];
for(const r of RAILCROSS){
  const last=RAILGAP[RAILGAP.length-1];
  if(last&&r[0]<=last[1])last[1]=Math.max(last[1],r[1]);
  else RAILGAP.push([r[0],r[1]]);
}
function railCross(y0,y1){                       /* [y0,y1) 是否落在某个道口带内 */
  for(const g of RAILGAP)if(y0<g[1]&&y1>g[0])return true;
  return false;
}              /* 铁路走廊（山手线 / 中央线） */
setG(RAILX-1,0,RAILX-1,MH-1,G.WALK);setG(RAILX+RAILW,0,RAILX+RAILW,MH-1,G.WALK);
setG(74,58,99,92,G.PARK);                            /* 新宿御苑 */
setG(84,66,90,74,G.WATER);
setG(4,60,16,80,G.PARK);                             /* 新宿中央公园 */
setG(4,33,16,43,G.PARK);                             /* 户山公园 */
setG(49,51,57,54,G.PLAZA);                           /* 新宿站前广场 */
setG(60,49,66,53,G.PLAZA);                           /* 东口广场 */
for(const h of ROADS_H)for(const v of ROADS_V){       /* 路口斑马线 */
  const ha=Math.floor(h.w/2),va=Math.floor(v.w/2);
  const top=h.c-ha-1,bot=h.c+h.w-ha,left=v.c-va-1,right=v.c+v.w-va;
  setG(left-2,top,right+1,top,G.XWALK);
  setG(left-2,bot,right+1,bot,G.XWALK);
  setG(left,top,left,bot,G.XWALK);
  setG(right,top,right,bot,G.XWALK);
}

/* ---------- 街区切分 ---------- */
function buildBlocks(){
  const band=(r)=>[r.c-Math.floor(r.w/2)-1,r.c+r.w-Math.floor(r.w/2)];
  const hb=ROADS_H.map(band).sort((a,b)=>a[0]-b[0]);
  const vb=ROADS_V.map(band).sort((a,b)=>a[0]-b[0]);
  const hz=[[-6,-5]].concat(hb,[[MH+4,MH+5]]);
  const vz=[[-6,-5]].concat(vb,[[RAILX-1,RAILX+4],[MW+4,MW+5]]).sort((a,b)=>a[0]-b[0]);
  const out=[];
  for(let i=0;i<hz.length-1;i++){
    const y0=Math.max(0,hz[i][1]+1),y1=Math.min(MH-1,hz[i+1][0]-1);
    if(y1-y0<2.2)continue;
    for(let j=0;j<vz.length-1;j++){
      const x0=Math.max(0,vz[j][1]+1),x1=Math.min(MW-1,vz[j+1][0]-1);
      if(x1-x0<2.2)continue;
      out.push({x0:x0,y0:y0,x1:x1,y1:y1});
    }
  }
  return out;
}
const BLOCKS=buildBlocks();

/* ---------- 放置工具 ---------- */
let seedN=23;
function rnd(){seedN=(seedN*1103515245+12345)&0x7fffffff;return seedN/0x7fffffff;}
function pick(a){return a[Math.floor(rnd()*a.length)];}
function freeAt(x,y,w,d,pad,soft){
  pad=pad==null?.1:pad;
  for(let yy=Math.floor(y-pad);yy<Math.ceil(y+d+pad);yy++)
    for(let xx=Math.floor(x-pad);xx<Math.ceil(x+w+pad);xx++){
      const t=getG(xx,yy);
      if(t===G.ROAD||t===G.WALK||t===G.XWALK||t===G.RAIL||t===G.WATER)return false;
      if((t===G.PARK||t===G.PLAZA)&&!soft)return false;
      if(occ[yy*MW+xx])return false;
    }
  return true;
}
function place(kind,x,y,w,d,h,name,opt){
  opt=opt||{};
  if(!opt.force&&!freeAt(x,y,w,d,.1,opt.park))return null;
  for(let yy=Math.floor(y);yy<Math.ceil(y+d);yy++)
    for(let xx=Math.floor(x);xx<Math.ceil(x+w);xx++)if(xx>=0&&yy>=0&&xx<MW&&yy<MH)occ[yy*MW+xx]=1;
  const o={kind:kind,x:x,y:y,w:w,d:d,h:h,name:name,seed:Math.floor(rnd()*900)+3,cat:opt.cat||'building'};
  o.key=(x+w/2)+(y+d/2);
  objects.push(o);
  if(!opt.noCollide)addCollider(o,x,y,w,d,opt.cat||'building');
  return o;
}
/* 碰撞体 = 该模型真实绘制出的地面占位（画面有墙就有碰撞，画面空着就不挡路） */
function addCollider(o,x,y,w,d,kind){
  kind=kind||'building';
  const m=MODELS[o.kind];
  const cp=(m&&m.cpad)||[.45,.45,.45,.45];
  const bb=measureObject(o,false);
  if(!bb){colliders.push({x:x+.1,y:y+.1,w:Math.max(.2,w-.2),d:Math.max(.2,d-.2),kind:kind,name:o.name,o:o});return;}
  const l=x-cp[0],t=y-cp[1],r=x+w+cp[2],b=y+d+cp[3];
  let cx0=usClamp(bb.x0,l,r),cy0=usClamp(bb.y0,t,b),cx1=usClamp(bb.x1,l,r),cy1=usClamp(bb.y1,t,b);
  const px=.07;                                    // 留一丝余量，避免贴墙卡死
  cx0=Math.min(cx0+px,cx1);cy0=Math.min(cy0+px,cy1);
  colliders.push({x:cx0,y:cy0,w:Math.max(.22,cx1-cx0),d:Math.max(.22,cy1-cy0),kind:kind,name:o.name,o:o});
}
function tileOK(x,y,types){
  const t=getG(Math.floor(x),Math.floor(y));
  if(types.indexOf(t)<0)return false;
  return occ[Math.floor(y)*MW+Math.floor(x)]?false:true;
}
function placeProp(kind,x,y,o){
  const m=MODELS[kind];
  const opt=Object.assign({kind:kind,x:x,y:y,w:m.w,d:m.d,h:m.h,seed:Math.floor(rnd()*900)+3,name:m.n,cat:'prop'},o||{});
  opt.key=(x+opt.w/2)+(y+opt.d/2);
  objects.push(opt);
  return opt;
}

/* ---------- 手工地标（自动吸附到街区） ---------- */
function blockAt(cx,cy){
  let best=null,bd=1e9;
  for(const b of BLOCKS){
    if(cx>=b.x0&&cx<=b.x1&&cy>=b.y0&&cy<=b.y1)return b;
    const dx=Math.max(b.x0-cx,0,cx-b.x1),dy=Math.max(b.y0-cy,0,cy-b.y1);
    const d0=dx+dy;if(d0<bd){bd=d0;best=b;}
  }
  return best;
}
function placeLM(kind,cx,cy,w,d,h,name,opt){
  const cands=[[cx,cy],[cx,cy+2],[cx,cy-2],[cx+2,cy],[cx-2,cy],[cx,cy+4],[cx,cy-4],[cx+3,cy+2],[cx-3,cy+2]];
  for(const c of cands){const r=tryLM(kind,c[0],c[1],w,d,h,name,opt);if(r)return r;}
  return null;
}
function tryLM(kind,cx,cy,w,d,h,name,opt){
  const b=blockAt(cx,cy);if(!b)return null;
  return tryLM2(kind,cx,cy,w,d,h,name,opt,b);
}
function tryLM2(kind,cx,cy,w,d,h,name,opt,b){
  const BW=b.x1-b.x0+1,BD=b.y1-b.y0+1;
  const lx=b.x0+.2,hx=b.x0+BW-1.2,ly=b.y0+.2,hy=b.y0+BD-1.2;
  if(hx-lx<1.5||hy-ly<1.5)return null;
  const W2=Math.max(1.2,Math.min(w,hx-lx)),D2=Math.max(1.2,Math.min(d,hy-ly));
  if(W2<w*.72||D2<d*.72)return null;
  const x=usClamp(cx-W2/2,lx,hx-W2),y=usClamp(cy-D2/2,ly,hy-D2);
  return place(kind,x,y,W2,D2,h,name,opt);
}
const LM=[
 ['station',52,45,5,4,105,'新宿站'],
 ['tocho',27,46,4.5,4.5,300,'东京都厅舍'],
 ['cocoon',39,46,4,4,250,'Mode学园虫茧大厦'],
 ['mitsui',27,62,4.5,4.5,240,'新宿三井大厦'],
 ['nomura',39,62,4,4.5,225,'野村大厦'],
 ['keio',27,76,4.5,4.5,205,'京王广场酒店'],
 ['opera',39,76,4,4.5,220,'东京歌剧城'],
 ['iland',27,88,4.5,4,235,'新宿 i-Land Tower'],
 ['isetan',63,34,5,3.5,140,'伊势丹新宿本店'],
 ['marui',77,34,3.5,3,105,'丸井 0101'],
 ['lumine',63,46,4.5,3,110,'LUMINE 新宿'],
 ['alta',77,46,4,3,100,'ALTA 大屏'],
 ['yodobashi',52,62,4.5,3.5,105,'友都八喜'],
 ['theater',63,18,4,3,85,'歌舞伎町电影院'],
 ['torii',77,12,3,1.2,60,'花園神社鸟居',{noCollide:true}],
 ['shrine',77,18,3.5,3,70,'花園神社社殿'],
 ['parkgate',76,60,3,1.2,60,'新宿御苑正门',{park:true,noCollide:true}],
 ['fountain',10,70,3,3,60,'中央公园喷泉',{park:true}],
 ['midrise',78,64,4,3.5,110,'御苑温室',{park:true,noCollide:true}],
 ['midrise',91,86,3,3,100,'御苑休息所',{park:true,noCollide:true}]
];
for(const m of LM)placeLM(m[0],m[1],m[2],m[3],m[4],m[5],m[6],m[7]);
place('koban',51,52,2,2,56,'新宿站东口交番',{park:true});
place('kabukigate',61,11,3,1,80,'歌舞伎町一番街拱门',{force:true,noCollide:true});

/* ---------- 街区填充 ---------- */
const DISTRICTS=[
 {x0:22,y0:38,x1:44,y1:58,k:'sky'},
 {x0:22,y0:58,x1:44,y1:99,k:'sky2'},
 {x0:56,y0:6,x1:70,y1:30,k:'kabuki'},
 {x0:56,y0:30,x1:84,y1:52,k:'com'},
 {x0:0,y0:0,x1:22,y1:33,k:'res'},
 {x0:0,y0:33,x1:22,y1:58,k:'res'},
 {x0:0,y0:58,x1:22,y1:99,k:'res'},
 {x0:70,y0:0,x1:99,y1:58,k:'res'},
 {x0:49,y0:0,x1:58,y1:42,k:'mix'},
 {x0:49,y0:58,x1:58,y1:99,k:'mix'},
 {x0:58,y0:52,x1:70,y1:99,k:'res'},
 {x0:22,y0:0,x1:44,y1:38,k:'res'}
];
const POOL={
 sky:  ['midrise','iland','center','mansion','midrise','mansion'],
 sky2: ['midrise','mansion','danchi','machiya','suburban'],
 kabuki:['izakaya','ramen','konbini','theater','machiya','izakaya','ramen','izakaya'],
 com:  ['marui','lumine','alta','theater','konbini','ramen','midrise','mansion','isetan','yodobashi'],
 res:  ['machiya','suburban','nagaya','danchi','mansion','machiya','suburban','machiya'],
 mix:  ['machiya','suburban','konbini','ramen','midrise','mansion','marui','danchi']
};
const HSIZE={sky:{w:[3.6,5],d:4.4,h:[130,250]},sky2:{w:[3.6,4.6],d:3.8,h:[95,170]},
  kabuki:{w:[2.1,2.6],d:2.3,h:[32,58]},com:{w:[2.9,3.9],d:3.1,h:[50,110]},
  res:{w:[2.3,2.9],d:2.6,h:[40,110]},mix:{w:[2.6,3.4],d:2.8,h:[44,110]}};
for(const b of BLOCKS){
  const cx=(b.x0+b.x1)/2,cy=(b.y0+b.y1)/2;
  const D=DISTRICTS.find(d=>cx>=d.x0&&cx<d.x1&&cy>=d.y0&&cy<d.y1);
  if(!D)continue;
  const sz=HSIZE[D.k],p=POOL[D.k];
  const BW=b.x1-b.x0+1,BD=b.y1-b.y0+1;
  const lx=b.x0+.2,hx=b.x0+BW-1.15,ly=b.y0+.2,hy=b.y0+BD-1.15;
  let y=ly;
  while(y<hy-1.3){
    const rowD=Math.min(sz.d*(.9+rnd()*.25),hy-y);
    if(rowD<1.3)break;
    let x=lx;
    while(x<hx-1.4){
      const kind=pick(p);
      let w=Math.min(sz.w[0]+rnd()*(sz.w[1]-sz.w[0]),hx-x);
      let dd=Math.min(rowD*(.82+rnd()*.3),hy-y);
      let h=sz.h[0]+rnd()*(sz.h[1]-sz.h[0]);
      if(kind==='mansion')h=95+rnd()*70;
      if(kind==='danchi'){w=Math.min(w+1.6,hx-x);dd=Math.min(3,hy-y);}
      if(kind==='nagaya'){w=Math.min(w+1.8,hx-x);dd=2.8;}
      if(w<1.5||dd<1.25)break;
      place(kind,x,y,w,dd,h,'街区建筑');
      x+=w+.36+rnd()*.28;
    }
    y+=rowD*1.13+.38+rnd()*.24;
  }
}

/* ---------- 街道道具 ---------- */
for(let y=1;y<MH-1;y++)for(let x=1;x<MW-1;x++){
  if(getG(x,y)!==G.WALK)continue;
  const h1=usHash(x*.73+y*1.31),cx=x+.05,cy=y+.05;
  if(h1>.918){
    if(!tileOK(x,y,[G.WALK]))continue;
    placeProp(usHash(x*3.1+y)>0.72?'sakura':(usHash(x*5.3+y*7)>0.55?'ginkgo':'zelkova'),cx,cy,{w:.9,d:.9,h:60,scale:1.05});
  }else if(h1>.902){
    if(!tileOK(x,y,[G.WALK]))continue;
    placeProp('pole',cx,cy,{w:.6,d:.6,h:90});
  }else if(h1>.890){
    if(!tileOK(x,y,[G.WALK,G.EMPTY]))continue;
    placeProp('vending',cx,cy,{w:1.1,d:1,h:50});
  }
}
for(const h of ROADS_H)for(const v of ROADS_V){
  const ha=Math.floor(h.w/2),va=Math.floor(v.w/2);
  const cands=[[v.c-va-1,h.c-ha-1],[v.c+v.w-va,h.c+h.w-ha],[v.c-va-1,h.c+h.w-ha],[v.c+v.w-va,h.c-ha-1]];
  for(const c of cands)if(usHash(c[0]*2.3+c[1])>.45&&tileOK(c[0],c[1],[G.WALK]))
    placeProp('signal',c[0],c[1],{w:.8,d:.8,h:96});
}
function benches(x0,y0,x1,y1,n){
  for(let i=0;i<n;i++){
    const x=x0+rnd()*(x1-x0),y=y0+rnd()*(y1-y0);
    if(getG(Math.floor(x),Math.floor(y))===G.PARK&&tileOK(x,y,[G.PARK]))
      placeProp('bench',x,y,{w:1.6,d:.8,h:26});
  }
}
benches(4,60,16,80,18);
benches(74,58,99,92,30);
benches(4,33,16,43,10);
placeProp('crane',30,66,{w:1,d:1,h:170});
placeProp('crane',64,44,{w:1,d:1,h:150});
placeProp('crane',80,70,{w:1,d:1,h:190});
function grove(x0,y0,x1,y1,n,scale){
  for(let i=0;i<n;i++){
    const x=x0+rnd()*(x1-x0),y=y0+rnd()*(y1-y0);
    if(getG(Math.floor(x),Math.floor(y))!==G.PARK)continue;
    if(!tileOK(x,y,[G.PARK]))continue;
    const r0=rnd();
    placeProp(r0>.72?'sakura':(r0>.45?'pine':'zelkova'),x,y,{w:.9,d:.9,h:60,scale:scale});
  }
}
grove(74,58,99,92,150,1.15);
grove(4,60,16,80,45,1.05);
grove(4,33,16,43,25,1.05);
grove(60,49,66,53,8,.9);

/* ---------- 静态车辆 ---------- */
function carBlocked(x,y,w,d){
  for(const c of colliders){
    if(c.kind!=='building'&&c.kind!=='car')continue;
    if(x<c.x+c.w&&x+w>c.x&&y<c.y+c.d&&y+d>c.y)return true;
  }
  return false;
}
function placeCar(kind,x,y,dir,types){
  if(!isFinite(x)||!isFinite(y))return null;
  if(!tileOK(x,y,types||[G.ROAD,G.XWALK,G.PLAZA]))return null;
  const cw=dir?MODELS[kind].d:MODELS[kind].w,cd=dir?MODELS[kind].w:MODELS[kind].d;
  if(carBlocked(x,y,cw,cd))return null;
  const o=placeProp(kind,x,y,{w:cw,d:cd,h:MODELS[kind].h,dir:dir,type:kind});
  o.cat='car';
  addCollider(o,x,y,cw,cd,'car');
  return o;
}
for(const h of ROADS_H){
  const a=Math.floor(h.w/2);
  for(let x=3;x<MW-6;x+=7+rnd()*8){
    const t0=getG(x+1,h.c);
    if(t0!==G.ROAD&&t0!==G.XWALK)continue;
    const lane=rnd()>.5?h.c-a+(h.w>3?1:0):h.c+h.w-a-(h.w>3?2:1);
    placeCar(pick(['sedan','taxi','kei','van']),x+1,lane,0);
  }
}
for(const v of ROADS_V){
  const a=Math.floor(v.w/2);
  for(let y=5;y<MH-8;y+=8+rnd()*10){
    const t0=getG(v.c,y+1);
    if(t0!==G.ROAD&&t0!==G.XWALK)continue;
    const lane=rnd()>.5?v.c-a+(v.w>3?1:0):v.c+v.w-a-(v.w>3?2:1);
    placeCar(pick(['sedan','taxi','van','truck']),lane,y+1,1);
  }
}
for(let i=0;i<6;i++)placeCar('taxi',50+i*1.5,52.6,0,[G.PLAZA,G.ROAD]);
for(let i=0;i<12;i++)placeProp('bike',50.2+i*.44,54.6,{w:1.05,d:.36,h:30,dir:0});
for(let i=0;i<4;i++)placeCar('bus',61+i*.5,50+i*1.2,1,[G.PLAZA,G.ROAD]);
for(let i=0;i<8;i++)placeCar(pick(['kei','sedan']),74+rnd()*8,74+rnd()*15,0,[G.EMPTY,G.PLAZA]);

/* ---------- 停放中的车辆 ---------- */
const HSEL=ROADS_H.filter((r,i)=>i%2===0).slice(0,4);
const VSEL=ROADS_V.filter((r,i)=>i%2===0).slice(0,4);
const TL=[];
for(const h of HSEL)for(const s of [0,1])for(let k=0;k<2;k++)
  TL.push({kind:pick(['sedan','taxi','van','kei']),axis:'x',c:h.c+(s?1.6:-1.6),p:rnd()*MW,sp:(s?-1:1)*(5.5+rnd()*3)});
for(const v of VSEL)for(const s of [0,1])for(let k=0;k<2;k++)
  TL.push({kind:pick(['sedan','taxi','van','truck']),axis:'y',c:v.c+(s?1.6:-1.6),p:rnd()*MH,sp:(s?-1:1)*(5.5+rnd()*3)});
for(const s of [0,1])for(let k=0;k<2;k++)
  TL.push({kind:'train',axis:'y',c:s?46.2:44.6,p:rnd()*MH,sp:(s?-1:1)*13});
/* 车流静置：把原本行驶中的车辆固化为停放中的静态车辆 */
function laneCenter(t,thick){
  const list=t.axis==='x'?ROADS_H:ROADS_V;
  let best=null,bd=1e9;
  for(const r of list){const d0=Math.abs(r.c-t.c);if(d0<bd){bd=d0;best=r;}}
  if(!best)return t.c;
  const s=t.c>=best.c?1:-1;
  return best.c+s*Math.max(0,best.w/2-thick/2-.15);
}
function park(t,forceLen){
  const m=MODELS[t.kind],horiz=t.axis==='x';
  const L=(forceLen&&t.kind==='train')?forceLen:m.w;
  const w=horiz?L:m.d,d=horiz?m.d:L;
  const cross=t.kind==='train'?(RAILX+RAILW/2-w/2):laneCenter(t,horiz?d:w);
  const lim=horiz?MW:MH,len=horiz?w:d;
  for(let k=0;k<30;k++){
    const p0=t.p+(k?(k%2?1:-1)*Math.ceil(k/2)*2.6:0);
    if(p0<1.2||p0>lim-len-1.2)continue;
    const x=horiz?p0:cross,y=horiz?cross:p0;
    let bad=false;
    for(let yy=Math.floor(y);yy<Math.ceil(y+d)&&!bad;yy++)
      for(let xx=Math.floor(x);xx<Math.ceil(x+w);xx++)
        if(getG(xx,yy)===G.XWALK){bad=true;break;}
    if(bad)continue;
    if(carBlocked(x,y,w,d))continue;
    if(bad)continue;
    if(!isFinite(x)||!isFinite(y))continue;
    if(t.kind==='train'&&railCross(p0,p0+len))continue;      /* 列车不得停在道口上 */
    const o={kind:t.kind,type:t.kind,dir:horiz?0:1,x:x,y:y,w:w,d:d,h:m.h,len:L,
      seed:Math.floor(usHash(x*1.7+y*3.1)*900)+3};
    o.key=(x+w/2)+(y+d/2);
    objects.push(o);
    if(t.kind!=='train')addCollider(o,x,y,w,d,'car');        /* 列车不挡路 */
    return o;
  }
  return null;
}
let parked=0;
for(const t of TL){ if(park(t))parked++;
  else if(t.kind==='train'&&park(t,7))parked++;      /* 线路段太短时改用短编成 */ }
/* 铁路不设护栏：线路开放，可任意横穿（列车同样不挡路） */

/* ---------- 区域名 ---------- */
objects.sort((a,b)=>a.key-b.key);
}
function jGenerateMap() {
  grid.fill(0); occ.fill(0); objects.length = 0; colliders.length = 0; traffic.length = 0;
  jBuildWorld();
}
/* ---------- 派生接口（主游戏兼容：buildings/props/parks） ---------- */
const buildings = [];
const props = [];
const parks = [];
function jDeriveGameArrays() {
  buildings.length = 0; props.length = 0; parks.length = 0;
  for (let i = 0; i < objects.length; i++) {
    const o = objects[i];
    o.id = i;
    if (o.cat === 'building') buildings.push(o);
    else props.push(o);
  }
  parks.push({ x: 74, y: 58, w: 25, d: 34, name: '新宿御苑' });
  parks.push({ x: 4, y: 60, w: 12, d: 20, name: '新宿中央公园' });
  parks.push({ x: 4, y: 33, w: 12, d: 10, name: '户山公园' });
}
/* ---------- 破坏建筑（照搬参考损毁建模：destroyed 对象用 ruin 画笔重画成废墟） ---------- */
/* 新穿越重置地图建筑损坏：清 destroyed 标记 + 恢复被破坏建筑保存的碰撞体（照搬参考：每次穿越地图恢复完整） */
function rinneResetMapDamage() {
  for (let i = 0; i < objects.length; i++) {
    const o = objects[i];
    if (!o || o.cat !== 'building') continue;
    if (o.destroyed) o.destroyed = false;
    if (o._destroyedCol) {
      colliders.push(o._destroyedCol);
      delete o._destroyedCol;
    }
  }
}
function destroyBuildingAt(x, z) {
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.kind !== 'building') continue;
    if (x >= c.x && x <= c.x + c.w && z >= c.y && z <= c.y + c.d) {
      if (c.o) { c.o.destroyed = true; c.o._destroyedCol = c; }   // 保存碰撞体：新穿越重置时恢复建筑
      colliders.splice(i, 1);
      return true;
    }
  }
  return false;
}
function tileFill(x,y){
  const t=grid[y*MW+x],h=usHash(x*.37+y*1.73),R=WORLD.ruin;
  if(t===G.ROAD||t===G.XWALK)return R?(h>.6?'#5f5c53':'#59564f'):(h>.6?'#6d7673':'#68716f');
  if(t===G.WALK)return R?(h>.5?'#9a9388':'#938c81'):(h>.5?'#dad5c8':'#d2cdc0');
  if(t===G.PARK)return R?['#8b8367','#847c61','#918970'][Math.floor(h*3)%3]:['#a5bb93','#9bb18b','#adc09a'][Math.floor(h*3)%3];
  if(t===G.PLAZA)return R?(h>.5?'#9d968a':'#968f83'):(h>.5?'#dcd8ca':'#d4d0c2');
  if(t===G.RAIL)return R?'#58534d':'#616a66';
  if(t===G.WATER)return R?'#5a6966':'#74aaad';
  return R?['#948b76','#8c836e','#9b927c'][Math.floor(h*3)%3]:['#dce4d7','#d5dfd1','#e1e7da'][Math.floor(h*3)%3];
}
function drawRun(P,x0,x1,v){
  P.poly([[x0,v-x0,0],[x1+1,v-x1-1,0],[x1+1,v-x1,0],[x0,v-x0+1,0]],tileFill(x0,v-x0),null,0);
}
function jDrawGround(_unused){
  /* 全图烘焙版（主游戏离屏图集用）：遍历全部 100×100 格，逐行合并同色块绘制 */
  const P = makePen(_ctx, 1, 0, 0, { ruin: false, night: false });
  for(let v=0;v<=MW+MH-2;v++){
    const xs=Math.max(0,v-(MH-1)),xe=Math.min(MW-1,v);
    if(xe<xs)continue;
    let run=xs,runC=tileFill(xs,v-xs);
    for(let x=xs+1;x<=xe+1;x++){
      const c=(x<=xe)?tileFill(x,v-x):null;
      if(c!==runC){drawRun(P,run,x-1,v);run=x;runC=c;}
      if(x>xe)break;
    }
  }
}
function jDrawGroundDetail(_unused){
  const P = makePen(_ctx, 1, 0, 0, { ruin: false, night: false });
  for(let v=0;v<=MW+MH-2;v++){
    const xs=Math.max(0,v-(MH-1)),xe=Math.min(MW-1,v);
    for(let x=xs;x<=xe;x++){
      const y=v-x,t=grid[y*MW+x];
      if(t===G.XWALK){
        const hz=getG(x-1,y)===G.ROAD||getG(x+1,y)===G.ROAD;
        for(let i=0;i<3;i++){
          if(hz)P.quad(x+.08,y+.1+i*.3,1,.84,.2,WORLD.ruin?'#8f887a':'#efe9d8',null,0);
          else P.quad(x+.1+i*.3,y+.08,1,.2,.84,WORLD.ruin?'#8f887a':'#efe9d8',null,0);
        }
      }else if(t===G.ROAD&&((x+y)%2===0)){
        const hz=getG(x-1,y)===G.ROAD||getG(x+1,y)===G.ROAD;
        if((x+y)%6<2){
          if(hz)P.quad(x+.15,y+.44,1,.7,.1,WORLD.ruin?'#8a8375':'#efe9d8',null,0);
          else P.quad(x+.44,y+.15,1,.1,.7,WORLD.ruin?'#8a8375':'#efe9d8',null,0);
        }
        if(getG(x,y+1)===G.WALK)P.quad(x,y+.86,1,1,.12,'#e8e3d6',null,0);
        if(getG(x+1,y)===G.WALK)P.quad(x+.86,y,1,.12,1,'#e8e3d6',null,0);
      }else if(t===G.RAIL){
        const rx=x-RAILX;
        const t1=Math.max(1,Math.round(RAILW*.2)), t2=Math.max(t1+2,Math.round(RAILW*.65));
        if((rx===t1||rx===t2)&&WORLD.quality>0)P.line([x+.5,y,2],[x+.5,y+1,2],WORLD.ruin?'#6b6459':'#a3aba4',1.6);
        else if((y%2===0)&&rx>=t1-1&&rx<=t2+1)P.quad(x+.05,y+.15,1,.9,.2,WORLD.ruin?'#4f4a43':'#57534c',null,0);
      }else if(t===G.EMPTY&&usHash(x*1.9+y*3.3)>.955){
        P.ell(x+.5,y+.5,1,2.6,1.8,WORLD.ruin?'#7d7462':'#c3cdbd');
      }else if(t===G.PARK&&WORLD.ruin&&usHash(x*.9+y*2.1)>.93){
        P.ell(x+.5,y+.5,1,.5*TW/2,.34*TH/2,'#5f5849');
      }else if(t===G.EMPTY&&WORLD.ruin&&usHash(x*2.7+y*.6)>.965){
        P.poly([[x+.15,y+.2,1],[x+.7,y+.1,1],[x+.85,y+.6,1],[x+.3,y+.85,1],[x+.05,y+.5,1]],'#544d43',null,0);
      }
    }
  }
}
/* ---------- 对象 ---------- */
function visOf(o,P){
  const z=P.s,pad=1.2;
  const sx0=P.ox+(o.x-o.y-o.d)*TW/2*z-TW*z*pad, sx1=P.ox+(o.x+o.w-o.y)*TW/2*z+TW*z*pad;
  const sy0=P.oy+(o.x+o.y)*TH/2*z-(o.h||0)*z-TH*z*pad, sy1=P.oy+(o.x+o.w+o.y+o.d)*TH/2*z+TH*z*pad*1.5;
  return !(sx1<0||sx0>W||sy1<0||sy0>H);
}
function drawObj(o,P){
  const m=MODELS[o.kind];if(!m)return;
  let lod=2;
  if(WORLD.quality===0)lod=0;
  else if(WORLD.quality===1||(o.h||40)*P.s<130)lod=1;
  m.draw(P,o.x,o.y,{w:o.w,d:o.d,h:o.h,seed:o.seed,lod:lod,dir:o.dir||0,type:o.type,scale:o.scale||1});
}

/* ---------- 照搬参考：对象烘焙绘制（替代主游戏旧建筑/道具绘制器） ---------- */
function objExtent(o) {
  const HX2 = TILE * 0.5, HY2 = TILE * 0.25;
  const pad = 0.9 * TILE;
  const top = (o.h || 40) + 90;
  return {
    minX: (o.x - (o.y + o.d)) * HX2 - pad,
    maxX: ((o.x + o.w) - o.y) * HX2 + pad,
    minY: (o.x + o.y) * HY2 - top * S,
    maxY: ((o.x + o.w) + (o.y + o.d)) * HY2 + 14
  };
}
function drawObjCached(o, now) {
  const e = objExtent(o);
  const ruin = !!o.destroyed;
  const sp = makeSprite('o' + o.id + (ruin ? '.r' : ''), e.minX, e.maxX, e.minY, e.maxY, function () {
    const P = makePen(_ctx, 1, 0, 0, { ruin: ruin, night: false });
    drawObj(o, P);
  });
  if (!sp) { const P = makePen(_ctx, 1, 0, 0, { ruin: ruin, night: false }); drawObj(o, P); return; }
  _ctx.drawImage(sp.canvas, _P.ox + sp.dx, _P.oy + sp.dy);
}
function drawBuildingCached(b) { drawObjCached(b, 0); }
function drawPropCached(o, now) { drawObjCached(o, now); }


let _ctx = null;
let _P = null;
const SRC_TILE = 48;
const S = TILE / SRC_TILE;
function beginFrame(ctx, P) { _ctx = ctx; _P = P; }

// ---------------- 时段着色 ----------------
const TINTS = {
  day:   { mul: 1.00, mix: [255, 255, 255], amt: 0.00, sky0: '#cfe0d8', sky1: '#e8efe2', fog: 'rgba(216,228,214,0)' },
  dusk:  { mul: 0.70, mix: [140, 96, 138],  amt: 0.20, sky0: '#1c1a30', sky1: '#453a58', fog: 'rgba(24,20,44,0.10)' },
  night: { mul: 0.40, mix: [40, 52, 128],   amt: 0.36, sky0: '#080a17', sky1: '#161a35', fog: 'rgba(6,8,22,0.22)' }
};
let tintKey = 'dusk';
let tint = TINTS.dusk;
const shadeCache = new Map();

function setTimeOfDay(name) {
  tint = TINTS[name] || TINTS.dusk;
  tintKey = TINTS[name] ? name : 'dusk';
  shadeCache.clear();   groundAtlas = null;     // 地面图集需要按新色调重建
  mapSpriteCache.clear();
}
function getTimeOfDay() { return tintKey; }
function skyColors() { return tint; }

function hexToRgb(hex) {
  let h = hex.slice(1);
  let a = 1;
  if (h.length === 8) { a = parseInt(h.slice(6, 8), 16) / 255; h = h.slice(0, 6); }
  else if (h.length === 4) { a = parseInt(h.slice(3, 4) + h.slice(3, 4), 16) / 255; h = h.slice(0, 3); }
  if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
  const n = parseInt(h, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: a };
}

/** 把所有地图颜色统一过一遍时段色调 */
function shade(hex) {
  if (!hex || hex.charAt(0) !== '#') return hex;
  if (tint.mul === 1 && tint.amt === 0) return hex;
  const hit = shadeCache.get(hex);
  if (hit) return hit;
  const c = hexToRgb(hex);
  const k = tint.mul;
  const amt = tint.amt;
  const r = Math.round(Math.min(255, c.r * k * (1 - amt) + tint.mix[0] * amt));
  const g = Math.round(Math.min(255, c.g * k * (1 - amt) + tint.mix[1] * amt));
  const b = Math.round(Math.min(255, c.b * k * (1 - amt) + tint.mix[2] * amt));
  const out = c.a < 1
    ? 'rgba(' + r + ',' + g + ',' + b + ',' + Math.round(c.a * 1000) / 1000 + ')'
    : 'rgb(' + r + ',' + g + ',' + b + ')';
  shadeCache.set(hex, out);
  return out;
}

function ink() { return shade(INK); }

// ---------------- 数据 ----------------
const INK = '#29332f';
const palette = {
  grass: ['#dce4d7', '#d5dfd1', '#e1e7da'], road: '#697370', sidewalk: '#d5d0c3',
  line: '#efe9d8', wall: '#e4dccb', wood: '#8b6145', roof: '#46575b',
  roofLight: '#596b6f', red: '#d85b49', green: '#67845e', leaf: '#809668',
  leaf2: '#a1b385', pink: '#df9c9e', glass: '#91b3ad', shadow: '#28362c35',
  park: ['#9bb18b', '#91aa82', '#a4b88f'], path: '#cec9b8', water: '#74aaad',
  rail: '#4d5452', railLine: '#c9cfcc', plaza: '#c4beb0', plazaLine: '#8d8879'
};

// ---------------- 碰撞网格// ---------------- 碰撞网格 ----------------
const CELL = 4;
let gridW = 0, gridH = 0, buckets = null;

function buildGrid(sizeW, sizeH) {
  gridW = Math.ceil((sizeW || MAP_W) / CELL);
  gridH = Math.ceil((sizeH || MAP_H) / CELL);
  buckets = new Array(gridW * gridH);
  for (let i = 0; i < buckets.length; i++) buckets[i] = [];
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    const x0 = Math.max(0, Math.floor(c.x / CELL));
    const x1 = Math.min(gridW - 1, Math.floor((c.x + c.w) / CELL));
    const y0 = Math.max(0, Math.floor(c.y / CELL));
    const y1 = Math.min(gridH - 1, Math.floor((c.y + c.d) / CELL));
    for (let gy = y0; gy <= y1; gy++) {
      for (let gx = x0; gx <= x1; gx++) buckets[gy * gridW + gx].push(i);
    }
  }
}

function circleHitsColliders(x, z, r) {
  if (!buckets) return false;
  const x0 = Math.max(0, Math.floor((x - r) / CELL));
  const x1 = Math.min(gridW - 1, Math.floor((x + r) / CELL));
  const z0 = Math.max(0, Math.floor((z - r) / CELL));
  const z1 = Math.min(gridH - 1, Math.floor((z + r) / CELL));
  for (let gz = z0; gz <= z1; gz++) {
    for (let gx = x0; gx <= x1; gx++) {
      const list = buckets[gz * gridW + gx];
      for (let i = 0; i < list.length; i++) {
        const c = colliders[list[i]];
        const px = Math.max(c.x, Math.min(x, c.x + c.w));
        const pz = Math.max(c.y, Math.min(z, c.y + c.d));
        const dx = x - px, dz = z - pz;
        if (dx * dx + dz * dz < r * r) return true;
      }
    }
  }
  return false;
}

/** 圆形是否撞到建筑/道具或越界（竞技场激活时按竞技场尺寸判定边界） */
function blocked(x, z, r) {
  const rad = r === undefined ? 0.22 : r;
  const bw = ARENA._saved ? ARENA.size : MAP_W;
  const bh = ARENA._saved ? ARENA.size : MAP_H;
  if (x < 0.3 || z < 0.3 || x > bw - 0.3 || z > bh - 0.3) return true;
  return circleHitsColliders(x, z, rad);
}

/** 子弹用：只测建筑/道具实体，不管地图边界（越界由弹幕系统回收） */
function hitsWall(x, z, r) {
  return circleHitsColliders(x, z, r === undefined ? 0.05 : r);
}

/** 两点之间是否被建筑/道具挡住 */
function hasLineOfSight(x0, z0, x1, z1) {
  const dx = x1 - x0, dz = z1 - z0;
  const d = Math.hypot(dx, dz);
  const steps = Math.max(2, Math.ceil(d / 0.6));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (circleHitsColliders(x0 + dx * t, z0 + dz * t, 0.05)) return false;
  }
  return true;
}

/**
 * 在 (cx,cz) 周围环形范围找一个不撞墙的落点
 * needLos 为 true 时优先选择与 (cx,cz) 通视的落点（避免刷在房子背后打不到）
 */
function findOpenSpot(cx, cz, minR, maxR, r, needLos) {
  const rad = r === undefined ? 0.9 : r;
  let fallback = null;
  for (let i = 0; i < 60; i++) {
    const a = Math.random() * TAU;
    const d = minR + Math.random() * (maxR - minR);
    const x = cx + Math.cos(a) * d;
    const z = cz + Math.sin(a) * d;
    if (x < 1.2 || z < 1.2 || x > MAP_W - 1.2 || z > MAP_H - 1.2) continue;
    if (blocked(x, z, rad)) continue;
    if (!needLos) return { x: x, z: z };
    if (!fallback) fallback = { x: x, z: z };
    if (hasLineOfSight(cx, cz, x, z)) return { x: x, z: z };
  }
  return fallback;
}

// ---------------- 绘制基元 ----------------
function p(x, y, z) {
  const s = _P.projectPx(x, (z || 0) * S, y);
  return [s.x, s.y];
}

function path(points, fill, stroke, lw) {
  const ctx = _ctx;
  ctx.beginPath();
  for (let i = 0; i < points.length; i++) {
    const v = p(points[i][0], points[i][1], points[i][2] || 0);
    if (i) ctx.lineTo(v[0], v[1]); else ctx.moveTo(v[0], v[1]);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw === undefined ? 1 : lw;
    ctx.lineJoin = 'miter';
    ctx.stroke();
  }
}

function line3(a, b, color, width) {
  const ctx = _ctx;
  const A = p(a[0], a[1], a[2] || 0);
  const B = p(b[0], b[1], b[2] || 0);
  ctx.beginPath();
  ctx.moveTo(A[0], A[1]);
  ctx.lineTo(B[0], B[1]);
  ctx.strokeStyle = color;
  ctx.lineWidth = width === undefined ? 1 : width;
  ctx.stroke();
}

function diamond(x, y, color) {
  path([[x, y, 0], [x + 1, y, 0], [x + 1, y + 1, 0], [x, y + 1, 0]], color, null);
}

// ---------------- 地面 ----------------
// ---------------- 建筑构件 ----------------
// ---------------- 离屏缓存 ----------------
// 地面：整张地图烘焙成一张等距图集，每帧只做一次 drawImage
let groundAtlas = null;
let atlasOX = 0;
let atlasOY = 0;

function buildGroundAtlas() {
  const pad = 48;
  const minX = (0 - MAP_H) * TILE * 0.5;
  const maxX = (MAP_W - 0) * TILE * 0.5;
  const minY = 0;
  const maxY = (MAP_W + MAP_H) * (TILE * 0.25);
  const w = Math.ceil(maxX - minX) + pad * 2;
  const h = Math.ceil(maxY - minY) + pad * 2;
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d');
  const ox = -minX + pad;
  const oy = -minY + pad;
  const proxy = {
    ox: ox,
    oy: oy,
    tile: TILE,
    tileH: TILE * 0.5,
    projectPx(x, hpx, z) {
      return {
        x: (x - z) * TILE * 0.5 + this.ox,
        y: (x + z) * (TILE * 0.5) * 0.5 - (hpx || 0) + this.oy,
        scale: 1
      };
    }
  };
  const pc = _ctx, pp = _P;
  _ctx = g;
  _P = proxy;
  jDrawGround(proxy);
  jDrawGroundDetail(proxy);
  _ctx = pc;
  _P = pp;
  groundAtlas = cv;
  atlasOX = ox;
  atlasOY = oy;
}

/** 地面图集在屏幕上的位置与尺寸（用于判断能否跳过天空填充） */
function atlasRect(P) {
  if (!groundAtlas) buildGroundAtlas();
  return { x: P.ox - atlasOX, y: P.oy - atlasOY, w: groundAtlas.width, h: groundAtlas.height };
}

/** 每帧一次 drawImage 铺满地面 */
function drawGroundLayer(ctx, P) {
  if (!groundAtlas) buildGroundAtlas();
  ctx.drawImage(groundAtlas, P.ox - atlasOX, P.oy - atlasOY);
}

// 建筑/道具：烘焙成小图，每帧只做 drawImage，避免每帧重画上千条路径
const mapSpriteCache = new Map();

function makeSprite(key, minX, maxX, minY, maxY, drawFn) {
  const hit = mapSpriteCache.get(key);
  if (hit !== undefined) return hit;
  const pad = 8;
  const w = Math.ceil(maxX - minX) + pad * 2;
  const h = Math.ceil(maxY - minY) + pad * 2;
  if (w <= 0 || h <= 0 || w > 1400 || h > 2400) { mapSpriteCache.set(key, null); return null; }
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d');
  const proxy = {
    ox: pad - minX,
    oy: pad - minY,
    tile: TILE,
    tileH: TILE * 0.5,
    projectPx(x, hpx, z) {
      return {
        x: (x - z) * TILE * 0.5 + this.ox,
        y: (x + z) * (TILE * 0.5) * 0.5 - (hpx || 0) + this.oy,
        scale: 1
      };
    }
  };
  const pc = _ctx, pp = _P;
  _ctx = g;
  _P = proxy;
  drawFn();
  _ctx = pc;
  _P = pp;
  const sp = { canvas: cv, dx: minX - pad, dy: minY - pad };
  mapSpriteCache.set(key, sp);
  return sp;
}

function drawLabel(b) {
  const ctx = _ctx;
  const q = p(b.x + b.w / 2, b.y + b.d / 2, b.h + 1.2);
  ctx.font = Math.round(10 * S) + 'px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  const tw = ctx.measureText(b.name).width;
  ctx.fillStyle = shade('#f5f2e8');
  ctx.fillRect(q[0] - tw / 2 - 5, q[1] - 13, tw + 10, 17);
  ctx.strokeStyle = shade('#b9c2b6');
  ctx.lineWidth = 0.7;
  ctx.strokeRect(q[0] - tw / 2 - 5, q[1] - 13, tw + 10, 17);
  ctx.fillStyle = shade('#48584c');
  ctx.fillText(b.name, q[0], q[1] - 1);
}

function drawCollisionBox(c) {
  const color = c.kind === 'building' ? 'rgba(215,93,83,.2)' : 'rgba(225,181,72,.25)';
  path([[c.x, c.y, 0.03], [c.x + c.w, c.y, 0.03], [c.x + c.w, c.y + c.d, 0.03], [c.x, c.y + c.d, 0.03]], color, null);
  const pts = [[c.x, c.y, 0.04], [c.x + c.w, c.y, 0.04], [c.x + c.w, c.y + c.d, 0.04], [c.x, c.y + c.d, 0.04]];
  for (let i = 0; i < 4; i++) line3(pts[i], pts[(i + 1) % 4], '#b83e36', 1.5);
}

/**
 * 等距视锥剔除。
 * 屏幕上可见的地面区域在世界坐标里是一个「斜放的长方形」：
 *   A = x - z 落在屏幕横向范围，B = x + z 落在屏幕纵向范围。
 * 用 AABB 做粗剔除会多算 2~3 倍，这里改成菱形判定。
 */
function diamondHit(a0, a1, b0, b1, x0, x1, z0, z1) {
  const amin = x0 - z1, amax = x1 - z0;
  if (amax < a0 || amin > a1) return false;
  const bmin = x0 + z0, bmax = x1 + z1;
  if (bmax < b0 || bmin > b1) return false;
  return true;
}

/** 收集视野内的世界对象（照搬参考：objects 统一深度排序） */
function collectVisible(P, maxHeightPx, out) {
  const list = out || [];
  const hx = P.tile * 0.5;
  const hy = P.tileH * 0.5;
  const a0 = (0 - P.ox) / hx;
  const a1 = (P.width - P.ox) / hx;
  const b0 = (0 - P.oy) / hy;
  const b1 = (P.height + (maxHeightPx || 380) - P.oy) / hy;
  for (let i = 0; i < objects.length; i++) {
    const o = objects[i];
    if (!diamondHit(a0, a1, b0, b1, o.x, o.x + o.w, o.y, o.y + o.d)) continue;
    list.push({ d: o.x + o.y + o.w + o.d, t: 0, o: o });
  }
  return list;
}

/** 视野内地标名称（照搬参考 AREAS/地标：有名字的建模显示名牌） */
function visibleLabels(P) {
  const out = [];
  const hx = P.tile * 0.5;
  const hy = P.tileH * 0.5;
  const a0 = (0 - P.ox) / hx, a1 = (P.width - P.ox) / hx;
  const b0 = (0 - P.oy) / hy, b1 = (P.height + 420 - P.oy) / hy;
  for (let i = 0; i < objects.length; i++) {
    const o = objects[i];
    if (o.destroyed || !o.name || o.name === '街区建筑') continue;
    if (o.h < 100 && o.cat !== 'building') continue;
    if (!diamondHit(a0, a1, b0, b1, o.x, o.x + o.w, o.y, o.y + o.d)) continue;
    out.push(o);
  }
  return out;
}

// ---------------- 小地图（照搬参考 buildMinimap 色表：地面类型 + 占用格） ----------------
function drawMiniMap(mctx, w, h, px, pz, enemies) {
  mctx.clearRect(0, 0, w, h);
  const sx = w / MW, sy = h / MH;
  const TC = { 0: [220, 228, 215], 1: [105, 115, 112], 2: [213, 208, 195], 3: [120, 128, 124], 4: [155, 177, 139], 5: [216, 212, 202], 6: [97, 106, 102], 7: [116, 170, 173] };
  for (let y = 0; y < MH; y++) {
    for (let x = 0; x < MW; x++) {
      const t = grid[y * MW + x];
      const c = occ[y * MW + x] ? [70, 80, 86] : (TC[t] || TC[0]);
      mctx.fillStyle = 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')';
      const rx = x * sx, ry = y * sy;
      mctx.fillRect(rx, ry, Math.max(1, Math.ceil(sx + 0.4)), Math.max(1, Math.ceil(sy + 0.4)));
    }
  }
  if (enemies) {
    mctx.fillStyle = '#ff6b81';
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      mctx.beginPath();
      mctx.arc(e.x * sx, e.z * sy, e.boss ? 3.2 : 2.2, 0, TAU);
      mctx.fill();
    }
  }
  mctx.fillStyle = '#f5f2e8';
  mctx.beginPath();
  mctx.arc(px * sx, pz * sy, 4.2, 0, TAU);
  mctx.fill();
  mctx.fillStyle = '#d65347';
  mctx.beginPath();
  mctx.arc(px * sx, pz * sy, 2.8, 0, TAU);
  mctx.fill();
}

/** HUD 用的地点名（照搬参考 areaAt 区域名 + 地标名牌优先） */
function locationName(x, z) {
  for (let i = 0; i < objects.length; i++) {
    const o = objects[i];
    if (o.destroyed || !o.name || o.name === '街区建筑') continue;
    if (x >= o.x - 1 && x <= o.x + o.w + 1 && z >= o.y - 1 && z <= o.y + o.d + 1) return o.name + ' 周边';
  }
  return areaAt(x, z);
}

// ---------------- 初始化（照搬参考：新宿像素街区 100×100 生成 + 派生游戏数组） ----------------
jGenerateMap();
jDeriveGameArrays();
buildGrid();


window.City3D={
  MAP_W:MAP_W,MAP_H:MAP_H,TILE:TILE,Projector:Projector,
  objects:objects,buildings:buildings,props:props,parks:parks,colliders:colliders,
  generate:jGenerateMap,atlasRect:atlasRect,
  beginFrame:beginFrame,drawGroundLayer:drawGroundLayer,drawObjCached:drawObjCached,
  drawBuildingCached:drawBuildingCached,drawPropCached:drawPropCached,
  collectVisible:collectVisible,visibleLabels:visibleLabels,drawLabel:drawLabel,
  blocked:blocked,hitsWall:hitsWall,hasLineOfSight:hasLineOfSight,findOpenSpot:findOpenSpot,
  setTimeOfDay:setTimeOfDay,getTimeOfDay:getTimeOfDay,skyColors:skyColors,
  areaAt:areaAt,locationName:locationName
};
})();