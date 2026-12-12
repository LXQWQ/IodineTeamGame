/* Canvas skin for Phira's bundled nomo pack. Coordinates come from the game engine. */
(function (root) {
  'use strict';
  const base = root.PhiRender, T = root.PhiEngine.CONST.NOTE;
  const dir = './skins/phira-0.8.3/', names = ['click', 'drag', 'flick', 'hold'];
  const required = [...names, ...names.map(n => n + '_mh'), 'hit_fx'];
  let atlas, background, pending;
  function load(src) {
    return new Promise((resolve, reject) => {
      const im = new root.Image();
      im.onload = () => im.naturalWidth && im.naturalHeight ? resolve(im) : reject(Error('Empty texture: ' + src));
      im.onerror = () => reject(Error('Failed to load texture: ' + src));
      im.src = src;
    });
  }
  function ready() {
    if (atlas) return Promise.resolve();
    if (pending) return pending;
    pending = Promise.all(required.map(n => load(dir + 'respack/' + n + '.png'))).then(images => {
      const map = Object.fromEntries(required.map((n,i) => [n, images[i]]));
      if (map.hold.naturalHeight <= 100 || map.hold_mh.naturalHeight <= 260 ||
          map.hit_fx.naturalWidth % 8 || map.hit_fx.naturalHeight % 7) throw Error('Invalid Phira texture atlas');
      atlas = map;
      load(dir + 'background.jpg').then(im => {background = im;}, () => {});
    }).finally(() => {pending = null;});
    return pending;
  }
  class Render extends base.Render {
    drawBg(t, meta) {
      const art = meta && meta.artwork;
      const im = art && art.complete && art.naturalWidth && art.naturalHeight ? art : background;
      const c = this.ctx, w = this.w, h = this.h;
      if (im) {
        const z = Math.max(w / im.naturalWidth, h / im.naturalHeight);
        const dw = im.naturalWidth * z, dh = im.naturalHeight * z;
        c.drawImage(im, (w - dw) / 2, (h - dh) / 2, dw, dh);
      }
      c.fillStyle = im ? 'rgba(0,0,0,.62)' : '#151719';
      c.fillRect(0,0,w,h);
    }
    drawLines(chart,t) {
      const c = this.ctx, v = this.view, length = Math.hypot(v.w,v.h) * 1.4;
      c.save();
      for (const line of chart.lines) {
        line.update(t);
        if (line.alpha <= .001) continue;
        c.save(); c.translate(v.cx + line.x*v.halfW,v.cy + line.y*v.halfH);
        c.rotate(line.rot*Math.PI/180); c.globalAlpha = line.alpha; c.fillStyle = '#ffedaa';
        const h = Math.max(2,v.h*.004); c.fillRect(-length/2,-h/2,length,h); c.restore();
      }
      c.restore();
    }
    drawNotes(chart,t,meta) {
      if (!atlas) return super.drawNotes(chart,t,meta);
      const c = this.ctx, v = this.view, notes = chart.notes;
      // Engine sorts notes by onset across lines. Keep this visual-only index off the notes.
      if (this.chartForMH !== chart) {
        this.chartForMH = chart; this.mh = new WeakSet();
        for (let i=1; i<notes.length; i++) if (Math.abs(notes[i].time-notes[i-1].time)<.000001) {
          this.mh.add(notes[i]); this.mh.add(notes[i-1]);
        }
      }
      const floors = chart.lines.map(l => l.scroll ? l.floorAt(t) : undefined);
      const unit = v.w * .077 / 998, margin = v.w * .13;
      for (const n of notes) {
        const line = chart.lines[n.line], hold = n.type === T.HOLD, dt = n.time-t;
        if ((n.state === 2 && n.judge === 'miss') || (!line.scroll && dt > 2.6)) continue;
        if (hold ? ((line.scroll && n.speed === 0) || t >= n.endTime()) :
            (dt < -.18 || (line.scroll && n.state === 1))) continue;
        const p = base.notePos(chart,n,t,v,floors[n.line]);
        if ((line.scroll && dt>0 && p.offset<-.001) || Math.max(p.x,p.tailX)<-margin ||
          Math.min(p.x,p.tailX)>v.w+margin || Math.max(p.y,p.tailY)<-margin ||
          Math.min(p.y,p.tailY)>v.h+margin) continue;
        const mh = this.mh.has(n);
        const img = atlas[(hold ? 'hold' : n.type === T.DRAG ? 'drag' : n.type === T.FLICK ? 'flick' : 'click') +
          (mh ? '_mh' : '')], iw=img.naturalWidth, ih=img.naturalHeight, w=iw*unit;
        c.save(); c.translate(p.x,p.y); c.rotate(p.rot*Math.PI/180);
        c.globalAlpha = line.scroll ? (dt<0 && !hold ? Math.max(0,1+dt/.16) : 1)
          : Math.max(.15,p.alpha) * Math.min(1, Math.max(0,(2.6-dt)/.4));
        if (hold) {
          // Atlas order (top to bottom): tail cap, stretchable body, head cap.
          const cap=mh ? 130 : 50, length=Math.abs(p.tail), h=cap*unit;
          if (p.tail > 0) c.scale(1,-1);
          if (length>0) c.drawImage(img,0,cap,iw,ih-2*cap, -w/2,-length,w,length);
          c.drawImage(img,0,0,iw,cap, -w/2,-length-h,w,h);
          c.drawImage(img,0,ih-cap,iw,cap, -w/2,0,w,h);
        } else {
          if (!n.above) c.scale(1,-1);
          c.drawImage(img,-w/2,-ih*unit/2,w,ih*unit);
        }
        c.restore();
      }
    }
    burst(x,y,color,big) {
      if (!atlas) return super.burst(x,y,color,big);
      this.rings.push({x,y,life:0,max:.5,big});
    }
    drawFx() {
      if (!atlas) return super.drawFx();
      const c=this.ctx, img=atlas.hit_fx, fw=img.naturalWidth/8, fh=img.naturalHeight/7;
      for (const fx of this.rings) {
        const frame=Math.max(0,Math.min(55,Math.floor(fx.life/fx.max*56)));
        const w=this.view.w*.115*(fx.big ? 1 : .85)*.9;
        c.drawImage(img,(frame%8)*fw,Math.floor(frame/8)*fh,fw,fh,fx.x-w/2,fx.y-w/2,w,w);
      }
    }
    drawHud(combo,judgeText,score,options={}) {
      const c=this.ctx,w=this.w,h=this.h, size=Math.max(19,Math.min(40,Math.round(h*.045)));
      c.save(); c.textBaseline='top'; c.fillStyle='white'; c.textAlign='right';
      c.font=size+'px PhiGameDisplay,system-ui,sans-serif';
      c.fillText(String(Math.round(score)).padStart(7,'0'),w-18,14);
      c.textAlign='center';
      if (combo >= 3) c.fillText(String(combo),w/2,12);
      if (combo >= 3 || options.auto) {
        c.font='12px PhiGameDisplay,system-ui,sans-serif'; c.fillText(options.auto?'AUTOPLAY':'COMBO',w/2,combo>=3?16+size:14);
      }
      c.restore();
    }
  }
  root.PhiPhiraRender = {Render, ready};
})(typeof window==='undefined' ? globalThis : window);
