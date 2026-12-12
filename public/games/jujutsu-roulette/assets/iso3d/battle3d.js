/**
 * BattleMap3D —— 把 2.5D 真实街区载入战斗（游戏内运行时桥）
 *
 *   做法：
 *     · 战斗开始后，在 #bfMap 里盖一张 canvas（**压在 Pixi 画布之上**），自己接管点选：
 *         点角色 → `BattleMap.onToken(i)`；点地面 → 换算成格子 → `BattleMap.onCellClick(gx,gy)`；
 *         悬停（走位模式）→ `BattleMap.hoverCell(gx,gy)`。Pixi 那份地图仍然在下面跑（enemy 的 AI、
 *         特效、状态都由它驱动），只是被 2.5D 画面盖住了。
 *     · 单位位置：世界坐标 = (gx + ox, gy + oz)，开战时把**玩家所在格对到新宿站前的十字路口**（53,51），
 *       之后整场用同一个偏移；相机跟着玩家。
 *     · 立绘：直接用 `window.__ART_PNG` 切帧，2 帧走路角色走四拍（与 num415 同一套）。
 *     · 平面地图不再展示：Pixi 画布在本场景就绪后隐藏（它仍在下面跑 AI/结算/命中判定），
 *       原地图的缩放/相机按钮也一并隐藏；只保留「切换战场」（外场/内世界）。
 *
 *   依赖（按顺序）：extracted.js（投影/立绘工具）、city.js（City3D 街区）、cityscene.js（IsoCity）。
 *   由 build-common.js 在 </body> 前内联，不需要网络。
 */
