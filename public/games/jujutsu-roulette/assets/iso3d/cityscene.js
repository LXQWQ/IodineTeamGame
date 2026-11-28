/**
 * IsoCity —— 用**真实的 100×100 新宿街区**当 2.5D 战场（来自 jsdh-scrape 的 src/core/projection.js）
 *
 *   与 arena3d / field3d 的区别：
 *     · arena3d ＝ 抄来的「结界竞技场」（紫地 + 橙色十字墙，用户已否决这套外观）
 *     · field3d ＝ 我们现役 ASCII 战场竖起来（20×14 小场地）
 *     · cityscene ＝ **真实楼房的街区**：街道、楼宇立面、霓虹、公园、碰撞格全用原件那套，
 *       战斗就发生在街头（正对死灭洄游「结界内」的感觉）
 *
 *   坐标：世界 1 单位＝1 格；单位画在 (x,z)，相机跟随；缩放用**整幅 canvas 变换**（这样建筑缓存
 *   与地面图集一起缩放；注意 city 的缓存精灵是按 zoom=1 烘焙的，所以 P 的宽高要用 css/zoom 折算）。
 *
 *   用法：
 *     const sc = IsoCity.create(canvas, {tod:'night', zoom:0.55});
 *     sc.resize(w,h); sc.setCamera(x,z);
 *     sc.draw({units:[{x,z,image,face,hp,maxHp,name,isPlayer,dead,walking,phase}], time});
 */
