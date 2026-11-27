'use strict';
const assert=require('node:assert/strict');
const F=require('./fight.js');
let passed=0;
function test(name,fn){try{fn();passed++;console.log('PASS '+name);}catch(e){console.error('FAIL '+name);throw e;}}
function match(p='H',e='O',stage='lab'){
  const m=F.createMatch({p,e,stage,mode:'pvp',seed:1128});m.intro=0;
  m.p.x=450;m.e.x=510;m.p.meter=m.e.meter=100;return m;
}
function tick(m,n=1,p={},e={}){for(let i=0;i<n;i++)F.step(m,{...F.emptyInput(),...p},{...F.emptyInput(),...e});}
function hit(m,spec={}){return F.resolveHit(m,m.e,m.p,F.buildPack(m,m.e,m.p,{direct:20,source:'move',moveKey:'test',...spec}));}
function cast(m,key,n=80){assert.equal(F.startAction(m,m.p,key),true);tick(m,n);}
function clearActor(f){f.action=null;f.hitstun=f.blockstun=f.inv=0;f.state='idle';f.canCancelUntil=-1;f.cd={};f.meter=100;}

test('all 20 elements have distinct, documented traits and consistent real costs',()=>{
  assert.equal(Object.keys(F.TRAITS).length,20);assert.equal(new Set(Object.values(F.TRAITS).map(t=>t.name)).size,20);
  for(const d of Object.values(F.FIGHTERS))for(const v of Object.values(d.moves))assert.equal(v.cost,F.moveCost({stage:'lab'},v));
});
test('skills spend displayed meter, reject insufficient meter, and cannot run outside active play',()=>{
  const m=match();m.p.meter=19;assert.equal(F.startAction(m,m.p,'s1'),false);
  m.p.meter=35;assert.equal(F.startAction(m,m.p,'s1'),true);assert.equal(m.p.meter,15);
  for(const flag of ['over','paused']){const x=match();x[flag]=true;assert.equal(F.startAction(x,x.p,'s1'),false);}
  const x=match();x.intro=1;assert.equal(F.startAction(x,x.p,'l'),false);
});
test('derived attacks and counter cooldowns expire instead of locking for the whole round',()=>{
  const m=match();for(const key of ['cr','air','dash','launch','throw','counter'])m.p.cd[key]=2;
  tick(m,3);for(const key of Object.keys(m.p.cd))assert.equal(m.p.cd[key],0);
});
test('same-frame buttons choose one action and whiffs cannot cancel recovery',()=>{
  const m=match();tick(m,1,{light:true,s1:true,s2:true,ult:true});
  assert.equal(m.p.action.key,'ult');assert.equal(m.p.meter<51&&m.p.meter>=50,true);
  const n=match();n.e.x=950;assert(F.startAction(n,n.p,'l'));tick(n,5);
  assert.equal(F.startAction(n,n.p,'s1'),false);
});
test('confirmed hits allow only declared cancel routes; blocked hits do not unlock cancels',()=>{
  const m=match();assert(F.startAction(m,m.p,'l'));tick(m,5);
  assert(m.p.action.confirmed);assert.equal(F.startAction(m,m.p,'ult'),false);
  assert.equal(F.startAction(m,m.p,'s1'),true);
  const n=match();assert(F.startAction(n,n.p,'l'));tick(n,6,{}, {block:true});
  assert.equal(F.startAction(n,n.p,'s1'),false);
});
test('double-tap movement cannot escape hitstun or blockstun with free invulnerability',()=>{
  for(const state of ['hitstun','blockstun']){
    const m=match();m.p[state]=15;m.p.lastTapDir=1;m.p.lastTapFrame=m.frame;
    tick(m,1,{right:true});assert.equal(m.p.inv,0);assert.equal(m.p.dashT,0);
  }
});
test('held guard keeps blocking through blockstun; a perfect guard cannot break or KO',()=>{
  const m=match();m.e.blockHeld=true;m.e.blockstun=8;m.e.guardMeter=100;
  assert.equal(hit(m).blocked,true);
  m.e.blockstun=0;m.e.guardMeter=1;m.e.justGuarded=3;m.e.stable=1;
  const r=hit(m);assert.equal(r.total,0);assert.equal(r.broke,false);assert.equal(m.e.stable,1);assert.equal(m.e.guardMeter,100);
});
test('zero-damage flash and precipitation zones apply their effects and honor protection',()=>{
  for(const [id,key,effect] of [['Na','ult','blind'],['Cl','ult','precip']]){
    const m=match(id);cast(m,key,20);assert(F.hasStatus(m.e,effect));
  }
  const m=match('Cl');m.e.buffs.passive=m.e.buffs.passiveShield=1;
  // A direct zero-damage trap fixture exercises the first contact with a fresh film.
  m.e.buffs.passive=200;
  m.zones.push({owner:m.p,kind:'agcl',x:400,y:300,w:250,h:210,dur:100,t:0,dmg:0,onEnter:'precip'});
  tick(m);assert.equal(F.hasStatus(m.e,'precip'),false);assert.equal(m.e.buffs.passiveShield,0);
});
test('projectiles preserve scaling, drain and effects without applying debuffs through blocks',()=>{
  const m=match('Zn','Fe');m.p.stable=500;const before=m.e.stable;
  cast(m,'s2',35);assert(before-m.e.stable>=50);assert(m.p.stable>500);assert(F.hasStatus(m.e,'oxidation'));
  const n=match('O','Fe');assert(F.startAction(n,n.p,'s2'));tick(n,35,{}, {block:true});
  assert.equal(F.hasStatus(n.e,'oxidation'),false);assert(n.e.stable<n.e.max);
});
test('ongoing damage and self damage do not generate attacker meter or stun',()=>{
  const m=match();m.p.meter=0;
  const r=hit(m,{direct:0,dot:5,source:'dot'});assert.equal(r.applied.dot,5);assert.equal(m.p.meter,0);assert.equal(m.e.hitstun,0);assert.equal(m.hitstop,0);
  F.selfDamage(m,m.p,10);assert.equal(m.p.meter,0);
});
test('floating juggle cap no longer refreshes hitstun indefinitely',()=>{
  const m=match();m.e.onGround=false;m.e.y=250;m.e.juggle=F.JUGGLE_MAX;
  const r=hit(m);assert(r.juggled);assert.equal(m.e.hitstun,0);assert.equal(m.hitstop,0);
});
test('throw spends meter, has eight-frame tech window, cooldown and legal ground targets',()=>{
  const m=match();m.e.x=500;m.p.meter=25;
  tick(m,1,{block:true,light:true});assert.equal(m.e.capturedBy,m.p);assert(m.p.meter<1);
  const hp=m.e.stable;tick(m,2);tick(m,1,{}, {light:true});
  assert.equal(m.e.capturedBy,null);assert.equal(m.e.stable,hp);assert.equal(m.p.throwTarget,null);
  const n=match();n.e.x=500;tick(n,1,{block:true,light:true});tick(n,12,{block:true,light:true});assert(n.e.stable<n.e.max);assert(n.p.cd.throw>0);
  for(const setup of [x=>x.p.meter=0,x=>{x.e.onGround=false;x.e.y=230;},x=>x.e.hitstun=20]){
    const x=match();x.e.x=500;setup(x);tick(x,1,{block:true,light:true});assert.equal(x.e.capturedBy,null);
  }
});
test('guard counter is reachable during blockstun and pays exactly fifty meter',()=>{
  const m=match();m.p.blockstun=12;m.p.meter=60;
  tick(m,1,{block:true,s2:true});assert.equal(m.p.action.key,'counter');assert(m.p.meter>=10&&m.p.meter<11);assert(m.p.cd.counter>0);
});
test('simultaneous melee trades rather than always favoring player one',()=>{
  const m=match('H','H');m.e.x=500;
  assert(F.startAction(m,m.p,'l'));assert(F.startAction(m,m.e,'l'));tick(m,5);
  assert(m.p.stable<m.p.max);assert.equal(m.p.stable,m.e.stable);
});
test('water requires a real sink hit and is local; limited vials keep alkalis usable in all stages',()=>{
  const far=match();far.p.x=100;far.e.x=950;cast(far,'l',10);assert.equal(far.water,0);
  const near=match('Na');near.e.x=950;cast(near,'l',10);assert(near.water>0);assert(F.waterAvailable(near,near.p));
  near.p.x=800;near.p.reagents.water=0;clearActor(near.p);assert.equal(F.moveAllowed(near,near.p,'s2',F.FIGHTERS.Na.moves.s2),'water');
  for(const stage of F.stageIds())for(const id of ['Na','K']){
    const m=match(id,'O',stage);m.p.x=100;
    for(let i=0;i<2;i++){clearActor(m.p);assert(F.startAction(m,m.p,'s2'));}
    clearActor(m.p);assert.equal(F.startAction(m,m.p,'s2'),stage==='electro');
  }
});
test('hydrogen movement charges burst; oxygen field accelerates its owner only',()=>{
  const m=match('H');m.p.x=100;m.e.x=1000;tick(m,100,{right:true});assert(m.p.element.charge>=60);
  const base=match('H');const boosted=match('H');boosted.p.element.charge=80;
  assert(hit(boosted,{moveKey:'s2'}).total>hit(base,{moveKey:'s2'}).total);assert.equal(boosted.p.element.charge,0);
  const o=match('O');o.p.meter=0;o.zones.push({owner:o.p,kind:'oxygen',x:400,y:250,w:250,h:260,dur:100,t:0,dmg:0});tick(o,10);assert(o.p.meter>2);
});
test('carbon consumes its material boost only on a real terminal hit',()=>{
  const m=match('C');m.p.buffs.diamond=200;
  const r=hit(m,{moveKey:'ult'});assert.equal(r.applied.direct,24);assert.equal(m.p.buffs.diamond,0);
});
test('iron stores blocks, silicon stores direct hits, both cash out capped stacks',()=>{
  const m=match('O','Fe');m.e.blockHeld=true;for(let i=0;i<6;i++)hit(m,{direct:1});assert.equal(m.e.element.stacks,3);
  const n=match('Si');for(let i=0;i<6;i++)hit(n,{direct:1});assert.equal(n.p.element.stacks,3);
  n.p.combo=0;n.p.lastHitFrame=-9999;assert.equal(hit(n,{moveKey:'ult'}).applied.direct,25);assert.equal(n.p.element.stacks,0);
});
test('aluminium rebuilds film after pressure stops; corrosive moves break through film',()=>{
  const m=match('O','Al');tick(m,241);assert.equal(m.e.buffs.passiveShield,1);
  const r=hit(m,{chemical:true,corrosive:true});assert(r.applied.direct>0);assert.equal(m.e.buffs.passiveShield,0);
});
test('magnesium burns and blinds; phosphorus burns stack, water and low temperature extinguish',()=>{
  const m=match('Mg');cast(m,'ult',25);assert(F.hasStatus(m.e,'burn'));assert(F.hasStatus(m.e,'blind'));
  const n=match('P');for(let i=0;i<5;i++)F.applyOnHit(n,n.e,n.p,'burn');assert.equal(n.e.statuses.find(s=>s.type==='burn').pow,3);
  F.applyOnHit(n,n.e,n.p,'freeze');assert.equal(F.hasStatus(n.e,'burn'),false);assert(F.hasStatus(n.e,'freeze'));
  F.applyOnHit(n,n.e,n.p,'burn');assert.equal(F.hasStatus(n.e,'freeze'),false);
  n.zones.push({owner:n.p,kind:'water',x:400,y:400,w:250,h:110,dur:100,t:0,dmg:0});tick(n);assert.equal(F.hasStatus(n.e,'burn'),false);
});
test('nitrogen shatters accumulated low temperature, sulfur cashes out precipitation',()=>{
  const m=match('N');for(let i=0;i<3;i++)F.applyOnHit(m,m.e,m.p,'freeze');
  assert(hit(m,{moveKey:'ult'}).total>20);assert.equal(F.hasStatus(m.e,'freeze'),false);
  const n=match('S');F.applyOnHit(n,n.e,n.p,'precip');assert.equal(hit(n,{moveKey:'ult'}).applied.direct,24);assert.equal(F.hasStatus(n.e,'precip'),false);
});
test('sodium and potassium primers plus copper conduction are consumed once',()=>{
  for(const [id,status,bonus] of [['Na','sodium',24],['K','potassium',26]]){
    const m=match(id);F.applyOnHit(m,m.e,m.p,status);assert.equal(hit(m,{moveKey:'s2'}).applied.direct,bonus);assert.equal(F.hasStatus(m.e,status),false);
  }
  const m=match('Cu');F.applyOnHit(m,m.e,m.p,'conductive');assert.equal(hit(m,{tags:['charged']}).applied.direct,25);assert.equal(F.hasStatus(m.e,'conductive'),false);
});
test('calcium regenerates planted guard; zinc coating is bounded and removes corrosion',()=>{
  const m=match('Ca');m.p.guardMeter=m.e.guardMeter=50;tick(m,20);assert(m.p.guardMeter>m.e.guardMeter);
  const n=match('Zn');n.e.x=950;F.applyOnHit(n,n.p,n.e,'corrosion');cast(n,'s1',10);assert.equal(n.p.buffs.sacrifice,90);assert.equal(F.hasStatus(n.p,'corrosion'),false);
  clearActor(n.p);cast(n,'s1',10);assert.equal(n.p.buffs.sacrifice,90);
});
test('silver and iodine own their marks; terminal release cannot reuse them',()=>{
  for(const id of ['Ag','I']){
    const m=match(id),other=F.makeFighter('H',0,1,false);
    for(let i=0;i<7;i++)F.applyOnHit(m,m.e,m.p,'mark');F.applyOnHit(m,m.e,other,'mark');
    assert.equal(F.markCount(m.e,m.p),5);
    const r=hit(m,{moveKey:'ult',markScale:F.FIGHTERS[id].moves.ult.markScale});assert(r.total>40);
    assert.equal(F.markCount(m.e,m.p),0);assert.equal(F.markCount(m.e,other),1);
  }
});
test('mercury drain depends on target material; lead armor has two interrupts of protection',()=>{
  const heals=[];
  for(const id of ['Fe','O']){const m=match('Hg',id);m.p.stable=400;cast(m,'ult',25);heals.push(m.p.stable-400);}
  assert(heals[0]>heals[1]);assert(heals[1]>0);
  const m=match('O','Pb');m.e.buffs.armor=200;m.e.buffs.armorHits=2;assert(F.startAction(m,m.e,'s2'));
  hit(m);assert(m.e.action);hit(m);assert(m.e.action);hit(m);assert.equal(m.e.action,null);
});
test('round reset clears inputs, traits, captures and cooldowns; invalid numerical packets stay finite',()=>{
  const m=match();m.prevIn.p.light=true;m.p.element.stacks=3;m.e.capturedBy=m.p;m.p.cd.launch=100;
  F.resetRound(m);assert.equal(m.prevIn.p.light,false);assert.equal(m.p.element.stacks,0);assert.equal(m.e.capturedBy,null);assert.equal(m.p.cd.launch,0);
  m.intro=0;assert.equal(hit(m,{direct:Infinity,chip:NaN,dot:-10}).total,0);
  assert.equal(F.createMatch({stage:'bad',mode:'bad'}).stage,'lab');
});
test('knockback pushes away from the attacker on both sides; cold extends skill cooldowns',()=>{
  for(const side of [-1,1]){const m=match();m.p.x=500;m.e.x=500+side*100;hit(m);assert.equal(Math.sign(m.e.kb),side);}
  const warm=match(),cold=match('H','O','cold');
  assert(F.startAction(warm,warm.p,'s1'));assert(F.startAction(cold,cold.p,'s1'));
  assert(cold.p.cd.s1>warm.p.cd.s1);
});
test('AI emits fresh attack edges and respects actual costs and conditions',()=>{
  const m=match('H','Na');m.mode='hard';m.aiLevel='hard';m.e.aiMemory.think=2;
  m.e.aiMemory.cached={...F.emptyInput(),s1:true,right:true};
  const a=F.aiInput(m,m.e);assert.equal(a.s1,false);assert.equal(a.right,true);
  m.e.meter=0;for(let i=0;i<300;i++){const inp=F.aiInput(m,m.e);assert.equal(inp.ult,false);}
});
console.log(`${passed} combat regressions passed.`);
