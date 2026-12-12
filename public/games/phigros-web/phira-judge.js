/* Play judgement adapted from TeamFlos/phira v0.8.3, prpr/src/judge.rs and core/note.rs (GPL-3.0). */
(function (root) {
  'use strict';
  const E = root.PhiEngine, N = E.CONST.NOTE;
  const PERFECT=.08, GOOD=.16, BAD=.22, LATE_BIAS=.07, DROP=.05, PULSE=.15;
  const MAX_X=.21/(16/9)*2, NOTE_WIDTH=.13175016, FLICK=.8*275/386;
  const EPS=1e-9;

  class PhiraChart extends E.Chart {
    reset() {
      super.reset();
      this.contacts = new Map();
      this.keys = new Set();
      this.holds = new Map();
      this.armed = new Set();
      this.scan = 0;
      this.autoIndex = 0;
    }
    clearHeldInputs() { this.contacts.clear(); this.keys.clear(); this.armed.clear(); }
    _lines(t) { for (const l of this.lines) l.update(t); }
    _dist(n,p) {
      const u=this.toLocal(this.lines[n.line],p.x,p.y,p.view).u;
      return Math.abs(u-n.positionX)*E.CONST.W_UNIT*2;
    }
    _touching(n) {
      if (n.type===N.HOLD && typeof n.holdKey==='string') return this.keys.has(n.holdKey);
      if (n.type!==N.HOLD && this.keys.size) return true;
      for (const p of this.contacts.values()) if (this._dist(n,p)<=MAX_X) return true;
      return false;
    }
    _emit(out,n,grade,t,fx,sound,flags) {
      out.push({note:n,grade,at:t,fx,sound,combo:this.combo,...flags});
    }
    _finish(out,n,grade,t,auto=false) {
      this._applyJudge(n,grade);
      const hold=n.type===N.HOLD, ok=grade==='perfect'||grade==='good';
      this._emit(out,n,grade,t,ok&&(!hold||auto)?'hit':grade==='bad'?'bad':null,
        ok&&!hold,hold?{holdEnd:true}:null);
    }
    _start(out,n,grade,t,key,auto) {
      n.state=1; n.judge=grade; n.holdActive=true; n.holdStart=t; n.holdKey=key;
      this.holds.set(n,{grade,next:t,up:Infinity,tail:false,auto});
      // Hold audio starts immediately; its particles begin on the next advancing frame.
      this._emit(out,n,grade,t,null,true,{holdStart:true});
    }
    _armContacts(t) {
      if (!this.keys.size&&!this.contacts.size) return;
      // A recognized flick stays available while the finger is stationary until a note consumes it.
      for (const p of this.contacts.values()) if (p.flick) {
        const best=this._pick(p,t,false);
        if (best && best.n.type===N.FLICK) { this.armed.add(best.n);p.flick=false; }
      }
      for (let i=this.scan;i<this.notes.length;i++) {
        const n=this.notes[i],dt=n.time-t;
        if (dt>BAD+EPS) break;
        if (dt < -BAD-EPS||n.state||this.armed.has(n)) continue;
        if ((n.type===N.DRAG || (this.keys.size&&n.type===N.FLICK)) && this._touching(n)) this.armed.add(n);
      }
    }
    _resolveArmed(out,t) {
      for (const n of this.armed) if (n.time<=t+EPS) {
        this.armed.delete(n);
        if (!n.state) this._finish(out,n,'perfect',t);
      }
    }
    _pick(p,t,click) {
      let best=null, bestCost=BAD+Math.max(0,MAX_X/NOTE_WIDTH-1)*.2;
      for (let i=this.scan;i<this.notes.length;i++) {
        const n=this.notes[i],d=n.time-t;
        if (d>BAD+EPS) break;
        if (n.state || (!click && (n.type===N.TAP||n.type===N.HOLD))) continue;
        const dist=this._dist(n,p);
        if (dist>MAX_X) continue;
        const dt=d<0?Math.max(0,-d-LATE_BIAS):d;
        if (dt>(n.type===N.TAP?BAD:GOOD)+EPS) continue;
        const cost=dt+Math.max(0,dist/NOTE_WIDTH-1)*.2+
          (n.type===N.FLICK||n.type===N.DRAG?GOOD:0);
        if (cost<bestCost) { best={n,dt}; bestCost=cost; }
      }
      return best;
    }
    input(phase,pid,x,y,t,view) {
      const out=[];
      if (!Number.isFinite(t)||!view) return out;
      this._lines(t);
      if (phase==='up'||phase==='cancel') {
        this.contacts.delete(pid);
        for (const [n,h] of this.holds) if (!h.auto&&!this._touching(n)&&!Number.isFinite(h.up)) h.up=t;
        return out;
      }
      let p=this.contacts.get(pid);
      if (phase==='down') {
        p={x,y,t,view,dir:null,flick:false,stopped:true};
        this.contacts.set(pid,p);
      } else if (phase==='move'&&p) {
        // FlickTracker uses normalized screen coordinates and the projected velocity, not px/event.
        const dx=(x-p.x)*2/view.w,dy=(y-p.y)*2/view.h,dt=t-p.t,len=Math.hypot(dx,dy);
        if (dt>EPS && len>0) {
          if (p.dir) {
            if ((dx*p.dir[0]+dy*p.dir[1])/dt<FLICK) p.stopped=true;
            if (p.stopped && !p.flick) p.flick=len/dt>=FLICK*2;
          }
          p.dir=[dx/len,dy/len];
        }
        Object.assign(p,{x,y,t,view});
      } else return out;
      if (phase==='down'||p.flick) {
        const click=phase==='down', best=this._pick(p,t,click);
        if (best) {
          const {n,dt}=best;
          if (click && (n.type===N.TAP||n.type===N.HOLD)) {
            const grade=dt<=PERFECT+EPS?'perfect':dt<=GOOD+EPS?'good':'bad';
            if (n.type===N.HOLD) this._start(out,n,grade,t,pid,false);
            else this._finish(out,n,grade,t);
          } else if (!click && n.type===N.FLICK) {this.armed.add(n);p.flick=false;}
        }
      }
      for (const [n,h] of this.holds) if (this._touching(n)) h.up=Infinity;
      this._armContacts(t);this._resolveArmed(out,t);
      return out;
    }
    key(phase,code,t) {
      const out=[];
      if (!Number.isFinite(t)) return out;
      if (phase==='up') {
        if (this.keys.delete(code)) for (const [n,h] of this.holds) {
          if (n.holdKey===code && !Number.isFinite(h.up)) h.up=t;
        }
        return out;
      }
      if (phase!=='down'||this.keys.has(code)) return out;
      this.keys.add(code);this._lines(t);
      for (const [n,h] of this.holds) if (n.holdKey===code) h.up=Infinity;
      for (let i=this.scan;i<this.notes.length;i++) {
        const n=this.notes[i];
        if (n.state||!(n.type===N.TAP||n.type===N.HOLD)) continue;
        if (t-n.time>BAD+EPS) continue;
        const dt=Math.abs(t-n.time);
        if (dt<=(n.type===N.TAP?BAD:GOOD)+EPS) {
          const grade=dt<=PERFECT+EPS?'perfect':dt<=GOOD+EPS?'good':'bad';
          if (n.type===N.HOLD) this._start(out,n,grade,t,code,false);
          else this._finish(out,n,grade,t);
        }
        break;
      }
      this._armContacts(t);this._resolveArmed(out,t);
      return out;
    }
    tick(t,auto) {
      const out=[];
      this._lines(t);
      if (auto) {
        while (this.autoIndex<this.notes.length && this.notes[this.autoIndex].time<=t+EPS) {
          const n=this.notes[this.autoIndex++];
          this.armed.delete(n);
          if (n.state) continue;
          if (n.type===N.HOLD) this._start(out,n,'perfect',t,-1,true);
          else this._finish(out,n,'perfect',n.time,true);
        }
      } else {this._armContacts(t);this._resolveArmed(out,t);}
      for (const [n,h] of this.holds) {
        const end=n.endTime();
        n.holdDone=Math.max(0,t-n.holdStart);
        if (end-t<=BAD+EPS) h.tail=true;
        if (!h.auto&&!auto&&!h.tail) {
          if (this._touching(n)) h.up=Infinity;
          else if (!Number.isFinite(h.up)) h.up=t;
          else if (t-h.up>DROP+EPS) {
            n.holdActive=false;this.holds.delete(n);
            this._finish(out,n,'miss',t);continue;
          }
        }
        if (t>=end-EPS) {
          n.holdActive=false;this.holds.delete(n);this._finish(out,n,h.grade,t,auto);
        } else if (t>h.next+EPS) {
          h.next+=PULSE;
          this._emit(out,n,h.grade,t,'hit',false,{holdPulse:true});
        }
      }
      while (this.scan<this.notes.length && t-this.notes[this.scan].time>BAD+EPS) {
        const n=this.notes[this.scan++];
        if (!n.state) this._finish(out,n,'miss',t);
      }
      return out;
    }
  }
  E.PhiraChart=PhiraChart;
})(typeof window==='undefined'?globalThis:window);