(function () {
  'use strict';

  var _t = { x: 0, y: 0, scale: 1 };
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function create(canvas, opt) {
    opt = opt || {};
    var ctx = canvas.getContext('2d');
    var P = new City3D.Projector();
    var zoom = clamp(opt.zoom || 0.55, 0.25, 1.6);
    var tod = opt.tod || 'night';
    City3D.setTimeOfDay(tod);
    var cssW = opt.width || 800, cssH = opt.height || 500;
    var dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    var time = 0;

    function applyCanvas() {
      canvas.width = Math.max(2, Math.round(cssW * dpr));
      canvas.height = Math.max(2, Math.round(cssH * dpr));
      canvas.style.width = cssW + 'px';
      canvas.style.height = cssH + 'px';
      P.resize(cssW / zoom, cssH / zoom);   // 世界视口 = css/zoom（缓存精灵仍是 zoom=1 的尺度）
    }
    function resize(w, h) { cssW = w; cssH = h; applyCanvas(); }
    applyCanvas();

    var scene = {
      P: P,
      ctx: ctx,
      CITY: City3D,
      getZoom: function () { return zoom; },
      setZoom: function (z) { zoom = clamp(z || 1, 0.25, 1.6); applyCanvas(); },
      resize: resize,
      setCamera: function (x, z) { P.setCamera(x, z); },
      fx: [], texts: [], shakeT: 0, shakeMag: 0,
      addFx: function (type, x, z, color) { this.fx.push({ type: type, x: x, z: z, color: color || '#ffd166', t0: time * 1000, dur: (type === 'hit' ? 340 : type === 'fire' ? 620 : type === 'thunder' ? 420 : 520) }); },
      addText: function (v, x, z, color) { this.texts.push({ v: v, x: x, z: z, color: color || '#ffffff', t0: time * 1000 }); },
      shake: function (m) { this.shakeMag = m || 6; this.shakeT = time * 1000; },
      setTimeOfDay: function (name) { tod = name; City3D.setTimeOfDay(name); },
      /** 屏幕（CSS 像素）→ 地面世界坐标 */
      pick: function (sx, sy) { return P.unproject(sx / zoom, sy / zoom, 0); },
      blocked: function (x, z, r) { return City3D.blocked(x, z, r == null ? 0.45 : r); },
      areaAt: function (x, z) { try { return City3D.areaAt(x, z); } catch (e) { return ''; } },
      draw: function (world, dt) {
        time += dt || 0;
        var t = City3D.skyColors();
        var innerPal = world && world.inner && world.inner.palette;
        var vw = P.width, vh = P.height;   // 世界视口尺寸

        ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, 0, 0);
        if (this.shakeT && time * 1000 - this.shakeT < 240) {
          var _sh = this.shakeMag * (1 - (time * 1000 - this.shakeT) / 240);
          ctx.translate((Math.random() * 2 - 1) * _sh, (Math.random() * 2 - 1) * _sh);
        }

        /* 天空 */
        var sky = ctx.createLinearGradient(0, 0, 0, vh * 0.85);
        sky.addColorStop(0, innerPal ? innerPal.sky : t.sky0);
        sky.addColorStop(1, innerPal ? innerPal.alt : t.sky1);
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, vw, vh);

        /* 地面（烘焙图集） */
        City3D.beginFrame(ctx, P);
        if (world && world.inner) scene._drawInner(world.inner);
        else City3D.drawGroundLayer(ctx, P);
        (world && world.domains || []).forEach(function (d) { magicCircle(ctx, P, d.x, d.z, d.radius, time, d.color, 0.3); });

        /* 深度排序：建筑/道具 + 角色 */
        var list = world && world.inner ? [] : City3D.collectVisible(P, 460, []);
        var units = (world && world.units) || [];
        var playerUnit = null;
        for (var i = 0; i < units.length; i++) {
          var u = units[i];
          if (u.isPlayer) { playerUnit = u; continue; }   /* 主角最后画：不被楼房挡住 */
          list.push({ d: u.x + u.z + 0.01, u: u });
        }
        list.sort(function (a, b) { return a.d - b.d; });
        for (var k = 0; k < list.length; k++) {
          var it = list[k];
          if (it.u) scene._drawUnit(it.u, world);
          else if (it.o) { try { City3D.drawObjCached(it.o, time); } catch (e) { } }
        }
        if (playerUnit) scene._drawUnit(playerUnit, world);
        scene._drawLabels(units, world);
        scene._drawFx();
        scene._drawTexts();

        /* 雾 + 暗角（回到 CSS 像素空间画） */
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (t.fog && t.fog !== 'rgba(216,228,214,0)') {
          ctx.fillStyle = t.fog;
          ctx.fillRect(0, 0, cssW, cssH);
        }
        var vg = ctx.createRadialGradient(cssW * 0.5, cssH * 0.52, Math.min(cssW, cssH) * 0.34, cssW * 0.5, cssH * 0.52, Math.max(cssW, cssH) * 0.76);
        vg.addColorStop(0, 'rgba(0,0,0,0)');
        vg.addColorStop(1, 'rgba(0,0,0,0.42)');
        ctx.fillStyle = vg;
        ctx.fillRect(0, 0, cssW, cssH);
        ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, 0, 0);
      },
      _drawFx: function () {
        if (!this.fx || !this.fx.length) return;
        var now = time * 1000;
        var keep = [];
        for (var i = 0; i < this.fx.length; i++) {
          var f = this.fx[i];
          var k = (now - f.t0) / f.dur;
          if (k >= 1) continue;
          keep.push(f);
          var sp = P.project(f.x, 0, f.z, { x: 0, y: 0, scale: 1 });
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          if (f.type === 'hit') {
            ctx.globalAlpha = 1 - k;
            ctx.strokeStyle = f.color; ctx.lineWidth = 2.4;
            ctx.beginPath(); ctx.ellipse(sp.x, sp.y, 6 + 26 * k, (6 + 26 * k) * 0.5, 0, 0, Math.PI * 2); ctx.stroke();
            ctx.fillStyle = '#fff';
            for (var s = 0; s < 5; s++) {
              var a = s * 1.256 + k * 2, r0 = 4 + 18 * k;
              ctx.globalAlpha = (1 - k) * 0.9;
              ctx.fillRect(sp.x + Math.cos(a) * r0, sp.y + Math.sin(a) * r0 * 0.5 - 10 - 22 * k, 2, 2);
            }
          } else if (f.type === 'slash') {
            ctx.globalAlpha = (1 - k) * 0.95;
            ctx.strokeStyle = f.color; ctx.lineWidth = 3.4 * (1 - k) + 1;
            var L = 34, ang = -0.9;
            ctx.beginPath();
            ctx.moveTo(sp.x - Math.cos(ang) * L, sp.y - 14 - Math.sin(ang) * L * 0.5);
            ctx.lineTo(sp.x + Math.cos(ang) * L, sp.y - 14 + Math.sin(ang) * L * 0.5);
            ctx.stroke();
          } else if (f.type === 'fire') {
            for (var q = 0; q < 3; q++) {
              ctx.globalAlpha = (1 - k) * (0.7 - q * 0.2);
              ctx.fillStyle = q === 0 ? '#ff3b1f' : (q === 1 ? '#ff9f43' : '#ffe08a');
              ctx.beginPath(); ctx.ellipse(sp.x, sp.y - 8 - 26 * k, 10 + 22 * k - q * 5, (12 + 20 * k - q * 4) * 0.8, 0, 0, Math.PI * 2); ctx.fill();
            }
          } else if (f.type === 'thunder') {
            ctx.globalAlpha = (1 - k) * 0.95;
            ctx.strokeStyle = '#bfe3ff'; ctx.lineWidth = 2.6;
            ctx.beginPath();
            var sx = sp.x, sy = sp.y - 26, ty = sp.y - 190;
            ctx.moveTo(sx, ty);
            for (var z = 1; z <= 4; z++) { ctx.lineTo(sx + (Math.random() * 2 - 1) * 16, ty + (sp.y - 26 - ty) * z / 4); }
            ctx.lineTo(sx, sy); ctx.stroke();
            ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.2; ctx.stroke();
          } else {
            ctx.globalAlpha = (1 - k) * 0.85;
            ctx.strokeStyle = f.color; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(sp.x, sp.y - 2, 8 + 30 * k, 0, Math.PI * 2); ctx.stroke();
          }
          ctx.restore();
        }
        this.fx = keep;
      },
      _drawTexts: function () {
        if (!this.texts || !this.texts.length) return;
        var now = time * 1000, keep = [];
        for (var i = 0; i < this.texts.length; i++) {
          var t = this.texts[i], age = now - t.t0;
          if (age > 760) continue;
          keep.push(t);
          var sp = P.project(t.x, 0, t.z, { x: 0, y: 0, scale: 1 });
          var rise = age * 0.045;
          ctx.save();
          ctx.globalAlpha = Math.max(0, 1 - age / 760);
          ctx.font = '700 15px PingFang SC, Microsoft YaHei, sans-serif';
          ctx.textAlign = 'center';
          ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.8)';
          ctx.strokeText(t.v, sp.x, sp.y - 26 - rise);
          ctx.fillStyle = t.color; ctx.fillText(t.v, sp.x, sp.y - 26 - rise);
          ctx.restore();
        }
        this.texts = keep;
      },
      _drawLabels: function (units, world) {
        if (world && world.hideBars) return;
        for (var i = 0; i < units.length; i++) {
          var u = units[i], box = u._box;
          if (!box) continue;
          var top = box.top - 7, alpha = (u._alpha == null ? 1 : u._alpha);
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.font = '600 10px PingFang SC, Microsoft YaHei, sans-serif';
          ctx.textAlign = 'center';
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(8,6,16,0.85)';
          ctx.strokeText(u.name || '', box.x, top);
          ctx.fillStyle = u.isPlayer ? '#e9d5ff' : u.side === 'enemy' ? '#fecaca' : '#bae6fd';
          ctx.fillText(u.name || '', box.x, top);
          if (u.maxHp > 0) {
            var bw = Math.max(24, Math.min(52, box.w * 0.9)), bh = 3.5;
            var bx = box.x - bw / 2, by = top + 3;
            ctx.fillStyle = 'rgba(0,0,0,0.55)';
            ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
            ctx.fillStyle = u.side === 'enemy' ? '#ef4444' : '#34d399';
            ctx.fillRect(bx, by, bw * clamp((u.hp || 0) / u.maxHp, 0, 1), bh);
          }
          ctx.restore();
        }
      },
      _drawInner: function (f) {
        var pal=f.palette||{ground:'#171724',alt:'#101018',block:'#292637',top:'#aaa0cc'};
        var corners = [[f.x,f.z],[f.x+f.cols,f.z],[f.x+f.cols,f.z+f.rows],[f.x,f.z+f.rows]];
        ctx.beginPath(); corners.forEach(function (c, i) { var p = P.project(c[0],0,c[1],{}); if (i) ctx.lineTo(p.x,p.y); else ctx.moveTo(p.x,p.y); });
        ctx.closePath(); ctx.fillStyle=pal.ground;ctx.fill();ctx.strokeStyle=pal.top;ctx.lineWidth=2;ctx.stroke();
        // Low-contrast terrain details retain the domain's actual palette and blockers.
        for(var z=0;z<f.rows;z++)for(var x=0;x<f.cols;x++){
          var cell=f.cells&&f.cells[z*f.cols+x];if(!cell)continue;
          if(cell.block){var cp=P.project(f.x+x+.5,0,f.z+z+.5,{});ctx.fillStyle=pal.block;ctx.beginPath();ctx.ellipse(cp.x,cp.y,13,6,0,0,Math.PI*2);ctx.fill();}
          else if((x*7+z*13)%11===0){var mp=P.project(f.x+x+.5,0,f.z+z+.5,{});ctx.fillStyle=pal.alt;ctx.beginPath();ctx.ellipse(mp.x,mp.y,20,7,0,0,Math.PI*2);ctx.fill();}
        }
        var center=P.project(f.x+f.cols/2,0,f.z+f.rows/2,{}),cx=center.x,cy=center.y-100;
        ctx.save();ctx.strokeStyle=pal.top;ctx.fillStyle=pal.top;
        if(f.centerArt==='voidWheel'){
          // White cloud wisps and gold atomic orbits, matching the existing Gojo motif.
          for(var cloud=0;cloud<12;cloud++){var ca=cloud*2.4,cr=65+cloud*19;ctx.globalAlpha=.04;ctx.fillStyle='#ffffff';ctx.beginPath();ctx.ellipse(cx+Math.cos(ca)*cr,cy+Math.sin(ca)*cr*.35,60,13,ca*.1,0,Math.PI*2);ctx.fill();}
          ctx.globalAlpha=.7;ctx.strokeStyle='#f4dc96';ctx.lineWidth=2;
          for(var orbit=0;orbit<3;orbit++){ctx.save();ctx.translate(cx,cy);ctx.rotate(orbit*Math.PI/3+time*.12);ctx.beginPath();ctx.ellipse(0,0,58,17,0,0,Math.PI*2);ctx.stroke();ctx.restore();}
          ctx.fillStyle='#fff1b3';ctx.beginPath();ctx.arc(cx,cy,6,0,Math.PI*2);ctx.fill();
        }else if(f.centerArt==='shrine'){
          ctx.globalAlpha=.75;ctx.fillStyle='#201215';ctx.fillRect(cx-53,cy-40,106,80);ctx.fillStyle='#9e4434';ctx.beginPath();ctx.moveTo(cx-78,cy-38);ctx.lineTo(cx,cy-85);ctx.lineTo(cx+78,cy-38);ctx.closePath();ctx.fill();ctx.fillStyle='#09090c';for(var door=0;door<3;door++)ctx.fillRect(cx-40+door*30,cy-24,22,60);
        }else if(f.centerArt==='shadowbeast'){
          ctx.globalAlpha=.6;ctx.fillStyle='#448aab';ctx.beginPath();ctx.moveTo(cx,cy-65);ctx.lineTo(cx+36,cy);ctx.lineTo(cx,cy+40);ctx.lineTo(cx-36,cy);ctx.closePath();ctx.fill();
        }else if(f.centerArt==='judge'){
          ctx.globalAlpha=.6;ctx.lineWidth=4;ctx.beginPath();ctx.moveTo(cx,cy-65);ctx.lineTo(cx,cy+38);ctx.moveTo(cx-52,cy-40);ctx.lineTo(cx+52,cy-40);ctx.stroke();for(var side=-1;side<=1;side+=2){ctx.beginPath();ctx.moveTo(cx+side*45,cy-40);ctx.lineTo(cx+side*45-17,cy);ctx.lineTo(cx+side*45+17,cy);ctx.closePath();ctx.stroke();}
        }
        ctx.globalAlpha=.45;ctx.fillStyle=pal.top;
        for(var mote=0;mote<34;mote++){var mx=f.x+(mote*7.31)%f.cols,mz=f.z+(mote*3.73)%f.rows,sp=P.project(mx,1+Math.sin(mote+time*.5)*.3,mz,{});ctx.fillRect(sp.x,sp.y,2,2);}
        ctx.globalAlpha=.5;ctx.font='bold 18px Microsoft YaHei';ctx.textAlign='center';ctx.fillText(f.name,cx,cy+72);ctx.restore();
      },
      _drawUnit: function (u, world) {
        var x = u.x, z = u.z;
        var color = u.color || (u.isPlayer ? '#8b5cf6' : u.side === 'enemy' ? '#f87171' : '#38bdf8');
        var alpha = u.dead ? 0.3 : 1;

        /* ★ num415 同款四拍：仅两帧走路的角色用脚底为锚的压扁/拉伸 */
        var ph = u.walking ? (Math.floor(time / 0.095) % 4) : 0;
        var sy = u.twoStep ? [1, 1.045, 1, 0.968][ph] : 1;
        var yOff = (u.walking && ph === 3) ? 0.02 : 0;

        groundShadow(ctx, P, x, z, u.dead ? 0.4 : 0.55, u.dead ? 0.16 : 0.32);
        if (u.isPlayer || u.selected) magicCircle(ctx, P, x, z, u.isPlayer ? 0.66 : 0.55, time, color, u.selected ? 1 : 0.65);
        if (u.isPlayer && !u.dead) {
          var arrow = P.project(x + Math.cos(u.dir) * 1.1, 0, z + Math.sin(u.dir) * 1.1, {});
          var base = P.project(x, 0, z, {});
          ctx.save(); ctx.strokeStyle = '#ffe7a5'; ctx.lineWidth = 2.2; ctx.beginPath();ctx.moveTo(base.x,base.y);ctx.lineTo(arrow.x,arrow.y);ctx.stroke();
          var angle=Math.atan2(arrow.y-base.y,arrow.x-base.x);ctx.beginPath();ctx.moveTo(arrow.x,arrow.y);ctx.lineTo(arrow.x-Math.cos(angle-.55)*9,arrow.y-Math.sin(angle-.55)*9);ctx.moveTo(arrow.x,arrow.y);ctx.lineTo(arrow.x-Math.cos(angle+.55)*9,arrow.y-Math.sin(angle+.55)*9);ctx.stroke();ctx.restore();
        }
        if (u.casting) magicCircle(ctx, P, x, z, .9, time, u.side === 'enemy' ? '#ff7c79' : '#ffe5a1', .85);

        var box = null;
        if (u.image) {
          var aspect = (u.image.naturalWidth || u.image.width || 1) / (u.image.naturalHeight || u.image.height || 1);
          var hgt = (u.height || 1.75) * sy;
          ctx.imageSmoothingEnabled = false;
          box = drawBillboard(ctx, P, {
            x: x, z: z, y: yOff, width: hgt * aspect, height: hgt,
            image: u.image, face: u.face === -1 ? -1 : 1, alpha: alpha,
            fallback: 'rgba(139,92,246,0.85)'
          });
          ctx.imageSmoothingEnabled = true;
        } else {
          box = drawAvatarToken(ctx, P, {
            x: x, z: z, y: yOff, size: 0.95, image: null, face: 1, alpha: alpha,
            glowColor: color, glowStrength: 0.9, fallback: color, ringColor: '#ffffff'
          });
        }
        if (!box) return;
        u._box = box;
        u._alpha = alpha;
        if (u.casting) {
          ctx.save(); ctx.font='bold 10px Microsoft YaHei'; ctx.textAlign='center';ctx.fillStyle=u.side==='enemy'?'#ffaba8':'#ffe5a1';ctx.strokeStyle='#090511';ctx.lineWidth=3;var top=box.top-20;ctx.strokeText(u.casting,box.cx||P.project(x,0,z,{}).x,top);ctx.fillText(u.casting,box.cx||P.project(x,0,z,{}).x,top);ctx.restore();
        }
        if (u.makora && !u.dead) {
          var wheel=P.project(x,2.4,z,{});ctx.save();ctx.strokeStyle='#e4c363';ctx.fillStyle='#ffe39a';ctx.lineWidth=1.5;ctx.beginPath();ctx.ellipse(wheel.x,wheel.y,19,6,0,0,Math.PI*2);ctx.stroke();
          var spokes=[];for(var spoke=0;spoke<8;spoke++){var wa=spoke*Math.PI/4+(u.wheelPhase||0);spokes.push({x:Math.cos(wa),y:Math.sin(wa)});}spokes.sort(function(a,b){return a.y-b.y;});
          spokes.forEach(function(s){ctx.strokeStyle=s.y<0?'#9c813a':'#e4c363';ctx.fillStyle=s.y<0?'#b69745':'#ffe39a';ctx.beginPath();ctx.moveTo(wheel.x,wheel.y);ctx.lineTo(wheel.x+s.x*19,wheel.y+s.y*6);ctx.stroke();ctx.beginPath();ctx.arc(wheel.x+s.x*19,wheel.y+s.y*6,2+s.y*.4,0,Math.PI*2);ctx.fill();});ctx.restore();
        }
      }
    };
    return scene;
  }

  window.IsoCity = { create: create };
})();