(function () {
  'use strict';

  var CITY_X = 53, CITY_Z = 51;   // 新宿站前十字路口（街区里的开阔地）
  var ZOOM = 0.78;                // 默认镜头远近（越小看得越远）

  var M = {
    on: true,
    scene: null,
    canvas: null,
    host: null,
    eng: null,
    raf: 0,
    t: 0,
    lastTs: 0,
    ox: 0, oz: 0,
    zone: null,
    lastPos: {},
    art: {},
    btn: null
  };
  M.on = true;   // 2.5D 是唯一视图（保留 setOn 供调试：关掉会退回平面地图）

  /* ---------------- 素材：名字 → 精灵键（取最长别名），并切好帧 ---------------- */
  var _nameMap = null;
  function artKeyOf(name) {
    var A = window.__ART_MANIFEST;
    if (!A || !A.chars) return null;
    var nm = String(name || '');
    if (!nm) return null;
    if (!_nameMap) {
      _nameMap = {};
      Object.keys(A.chars).forEach(function (k) {
        ((A.chars[k] && A.chars[k].names) || []).forEach(function (a) {
          if (a && !_nameMap[a]) _nameMap[a] = k;
        });
      });
    }
    var best = null, bestLen = 0;
    for (var a in _nameMap) {
      if (a.length > bestLen && nm.indexOf(a) >= 0) { best = _nameMap[a]; bestLen = a.length; }
    }
    return best;
  }
  function artOf(key) {
    if (!key) return null;
    if (M.art[key]) return M.art[key];
    var A = window.__ART_MANIFEST, P = window.__ART_PNG;
    if (!A || !P || !A.chars[key] || !P[key]) return null;
    var meta = A.chars[key];
    var e = M.art[key] = { ready: false, meta: meta, frames: [], anim: meta.anim || {},
      twoStep: ((meta.anim && meta.anim.walk) ? meta.anim.walk.length : 0) < 6 };
    try {
      var img = new Image();
      img.onload = function () {
        try {
          var n = meta.n || 1, fw = meta.fw, fh = meta.fh;
          for (var i = 0; i < n; i++) {
            var c = document.createElement('canvas');
            c.width = fw; c.height = fh;
            var g = c.getContext('2d');
            g.imageSmoothingEnabled = false;
            g.drawImage(img, i * fw, 0, fw, fh, 0, 0, fw, fh);
            e.frames[i] = c;
          }
          e.ready = true;
        } catch (err) { e.failed = true; }
      };
      img.onerror = function () { e.failed = true; };
      img.src = P[key];
    } catch (err) { e.failed = true; }
    return e;
  }
  function frameFor(a, kind, t) {
    if (!a || !a.ready) return null;
    var seq = (a.anim[kind] && a.anim[kind].length) ? a.anim[kind] : (a.anim.idle || [0]);
    var f = seq[0];
    if (kind === 'walk') {
      f = a.twoStep ? seq[(Math.floor(t / 0.095) >> 1) % seq.length] : seq[Math.floor(t / 0.11) % seq.length];
    } else if (kind === 'down') {
      f = (a.anim.down && a.anim.down.length) ? a.anim.down[0] : seq[0];
    }
    return a.frames[f] || a.frames[0];
  }

  function hostEl() { return document.getElementById('bfMap'); }

  const crowdFrames=new Map();
  function crowdFrame(role,variant,beat){
    const key=role+variant+beat;if(crowdFrames.has(key))return crowdFrames.get(key);
    const c=document.createElement('canvas');c.width=24;c.height=32;
    const g=c.getContext('2d'),rect=(x,y,w,h,col)=>{g.fillStyle=col;g.fillRect(x,y,w,h);};
    const ink='#282832',coat=['#91996d','#b48074','#668b9c','#c2a56e'][variant];
    if(role==='curse'){
      rect(2,16,17,9,'#534362');rect(6,12,14,9,'#856d92');rect(15,8,4,7,'#6c5881');rect(18,5,3,7,'#a78fba');
      rect(8,16,3,2,'#f4df89');rect(14,15,3,2,'#f4df89');rect(4,24,4,4+beat,ink);rect(12,24,5,5-beat,ink);
    }else{
      const odd=role==='changed';rect(7,19,4,10-beat,ink);rect(13,20,4,9+beat,ink);
      rect(5,10,13,12,odd?'#637579':coat);rect(3,12,4,9,odd?'#849990':coat);
      rect(17,12,odd?5:3,odd?14:8,odd?'#98a896':coat);
      rect(8,3,odd?10:8,8,odd?'#a6bbaa':'#d3ac91');rect(7,2,9,3,ink);rect(14,6,2,1,ink);
      if(!odd){rect(6,15,4,7,'#625547');rect(9,10,2,7,'#514643');}else rect(16,6,5,3,'#b6caba');
    }
    crowdFrames.set(key,c);return c;
  }

  /** 2.5D 就绪后：隐藏 Pixi 平面地图与其缩放/相机按钮（保留「切换战场」） */
  function hideFlat(host) {
    try {
      var list = host.querySelectorAll('canvas');
      for (var i = 0; i < list.length; i++) {
        if (list[i] !== M.canvas && !list[i].matches('#chapterRadar,#chapterAtlasCanvas')) list[i].style.visibility = 'hidden';
      }
      var btns = document.querySelectorAll('.bf-map-zoom,.bf-map-cam');
      for (var k = 0; k < btns.length; k++) btns[k].style.display = 'none';
    } catch (e) { }
  }

  function setOn(v) {
    M.on = !!v;
    if (!M.on) teardown();
  }

  function setup(host) {
    if (M.scene) return;
    var cv = document.createElement('canvas');
    cv.id = 'bf3dCanvas';
    cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:5;display:block;cursor:pointer;touch-action:none';
    host.style.position = 'relative';
    host.appendChild(cv);
    M.canvas = cv;
    M.host = host;
    M.scene = IsoCity.create(cv, { tod: 'night', zoom: ZOOM, width: host.clientWidth || 640, height: host.clientHeight || 360 });
    M.scene.resize(host.clientWidth || 640, host.clientHeight || 360);
    M.zone = null;
    M.lastPos = {};
    bindPointer(cv);
  }

  function teardown() {
    if (M.canvas) { try { M.canvas.remove(); } catch (e) { } }
    M.canvas = null; M.scene = null; M.host = null; M.eng = null; M.zone = null;
  }

  /* ---------------- 输入：点角色 / 点地面 / 走位悬停 ---------------- */
  var _down = null;
  function bindPointer(cv) {
    cv.addEventListener('pointerdown', function (ev) {
      _down = { x: ev.clientX, y: ev.clientY, moved: false };
    });
    cv.addEventListener('pointermove', function (ev) {
      if (_down && (Math.abs(ev.clientX - _down.x) + Math.abs(ev.clientY - _down.y) > 6)) _down.moved = true;
      try { hoverAt(ev); } catch (e) { }
    });
    cv.addEventListener('pointerup', function (ev) {
      var d = _down; _down = null;
      if (d && d.moved) return;
      try { tapAt(ev); } catch (e) { }
    });
    cv.addEventListener('pointerleave', function () { _down = null; });
  }

  function toCanvas(ev) {
    var r = M.canvas.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  }
  /** 世界坐标 → 屏幕（CSS 像素） */
  function screenOf(wx, wz) {
    var q = M.scene.P.project(wx, 0, wz, { x: 0, y: 0, scale: 1 });
    return { x: q.x * M.scene.getZoom(), y: q.y * M.scene.getZoom() };
  }
  function pickUnit(sx, sy) {
    var B = window.BattleUI, eng = B && B.eng;
    if (!eng) return -1;
    var best = -1, bestD = 1e9;
    for (var i = 0; i < eng.units.length; i++) {
      var u = eng.units[i];
      if (!u || u.gx == null || u.gy == null) continue;
      var sp = screenOf(u.gx + M.ox + 0.5, u.gy + M.oz + 0.5);
      var dx = Math.abs(sx - sp.x);
      if (dx > 22) continue;
      if (sy < sp.y - 58 || sy > sp.y + 14) continue;
      var d = dx + Math.abs(sy - (sp.y - 18));
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }
  function cellAt(sx, sy) {
    var w = M.scene.pick(sx, sy);
    return { gx: Math.floor(w.x - M.ox), gy: Math.floor(w.z - M.oz) };
  }
  function tapAt(ev) {
    var B = window.BattleUI, BM = window.BattleMap;
    if (!B || !B.eng || !BM) return;
    if (window.BattleRT && window.BattleRT.isOn && window.BattleRT.isOn()) return;   /* 实时战斗：无目标选择、无点击走位 */
    var c = toCanvas(ev);
    var i = pickUnit(c.x, c.y);
    if (i >= 0 && BM.onToken) { BM.onToken(i); return; }
    var cell = cellAt(c.x, c.y);
    if (BM.onCellClick) BM.onCellClick(cell.gx, cell.gy);
  }
  function hoverAt(ev) {
    var B = window.BattleUI, BM = window.BattleMap;
    if (!B || !B.eng || !BM || !BM.armed) return;
    var c = toCanvas(ev);
    var cell = cellAt(c.x, c.y);
    if (BM.hoverCell) BM.hoverCell(cell.gx, cell.gy);
  }

  function drawAimRange(a) {
    const S=M.scene,P=S.P,ctx=S.ctx,zoom=S.getZoom(),scale=M.canvas.width/(P.width*zoom);
    const sample={};
    const project=(x,z)=>P.project(x+M.ox,0,z+M.oz,sample);
    function vertex(x,z,first){
      const s=project(x,z);
      if(first)ctx.moveTo(s.x,s.y);else ctx.lineTo(s.x,s.y);
    }
    function polar(r,angle,first){
      vertex(a.origin.x+r*Math.cos(angle),a.origin.z+r*Math.sin(angle),first);
    }
    function arc(r,start,end,first){
      const n=Math.max(1,Math.ceil(Math.abs(end-start)/(Math.PI/48)));
      for(let i=0;i<=n;i++)polar(r,start+(end-start)*i/n,first&&i===0);
    }
    ctx.save();ctx.setTransform(scale*zoom,0,0,scale*zoom,0,0);
    ctx.beginPath();
    vertex(-.5,-.5,true);vertex(a.cols-.5,-.5);vertex(a.cols-.5,a.rows-.5);vertex(-.5,a.rows-.5);
    ctx.closePath();ctx.clip();
    ctx.beginPath();
    if(a.shape==='circle'){
      arc(a.max,0,Math.PI*2,true);ctx.closePath();
      if(a.min){arc(a.min,0,Math.PI*2,true);ctx.closePath();}
    }else{
      const half=a.shape==='line'?Math.asin(Math.min(a.width/a.max,1)):a.angle/2;
      arc(a.max,a.dir-half,a.dir+half,true);
      if(a.shape==='line'){
        const w=Math.min(a.width,a.max);
        polar(w,a.dir+Math.PI/2);
        polar(w,a.dir-Math.PI/2);
      }else if(a.min)arc(a.min,a.dir+half,a.dir-half,false);
      else polar(0,a.dir);
      ctx.closePath();
      if(a.shape==='line'&&a.min){
        ctx.save();
        ctx.clip();
        ctx.beginPath();arc(a.max,0,Math.PI*2,true);ctx.closePath();
        arc(a.min,0,Math.PI*2,true);ctx.closePath();
      }
    }
    ctx.fillStyle=a.casting?'rgba(255,194,96,.25)':'rgba(84,229,230,.22)';
    ctx.strokeStyle=a.casting?'#ffcf74':'#7cf5ef';
    ctx.lineWidth=2/zoom;ctx.fill('evenodd');ctx.stroke();
    if(a.shape==='line'&&a.min)ctx.restore();
    if(a.hit){
      const s=project(a.hit.x,a.hit.z);
      ctx.beginPath();ctx.ellipse(s.x,s.y,10/zoom,5/zoom,0,0,Math.PI*2);
      ctx.strokeStyle='#f3fefc';ctx.lineWidth=2/zoom;ctx.stroke();
    }
    ctx.restore();
  }

  /* ---------------- 每帧 ---------------- */
  function loop(ts) {
    var dt = Math.min(0.05, (ts - (M.lastTs || ts)) / 1000); M.lastTs = ts;
    var B = window.BattleUI, eng = B && B.eng;
    var host = hostEl();

    if (!eng || !host) { if (M.scene) teardown(); M.raf = requestAnimationFrame(loop); return; }
    if (!M.on) { if (M.scene) teardown(); M.raf = requestAnimationFrame(loop); return; }

    if (!M.scene || !M.canvas || !M.canvas.isConnected) { teardown(); setup(host); }
    if (!M.scene) { M.raf = requestAnimationFrame(loop); return; }
    hideFlat(host);

    var hw = host.clientWidth || 640, hh = host.clientHeight || 360;
    if (Math.abs((M.scene.P.width * M.scene.getZoom()) - hw) > 2) M.scene.resize(hw, hh);

    var p = eng.player;
    if (!p || p.gx == null || p.gy == null) { M.raf = requestAnimationFrame(loop); return; }

    var zone = (window.BattleMap && window.BattleMap.zoneView) || 'outer';
    if (zone !== M.zone || M.eng !== eng) {
      M.zone = zone;
      try { M.scene.setTimeOfDay(zone === "inner" ? "dusk" : "night"); } catch (e) { }
      M.ox = eng.rtCityOffset ? eng.rtCityOffset.x : CITY_X - p.gx;
      M.oz = eng.rtCityOffset ? eng.rtCityOffset.z : CITY_Z - p.gy;
      M.lastPos = {};
    }
    M.eng = eng;

    var sel = (window.BattleMap && window.BattleMap.selectedTargetIdx != null) ? window.BattleMap.selectedTargetIdx : -1;
    var rt = window.BattleRT && BattleRT.isOn() ? BattleRT._RT : null;
    var visualDt = rt && !rt.active ? 0 : dt;
    var t = M.t += visualDt;
    var units = [];
    var sh = zone === 'outer' ? eng.shell : null;
    var shell = sh && sh.unit && sh.unit.alive && sh.unit.hp > 0 ? {
      x: sh.x + M.ox, z: sh.y + M.oz, radius: sh.ballR || 2,
      hp: sh.unit.hp, maxHp: sh.unit.maxHp
    } : null;
    var now = performance.now();
    for (var i = 0; i < eng.units.length; i++) {
      var u = eng.units[i];
      if (!u || u.gx == null || u.gy == null) continue;
      if (u.hidden || (u.zone === 'inner' ? 'inner' : 'outer') !== zone) continue;
      if(eng.cfg.chapter?.locked&&!u.isPlayer&&Math.hypot((u.fx??u.gx)-(p.fx??p.gx),(u.fz??u.gy)-(p.fz??p.gy))>32)continue;
      var ux = (u.fx != null ? u.fx : u.gx), uz = (u.fz != null ? u.fz : u.gy);
      var rec = M.lastPos[i] || (M.lastPos[i] = { gx: ux, gy: uz, face: 1, walkUntil: 0, hp: u.hp });
      if (rec.hp != null && u.hp < rec.hp - 0.5) {
        fxAt(ux, uz, 'hit', u.side === 'enemy' ? '#ff6b6b' : '#7dd3fc');
        try { M.scene.addText('-' + Math.round(rec.hp - u.hp), ux + M.ox, uz + M.oz, u.side === 'enemy' ? '#fecaca' : '#bae6fd'); M.scene.shake(u.isPlayer ? 7 : 4); } catch (e) { }
      }
      rec.hp = u.hp;
      if (u.shell) continue; // The barrier is rendered as a sphere, not a character token.
      if (Math.abs(rec.gx - ux) > 0.002 || Math.abs(rec.gy - uz) > 0.002) {
        var ddx = ux - rec.gx;
        if (Math.abs(ddx) > 0.002) rec.face = ddx < 0 ? -1 : 1;
        rec.gx = ux; rec.gy = uz;
        rec.walkUntil = now + 200;
      }
      var _dir = (typeof u.dir === 'number') ? u.dir : (typeof u.face === 'number' && Math.abs(u.face) > 6.3 ? u.face : null);
      if (_dir != null) rec.face = Math.cos(_dir) >= 0 ? 1 : -1;
      var key = artKeyOf(u.name || '') || (u.isPlayer ? 'yuji' : null);   // 穿越者没有立绘：借虎杖的身子
      var art = artOf(key);
      var walking = u.alive && (!rt || rt.active) && now < rec.walkUntil;
      var castState = rt && rt.states.get(u);
      var casting = u.isPlayer ? rt && rt.casting : castState && castState.cast;
      var turns = 0;
      if (u.makora) {
        var adaptation = Object.assign({}, u.makoraAdapt || {});
        Object.keys(adaptation).forEach(function (k) { turns += adaptation[k] | 0; });
        Object.keys(u.makoraEffAdapt || {}).forEach(function (k) { turns += u.makoraEffAdapt[k] | 0; });
        if (rec.wheelTurns == null) { rec.wheelTurns = turns; rec.wheelPhase = turns * Math.PI * 2; }
        if (rec.wheelTurns !== turns) { rec.wheelFrom = rec.wheelPhase; rec.wheelTo = rec.wheelPhase + (turns - rec.wheelTurns) * Math.PI * 2; rec.wheelStart = t; rec.wheelTurns = turns; }
        if (rec.wheelTo != null) { var wp = Math.min(1, (t - rec.wheelStart) / 0.7); rec.wheelPhase = rec.wheelFrom + (rec.wheelTo - rec.wheelFrom) * (1 - Math.pow(1 - wp, 3)); }
      }
      units.push({
        x: ux + M.ox,
        z: uz + M.oz,
        name: u.isPlayer ? '你' : u.name,
        side: u.side,
        isPlayer: !!u.isPlayer,
        selected: i === sel,
        dead: !u.alive,
        hp: u.hp, maxHp: u.maxHp,
        image: u._worldPopulation?crowdFrame(u._worldPopulation,i%4,walking?(t*6|0)%2:0):art ? frameFor(art, u.alive ? (walking ? 'walk' : 'idle') : 'down', t) : null,
        face: rec.face,
        walking: walking,
        twoStep: !!(art && art.twoStep),
        dir: typeof u.dir === 'number' ? u.dir : 0,
        casting: casting ? (casting.name || '蓄力') : '',
        attacking: !!(rt && u.rtAttackUntil > rt.now),
        makora: !!u.makora,
        wheelPhase: rec.wheelPhase || 0,
        height: 1.9,
        color: u.isPlayer ? '#8b5cf6' : (u.side === 'enemy' ? '#f87171' : '#38bdf8')
      });
    }

    /* ★ 自适应镜头：把活着的单位一起装进画面（玩家离敌人很远时不至于看不见对方） */
    var minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9, aliveN = 0;
    for (var ui = 0; ui < units.length; ui++) {
      var uu = units[ui];
      if (uu.dead) continue;
      aliveN++;
      if (uu.x < minx) minx = uu.x; if (uu.x > maxx) maxx = uu.x;
      if (uu.z < minz) minz = uu.z; if (uu.z > maxz) maxz = uu.z;
    }
    if (shell) {
      // Include the shell even when there are no fighters left outside.
      aliveN++;
      minx = Math.min(minx, shell.x); maxx = Math.max(maxx, shell.x);
      minz = Math.min(minz, shell.z); maxz = Math.max(maxz, shell.z);
    }
    var px = (p.fx != null ? p.fx : p.gx) + M.ox, pz = (p.fz != null ? p.fz : p.gy) + M.oz;
    var cx = aliveN ? (minx + maxx) / 2 : px;
    var cz = aliveN ? (minz + maxz) / 2 : pz;
    var span = aliveN ? ((maxx - minx) + (maxz - minz)) : 8;
    if(eng.cfg.chapter&&zone==='outer'){cx=px;cz=pz;span=18;}
    var zTarget = Math.min(1.0, Math.max(0.5, Math.min(hw / (span * 30 + 280), hh / (span * 15 + 220))));
    if (eng.cfg.chapter && zone==='outer') zTarget=Math.max(.34,Math.min(.64,hw/1120,hh/640));
    var shellRadius = shell ? M.scene.P.groundR(shell.radius) : 0;
    if (shellRadius) zTarget = Math.max(.25, Math.min(zTarget, hw / (2 * shellRadius + 48), hh / (2 * shellRadius + 88)));
    if (Math.abs(zTarget - M.scene.getZoom()) > 0.035) M.scene.setZoom(zTarget);
    M.scene.setCamera(cx, cz);
    if (shellRadius) {
      var proj = M.scene.P, base = proj.project(shell.x, 0, shell.z, {});
      // Distant fighters can bias the battlefield camera to one side. Keep the
      // whole shell and its durability bar in frame, without shrinking the world object.
      var margin = 16 / M.scene.getZoom();
      var sx = Math.max(shellRadius + margin, Math.min(proj.width - shellRadius - margin, base.x));
      var sy = base.y - shellRadius * .95;
      var fitY = Math.max(shellRadius + margin, Math.min(proj.height - shellRadius - margin, sy));
      proj.ox += sx - base.x;
      proj.oy += fitY - sy;
    }
    var grid = eng.bfGrid(zone);
    var domains = eng.units.filter(function (u) { return u.alive && u.domainField && (u.zone === 'inner' ? 'inner' : 'outer') === zone; });
    var inner = zone === 'inner' ? { x: M.ox - 0.5, z: M.oz - 0.5, cols: grid.cols, rows: grid.rows,
      name: domains.map(function (u) { return u.domainField.name; }).join(' / ') || '领域内世界',
      palette: grid.palette, motif: grid.motif, centerArt: grid.centerArt, cells: grid.cells } : null;
    const wardRings = rt ? BattleRT.wardVisuals(zone) : [];
    const wardGround = wardRings.length && grid ? {
      bounds: { x: M.ox - .5, z: M.oz - .5, cols: grid.cols, rows: grid.rows },
      rings: wardRings.map(w => ({ ...w, x: w.x + M.ox, z: w.z + M.oz }))
    } : null;
    M.scene.draw({ units: units, inner: inner, terrain: zone==='outer'?(eng.cfg.chapter?.scene?.terrain||eng.cfg.chapter?.terrain):null, camera:{x:cx,z:cz}, shell: shell, wardGround: wardGround, domains: domains.map(function (u) {
      return { x: (u.fx == null ? u.gx : u.fx) + M.ox, z: (u.fz == null ? u.gy : u.fz) + M.oz,
        motif: u.domainField.visualMotif, projected: u.domainField.open || !u.domainField.shell,
        radius: u.domainField.open ? Math.hypot(grid.cols,grid.rows) : 8, color: u.side === 'enemy' ? '#fa707b' : '#a795f0' };
    }) }, visualDt);

    const aim=rt&&BattleRT.attackPreview(zone);
    if(aim)drawAimRange(aim);
    if(eng.cfg.chapter&&zone==='outer'){
      var ctx=M.scene.ctx,proj=M.scene.P;
      for(var mark of eng.cfg.chapter.points){
        if(eng.cfg.chapter.isDone(mark))continue;
        var p0=proj.project(mark.x+M.ox,.3,mark.z+M.oz,{});
        if(p0.x<8||p0.y<8||p0.x>proj.width-8||p0.y>proj.height-8)continue;
        ctx.save();ctx.lineWidth=2;ctx.strokeStyle=mark.kind==='fight'?'#ffbc96':'#90dbc8';ctx.fillStyle='#22191e';
        ctx.beginPath();ctx.moveTo(p0.x,p0.y-11);ctx.lineTo(p0.x+8,p0.y-20);ctx.lineTo(p0.x,p0.y-29);ctx.lineTo(p0.x-8,p0.y-20);ctx.closePath();ctx.fill();ctx.stroke();
        ctx.font='13px sans-serif';ctx.textAlign='center';ctx.strokeStyle='#140e13';ctx.lineWidth=3;ctx.strokeText(mark.label,p0.x,p0.y-34);ctx.fillStyle='#f9eee4';ctx.fillText(mark.label,p0.x,p0.y-34);ctx.restore();
      }
    }
    M.raf = requestAnimationFrame(loop);
  }

  function start() { if (!M.raf) { M.lastTs = 0; M.raf = requestAnimationFrame(loop); } }

  /* 世界坐标特效入口（RT/伤害调用）：gx,gy 用战斗格坐标 */
  function fxAt(gx, gy, type, color) {
    try { if (M.scene) M.scene.addFx(type, gx + M.ox, gy + M.oz, color); } catch (e) { }
  }
  function shake(m) { try { if (M.scene) M.scene.shake(m); } catch (e) { } }
  window.BattleMap3D = { start: start, setOn: setOn, isOn: function () { return M.on; }, fxAt: fxAt, shake: shake, _M: M };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
