'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
require('./engine.js');
require('./phira-judge.js');
const E=globalThis.PhiEngine, N=E.CONST.NOTE;
const v={w:1000,h:500,cx:500,cy:250,halfW:500,halfH:250};
const note=(type,time=1,holdTime=0,positionX=0)=>({type,time,holdTime,positionX});
const make=(...notes)=>new E.PhiraChart({duration:4,lines:[{notes}]});
const down=(c,t,x=500,y=250,id=1)=>c.input('down',id,x,y,t,v);
const up=(c,t,id=1)=>c.input('up',id,0,0,t,v);
const move=(c,t,x,y=250,id=1)=>c.input('move',id,x,y,t,v);
test('touch tap windows, asymmetric late allowance, no success feedback on Bad or Miss',()=>{
  for (const [t,grade] of [[.79,'bad'],[.84,'good'],[.92,'perfect'],[1.14,'perfect'],[1.18,'good']]) {
    const c=make(note(N.TAP)); const [e]=down(c,t);
    assert.equal(e.grade,grade);assert.equal(e.at,t);assert.equal(e.sound,grade!=='bad');
    assert.equal(e.fx,grade==='bad'?'bad':'hit');assert.equal(c.judged,1);
    assert.equal(c.tick(1.6,false).length,0);
  }
  const c=make(note(N.TAP));assert.deepEqual(down(c,.77),[]);
  const [miss]=c.tick(1.23,false);assert.equal(miss.grade,'miss');assert.equal(miss.fx,null);assert.equal(miss.sound,false);
});
test('pre-armed drag confirms on beat even with a stationary contact; no early sound or score',()=>{
  const c=make(note(N.DRAG),note(N.DRAG,1.35));
  assert.deepEqual(down(c,.8),[]);assert.equal(c.judged,0);
  assert.deepEqual(c.tick(.99,false),[]);const [e]=c.tick(1,false);
  assert.equal(e.grade,'perfect');assert.equal(e.sound,true);assert.equal(e.fx,'hit');
  assert.deepEqual(c.tick(1.2,false),[]);assert.equal(c.tick(1.35,false)[0].grade,'perfect');
  assert.equal(c.result().score,1000000);
});
test('normalized flick velocity rather than a fixed distance per pointermove',()=>{
  for(const w of [500,1000,1920]) {
    const c=make(note(N.FLICK));const s={...v,w,cx:w/2,halfW:w/2};
    c.input('down',1,w*.5,250,.8,s);
    c.input('move',1,w*.504,250,.81,s);
    const first=c.input('move',1,w*.511,250,.82,s);
    assert.deepEqual(first,[]);assert.deepEqual(c.tick(.95,false),[]);
    assert.equal(c.tick(1,false)[0].grade,'perfect');
  }
  const c=make(note(N.FLICK));down(c,.8);move(c,.875,501);move(c,.95,502);
  assert.deepEqual(c.tick(1,false),[]);assert.equal(c.tick(1.23,false)[0].grade,'miss');
});
test('Hold grade is taken from the head; pulses and tail never replay the head sound',()=>{
  const c=make(note(N.HOLD,1,1));const [head]=down(c,.88);
  assert.equal(head.grade,'good');assert.equal(head.holdStart,true);assert.equal(head.sound,true);
  assert.equal(head.fx,null);assert.equal(c.judged,0);
  const [pulse]=c.tick(.881,false);assert.equal(pulse.holdPulse,true);assert.equal(pulse.grade,'good');
  assert.equal(pulse.fx,'hit');assert.equal(pulse.sound,false);
  assert.deepEqual(c.tick(1.029,false),[]);assert.equal(c.tick(1.031,false)[0].holdPulse,true);
  c.tick(1.8,false);up(c,1.82);assert.equal(c.judged,0);
  const [tail]=c.tick(2,false);assert.equal(tail.holdEnd,true);assert.equal(tail.grade,'good');
  assert.equal(tail.fx,null);assert.equal(tail.sound,false);assert.equal(c.judged,1);
});
test('Hold can transfer between contacts; sustained loss misses once rather than Bad',()=>{
  const c=make(note(N.HOLD,1,1));down(c,1);up(c,1.1);
  c.tick(1.13,false);down(c,1.14,500,20,2);c.tick(1.19,false);
  assert.equal(c.judged,0);move(c,1.3,800,20,2);c.tick(1.3,false);
  const miss=c.tick(1.36,false).find(x=>x.grade==='miss');
  assert(miss);assert.equal(miss.fx,null);assert.equal(miss.sound,false);
  c.tick(2,false);assert.deepEqual(c.counts,{perfect:0,good:0,bad:0,miss:1});
});
test('targeting updates moving lines at input time; judge only local X, not side or distance normal to line',()=>{
  const c=new E.PhiraChart({lines:[{notes:[note(N.TAP)],moves:[{startTime:0,endTime:1,x0:0,y0:0,x1:.6,y1:0}],rotates:[{startTime:0,endTime:1,from:0,to:90}]}]});
  assert.deepEqual(down(c,1,500,450),[]); assert.equal(down(c,1,300,250,2)[0].grade,'perfect');
});
test('autoplay snapshots scheduled tap transforms; hold tail counts once with no second hitsound',()=>{
  const c=make(note(N.TAP,.5),note(N.HOLD,1,.5));const ev=c.tick(1.03,true);
  assert.equal(ev[0].at,.5);assert.equal(ev[1].holdStart,true);assert.equal(c.judged,1);
  assert.equal(c.tick(1.04,true)[0].holdPulse,true);const [tail]=c.tick(1.55,true);
  assert.equal(tail.at,1.55);assert.equal(tail.sound,false);assert.equal(tail.fx,'hit');
  assert.equal(c.result().score,1e6);c.reset();assert.equal(c.judged,0);assert.equal(c.tick(.51,true).length,1);
});
test('keyboard uses symmetric windows; held key picks up drags and flicks once',()=>{
  const c=make(note(N.TAP),note(N.FLICK,1.25));
  assert.equal(c.key('down','KeyF',1.12)[0].grade,'good');
  assert.deepEqual(c.key('down','KeyF',1.13),[]);assert.equal(c.tick(1.25,false)[0].grade,'perfect');
  c.clearHeldInputs();assert.equal(c.keys.size,0);
});
test('classic constructor keeps old tap thresholds and event contract',()=>{
 const c=new E.Chart({lines:[{notes:[note(N.TAP)]}]});assert.deepEqual(down(c,.79),[]);
 const [e]=down(c,.95);assert.equal(e.grade,'perfect');assert.equal('fx' in e,false);
});
test('each physical press hits one tap in a chord, independent of key order',()=>{
  const c=make(note(N.TAP,1,0,-4),note(N.TAP,1,0,4));
  assert.equal(c.key('down','KeyK',1).length,1);
  assert.deepEqual(c.key('down','KeyK',1),[]);
  assert.equal(c.key('down','KeyD',1).length,1);
  assert.equal(c.result().score,1000000);
});
test('another hand can tap during a hold but cannot sustain the released hold',()=>{
  const c=make(note(N.HOLD,1,1),note(N.TAP,1.3));
  assert.ok(c.key('down','KeyF',1)[0].holdStart);
  assert.equal(c.key('down','KeyJ',1.3)[0].grade,'perfect');
  c.key('up','KeyF',1.4);
  assert.equal(c.tick(1.46,false).find(e=>e.holdEnd)?.grade,'miss');
  assert(c.keys.has('KeyJ'));assert.equal(c.counts.perfect,1);
  c.clearHeldInputs();assert.equal(c.keys.size,0);
});
test('overlapping holds keep separate owners and each tail scores once',()=>{
  const c=make(note(N.HOLD,1,1),note(N.HOLD,1,1.5));
  c.key('down','KeyD',1);c.key('down','KeyK',1);
  c.tick(2,false);c.key('up','KeyD',2);c.tick(2.5,false);
  assert.equal(c.counts.perfect,2);assert.equal(c.judged,2);
});
