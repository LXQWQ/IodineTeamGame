'use strict';
const assert=require('node:assert/strict');
const F=require('./fight.js');
const ids=F.fighterIds(),stages=F.stageIds(),summary={games:0,frames:0,ko:0,time:0,drawRounds:0,maxFrames:0,actions:{}};
function check(m){
  for(const f of [m.p,m.e]){
    for(const key of ['x','y','vx','vy','stable','meter','guardMeter','hitstun','blockstun'])assert(Number.isFinite(f[key]),`${f.id}.${key}`);
    assert(f.stable>=0&&f.stable<=f.max);assert(f.meter>=0&&f.meter<=100);assert(f.guardMeter>=0&&f.guardMeter<=100);
    assert(f.x>=F.WALL&&f.x<=F.STAGE_W-F.WALL-f.w);assert(f.element.stacks>=0&&f.element.stacks<=3);
    assert(f.statuses.every(s=>s.dur>0&&Number.isFinite(s.pow)));assert(f.buffs.sacrifice<=90);
    for(const v of Object.values(f.cd))assert(v>=0&&Number.isFinite(v));
    if(f.action)summary.actions[f.action.key]=(summary.actions[f.action.key]||0)+1;
    if(f.capturedBy)assert.equal(f.capturedBy.throwTarget,f);
  }
  assert(m.projectiles.length<100&&m.zones.length<100&&m.log.length<=80);
}
for(let i=0;i<ids.length;i++)for(let s=0;s<stages.length;s++)for(let seat=0;seat<2;seat++){
  const a=ids[i],b=ids[(i+7)%ids.length];
  const m=F.createMatch({p:seat?b:a,e:seat?a:b,stage:stages[s],mode:'hard',seed:1128+i*61+s,roundsToWin:1});
  let frames=0,lastRound=1;
  while(!m.over&&frames++<12000){
    F.step(m,F.aiInput(m,m.p),F.aiInput(m,m.e));check(m);
    if(m.round!==lastRound){summary.drawRounds++;lastRound=m.round;}
  }
  assert(m.over,`${a}/${b}@${stages[s]} did not terminate`);
  summary.games++;summary.frames+=frames;summary.maxFrames=Math.max(summary.maxFrames,frames);summary[m.endReason]++;
  if(summary.games%40===0)console.log(`Completed ${summary.games}/240 legal matches`);
}
console.log(JSON.stringify(summary,null,2));
