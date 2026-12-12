'use strict';
const {test} = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
require('./engine.js');require('./render.js');require('./phira-render.js');
test('real atlas geometry, shared retry, rotated Hold/MH, FX frames and HUD', async () => {
  const requests=[], calls=[]; let fail=true;
  const old=globalThis.Image;
  globalThis.Image=class {
    set src(src) {
      this.name=path.basename(src); requests.push(this.name);
      const data=fs.readFileSync(path.join(__dirname,src));
      if (src.endsWith('.png')) {
        assert.equal(data.toString('ascii',1,4),'PNG');
        this.naturalWidth=data.readUInt32BE(16);this.naturalHeight=data.readUInt32BE(20);
      } else {assert.equal(data.readUInt16BE(0),65535-39);this.naturalWidth=1600;this.naturalHeight=900;}
      if (this.name==='click.png' && fail) {fail=false;queueMicrotask(()=>this.onerror());}
      else queueMicrotask(()=>this.onload());
    }
  };
  try {
    const api=globalThis.PhiPhiraRender;
    const initial=api.ready();assert.equal(initial,api.ready());await assert.rejects(initial,/click.png/);
    await api.ready();await api.ready();assert.equal(requests.filter(p=>p==='click.png').length,2);
    const ctx = new Proxy({}, {get:(obj,k)=>obj[k] || ((...args)=>calls.push([k,...args]))});
    const cv={getContext:()=>ctx,getBoundingClientRect:()=>({width:1000,height:600})};
    const rn=new api.Render(cv);assert(rn instanceof globalThis.PhiRender.Render);
    const note=(type,time,above)=>({type,time,above,positionX:0,speed:1,holdTime:1,line:0});
    const chart=new globalThis.PhiEngine.Chart({duration:4,lines:[{notes:[note(3,1,true),note(3,2,false),note(4,2,true)]}]});
    chart.lines[0].rot=90;rn.drawNotes(chart,1,{});
    const drawn=name=>calls.filter(([fn,im])=>fn==='drawImage'&&im.name===name);
    // nomo's holdKeepHead defaults to false: at onset only the body and tail remain.
    assert.deepEqual(drawn('hold.png').map(x=>x.slice(2,6)),[[0,50,1000,1000],[0,0,1000,50]]);
    assert.deepEqual(drawn('hold_mh.png').map(x=>x.slice(2,6)),[[0,130,1150,990],[0,0,1150,130],[0,1120,1150,130]]);
    assert.equal(drawn('flick_mh.png').length,1);
    const p=globalThis.PhiRender.notePos(chart,chart.notes[1],1,rn.view);
    assert(calls.some(([fn,x,y])=>fn==='translate'&&x===p.x&&y===p.y));
    assert(calls.some(([fn,x])=>fn==='rotate'&&x===Math.PI/2));
    assert(calls.some(([fn,x,y])=>fn==='scale'&&x===1&&y===-1));
    assert.equal(drawn('hold_mh.png')[0][9],Math.abs(p.tail));
    rn.hitFx(100,150,'perfect'); assert.equal(rn.rings[0].squares.length,4);
    rn.hitFx(100,150,'miss'); assert.equal(rn.rings.length,1);
    rn.updateFx(.25);rn.drawFx();
    assert.deepEqual(drawn('hit_fx.png')[0].slice(2,6),[500,375,125,125]);
    const squares=calls.filter(([fn])=>fn==='fillRect').slice(-4);
    assert.equal(squares.length,4);
    rn.rings[0].squares.forEach((s,i)=>{
      const edge=.9*rn.view.halfW/88*s.size;
      assert.equal(squares[i][3],edge); assert.equal(squares[i][4],edge);
    });
    rn.drawHud(4,null,123,{auto:true,chart,t:2});
    assert(calls.some(([fn,s])=>fn==='fillText'&&s==='0000123'));
    assert(calls.some(([fn,s])=>fn==='fillText'&&s==='AUTOPLAY'));
    rn.drawBg(0,{});assert.equal(drawn('background.jpg').length,1);
  } finally {if(old===undefined) delete globalThis.Image;else globalThis.Image=old;}
});

test('Phira hit samples follow the active session and the master mute', async () => {
  require('./audio.js');
  const engine = new globalThis.PhiAudio.AudioEngine(), requests = [], hits = [];
  const node = () => ({ gain: {}, connect(to) { this.to = to; }, disconnect() { this.to = null; } });
  engine.master = node();
  engine.ctx = {
    createGain: node, resume() {}, decodeAudioData: async b => b,
    createBufferSource: () => Object.assign(node(), { start() { hits.push(this); } })
  };
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async url => {
      requests.push(url);
      assert.equal(fs.readFileSync(path.join(__dirname, url)).toString('ascii', 0, 4), 'OggS');
      return {ok: true, arrayBuffer: async () => url};
    };
    engine.beginSession();
    assert.equal(engine.phiraHit(1), false); // No pack is loaded by a classic session.
    assert.equal(requests.length, 0);
    engine.preparePhiraSounds(); await engine.phiraLoading;
    engine.mute(true);
    for (const t of [1, 2, 3, 4]) assert.equal(engine.phiraHit(t), true);
    assert.deepEqual(hits.map(hit => path.basename(hit.buffer)), ['click.ogg','drag.ogg','click.ogg','flick.ogg']);
    assert(hits.every(hit => hit.to === engine.sfxGain && hit.to.to === engine.master));
    assert.equal(engine.master.gain.value, 0);
    engine.stop();
    assert.equal(engine.phiraHit(1), false);
  } finally { globalThis.fetch = original; }
});
