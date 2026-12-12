// Run: node deploy/public/games/element-leap/_rules_test.cjs
// Run the shipped inline rules with a fake clock and DOM; no duplicate rule engine.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname,'index.html'),'utf8');
const source = html.match(/<script>([\s\S]*?)<\/script>/)[1];
new vm.Script(source);
let clock=0, nextId=0, queue=[], passed=0, seed=1;
const nodes = new Map();
function node(){return {
  classList:{add(){},remove(){}},style:{},dataset:{},children:[],disabled:false,
  getContext:()=>({}),addEventListener(){},querySelectorAll:()=>[],
  appendChild(n){this.children.push(n);},
  set innerHTML(v){this.children=[];this.html=v;},get innerHTML(){return this.html||'';}
};}
const ctx={
  document:{getElementById:id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);},createElement:node},
  location:{search:'',reload(){}},performance:{now:()=>clock},addEventListener(){},
  setInterval(){},requestAnimationFrame(){},
  setTimeout(fn,ms=0){const id=++nextId;queue.push({fn,at:clock+ms,id});return id;},
  clearTimeout(id){queue=queue.filter(t=>t.id!==id);},
  Math:Object.assign(Object.create(Math),{random:()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}})
};
ctx.window=ctx; vm.createContext(ctx);
const expose=`
renderAll=fitCanvas=hint=burst=()=>{};
globalThis.rules={start:()=>{G=newGame(1,0);_forceDie=0;},generated:(s,t)=>{G=newGame(s,t);_forceDie=0;},board:makeBoard,state:()=>G,roll,spawn,pick:pickPiece,next:nextTurn,
  end:endPhase,resolve:resolveLanding,shift:shiftPiece,home:sendHome,
  takeoff,draw:drawReactionCard,apply:applyCard,targets:cardTargets,
  force:v=>{_forceDie=v;},cards:REACTION_CARDS,get starts(){return G.families.map(f=>f.startIdx);}};
`;
assert(source.includes('\nboot();'));
vm.runInContext(source.replace('\nboot();','\n'+expose+'\nboot();'),ctx);
const r=ctx.rules, g=()=>r.state(), piece=(fi=0,pi=0)=>g().families[fi].pieces[pi];
// The historical rule scenarios use specific landing squares (e.g. tile 51 boosts
// across the finish). Fix their board only; the full games below use real generated boards.
function fixture(){
  r.generated(1,0);
  const starts=[2,3,5,8];
  g().families.forEach((f,i)=>{f.startIdx=starts[i];});
  g().board={...g().board,starts,cells:g().board.cells.map((c,i)=>({...c,kind:
    [10,21,29,35,43,51].includes(i)?'catalyst':[7,13,20,26,33,39,45,50].includes(i)?'reaction':
    [5,16,24,31,38,47].includes(i)?'decay':[1,9,17].includes(i)?'noble':'plain'}))};
}
r.start=fixture;
function flush(){
  let n=0;
  while(queue.length){
    assert(++n<200,'timer chain did not settle');
    queue.sort((a,b)=>a.at-b.at||a.id-b.id);
    const t=queue.shift();clock=t.at;t.fn();
  }
}
function put(fi,pi,steps){
  r.takeoff(fi,pi);
  Object.assign(piece(fi,pi),{steps,pos:((r.starts[fi]+steps)%52+52)%52});
  return piece(fi,pi);
}
function roll(v){r.force(v);r.roll();}
function move(v,pi=0){roll(v);r.pick(pi);flush();}
function card(act,target,fi=g().turn,pi=0){
  g().phase='moving';
  r.draw(fi,pi,r.cards.find(c=>c.act===act));
  const c=g().card;c.target=target||null;
  r.apply(c);flush();return c;
}
function test(name,fn){queue=[];clock=0;r.start();fn();passed++;console.log('PASS '+name);}

test('the first piece finishing returns control to the next family',()=>{
  put(0,0,51);move(1);
  assert(piece().done);assert.equal(piece().pos,-1);
  assert.equal(g().turn,1);assert.equal(g().phase,'roll');
  roll(6);r.spawn();flush();assert.equal(g().phase,'roll');assert(!piece(1).base);
});
test('each family needs a full lap from its own starting tile',()=>{
  for(let fi=0;fi<4;fi++){
    r.start();g().turn=fi;const p=put(fi,0,49);
    move(1);assert(!p.done);assert.equal(p.steps,50);
    g().turn=fi;move(2);assert(p.done);assert.equal(g().phase,'roll');
  }
});
test('crossing the board zero is not an early finish',()=>{
  const p=put(0,0,48);move(2);assert(!p.done);assert.equal(p.pos,0);assert.equal(p.steps,50);
});
test('retreat across the starting tile does not grant a lap',()=>{
  const p=put(0,0,0);r.shift(0,0,-3);
  assert.equal(p.steps,-3);assert.equal(p.pos,51);move(1);
  assert(!p.done);assert.equal(p.steps,-2);
});
test('the final piece finishes the game once and shows a usable replay button',()=>{
  g().families[0].pieces.slice(1).forEach(p=>Object.assign(p,{base:false,done:true}));
  put(0,0,51);move(1);
  assert.equal(g().phase,'over');assert.equal(g().winner,0);
  assert.equal(nodes.get('cTitle').textContent,'碱金属 胜利');
  assert.equal(nodes.get('cOk').disabled,false);
  const state=JSON.stringify(g());r.next();r.end();r.roll();assert.equal(JSON.stringify(g()),state);
});
test('a catalyst can finish a lap without leaving the game moving',()=>{
  put(0,0,48);move(1);assert(piece().done);assert.equal(g().phase,'roll');assert.equal(g().turn,1);
});
test('a six that finishes a piece keeps the same player rolling',()=>{
  put(0,0,50);move(6);assert(piece().done);assert.equal(g().turn,0);assert.equal(g().phase,'roll');
});
test('six allows a repeat, three sixes return the most recently launched piece',()=>{
  roll(6);r.spawn(3);flush();assert.equal(g().turn,0);assert.equal(g().consec6,1);
  roll(6);r.spawn(0);flush();assert.equal(g().consec6,2);
  roll(6);flush();assert(piece(0,0).base);assert(!piece(0,3).base);
  assert.equal(g().turn,1);assert.equal(g().consec6,0);
});
test('a non-six resets the consecutive six counter',()=>{
  roll(6);r.spawn();flush();move(1);assert.equal(g().turn,1);assert.equal(g().consec6,0);
});
test('third empty-base turn guarantees a six, including after one piece finished',()=>{
  Object.assign(piece(0,0),{base:false,done:true});
  for(let i=0;i<2;i++){g().turn=0;roll(1);assert.equal(g().turn,1);}
  g().turn=0;roll(1);assert.equal(g().dice,6);assert.equal(g().phase,'select');
  r.spawn(1);flush();assert(!piece(0,1).base);
});
test('actions ignore repeated clicks while moving or before rolling',()=>{
  r.spawn();r.pick(0);assert(piece().base);
  roll(6);r.spawn();const state=JSON.stringify(g());
  r.spawn(1);r.pick(0);r.roll();assert.equal(JSON.stringify(g()),state);flush();
});
test('frozen families cannot roll while their skip timer is pending',()=>{
  g().frozen[1]=true;g().frozen[2]=true;r.next();assert.equal(g().phase,'moving');
  roll(6);assert.equal(g().dice,0);assert(piece(1).base);
  flush();assert.equal(g().turn,3);assert.equal(g().phase,'roll');assert(!g().frozen.some(Boolean));
});
test('a restarted game ignores previous movement and skip callbacks',()=>{
  put(0,0,20);roll(1);r.pick(0);r.start();flush();
  assert.equal(g().turn,0);assert.equal(g().phase,'roll');assert(piece().base);
  g().frozen[1]=true;r.next();r.start();flush();assert.equal(g().turn,0);
});
test('the turn token invalidates callbacks even if the player index comes around again',()=>{
  put(0,0,18);roll(1);r.pick(0);for(let i=0;i<4;i++)r.next();
  flush();assert.equal(g().turn,0);assert.equal(g().phase,'roll');assert.equal(g().card,null);
});
test('all weaker enemy occupants are captured together',()=>{
  const p=put(0,0,1),a=put(1,0,0),b=put(1,1,0);
  p.react=1;a.react=.2;b.react=.3;g().phase='moving';r.resolve(0,0,false);
  assert(a.base && b.base);assert(!p.base);
});
test('a stronger occupant blocks the move regardless of occupant order',()=>{
  const p=put(1,0,0),strong=put(0,0,1),weak=put(0,1,1);
  p.react=.5;strong.react=1;weak.react=.1;g().turn=1;g().phase='moving';r.resolve(1,0,false);
  assert(!strong.base && !weak.base);assert.equal(p.pos,2);assert.equal(p.steps,-1);
});
test('noble tiles protect all occupants',()=>{
  const p=put(0,0,7),q=put(1,0,6);p.react=1;q.react=0;
  g().phase='moving';r.resolve(0,0,false);assert(!p.base && !q.base);assert.equal(p.pos,9);
});
test('a bounce does not trigger the event on the tile it left',()=>{
  g().turn=1;const a=put(1,0,6),b=put(0,0,8);a.react=.1;b.react=1;
  move(1);assert.equal(a.pos,9);assert.equal(a.steps,6);assert.equal(g().card,null);
});
test('decay settles collisions at the actual retreat destination',()=>{
  const p=put(0,0,2),q=put(1,0,-1);p.react=1;q.react=.1;
  move(1);assert.equal(p.pos,2);assert(q.base);assert.equal(g().phase,'roll');
});
test('catalyst extra moves do not cascade into another event',()=>{
  put(0,0,40);move(1); // tile 43 -> 46, exactly one catalyst effect
  assert.equal(piece().pos,46);assert.equal(piece().steps,44);assert.equal(g().phase,'roll');
});
test('reaction cards require a selected legal target and can only be consumed once',()=>{
  put(0,0,18);put(1,0,5);g().phase='moving';r.draw(0,0,r.cards.find(c=>c.act==='sendHome'));
  const c=g().card;r.apply(c);assert.equal(g().phase,'card');assert(!piece(1).base);
  c.target={fi:0,pi:0};r.apply(c);assert.equal(g().phase,'card');
  c.target={fi:1,pi:0};r.apply(c);assert(piece(1).base);
  const state=JSON.stringify(g());r.apply(c);assert.equal(JSON.stringify(g()),state);
});
test('cards without an eligible target skip cleanly',()=>{
  put(0,0,18);card('sendHome');assert.equal(g().phase,'roll');assert.equal(g().turn,1);
  r.start();put(0,0,18);card('ionBond');assert(!piece().base);
});
test('advance and catalyst cards can complete a lap, including another own piece',()=>{
  put(0,0,18);put(0,1,50);card('advance3',{fi:0,pi:1});
  assert(piece(0,1).done);assert.equal(g().phase,'roll');assert.equal(g().turn,1);
  r.start();put(0,0,49);card('toCatalyst',{fi:0,pi:0});assert(piece().done);assert.equal(g().phase,'roll');
});
test('card movement settles collisions without chaining tile events',()=>{
  const p=put(0,0,2),q=put(1,0,4);p.react=1;q.react=.1;
  card('advance3',{fi:0,pi:0});assert(q.base);assert.equal(p.pos,7);assert.equal(g().phase,'roll');
});
test('neutralization deducts progress without reviving finished pieces',()=>{
  const p=put(0,0,0),q=put(1,0,0);Object.assign(piece(0,1),{done:true,base:false,steps:52});
  card('allBack1');assert.equal(p.steps,-1);assert.equal(q.steps,-1);assert(piece(0,1).done);
});
test('sending a piece home resets its route before relaunch',()=>{
  put(0,0,18);put(1,0,50);card('sendHome',{fi:1,pi:0});assert.equal(piece(1).steps,0);
  roll(6);r.spawn();flush();assert.equal(piece(1).steps,0);assert.equal(piece(1).pos,3);
});
test('a free takeoff starts at zero and resolves a starting-tile collision',()=>{
  put(0,0,18);const q=put(1,0,-1);q.react=.01;
  card('freeTakeoff');assert(!piece(0,1).base);assert.equal(piece(0,1).steps,0);assert(q.base);
});
test('explosion selects progress rather than absolute board index',()=>{
  put(0,0,40);put(0,1,50);card('allSendOne');assert(piece(0,1).base);assert(!piece().base);
});
test('pull-back uses backward ring distance and cannot accidentally finish a lap',()=>{
  put(0,0,0);const q=put(1,0,48);
  card('pullBack',{fi:1,pi:0});assert.equal(q.pos,1);assert.equal(q.steps,-2);assert(!q.done);
});
test('extra roll and freeze cards settle their turn consistently',()=>{
  put(0,0,18);card('extraRoll');assert.equal(g().turn,0);assert.equal(g().phase,'roll');assert(!g().extraRoll);
  card('freeze');assert.equal(g().turn,2);assert.equal(g().phase,'roll');
});
test('covalent bonds stack pieces and move and finish them together',()=>{
  put(0,0,48);put(0,1,10);card('formBond',{fi:0,pi:1});
  assert.equal(piece().pos,piece(0,1).pos);assert.equal(piece(0,1).steps,48);
  g().turn=0;move(4,1);assert(piece().done && piece(0,1).done);assert.equal(g().phase,'roll');
});
test('a captured bonded piece detaches and cannot drag a relaunched piece',()=>{
  put(0,0,10);put(0,1,5);card('formBond',{fi:0,pi:1});r.home(0,0);
  assert.equal(piece(0,1).bonded,null);r.takeoff(0,0);r.shift(0,1,2);
  assert.equal(piece().steps,0);assert.equal(piece(0,1).steps,12);
});
test('a new bond cannot collide with the identifier of an old three-piece bond',()=>{
  put(0,0,10);put(0,1,5);put(0,2,6);put(0,3,7);
  card('formBond',{fi:0,pi:1});g().turn=0;card('formBond',{fi:0,pi:2});
  const old=piece(0,1).bonded;r.home(0,0);r.takeoff(0,0);g().turn=0;
  card('formBond',{fi:0,pi:3});assert.notEqual(piece().bonded,old);
  r.shift(0,0,2);assert.equal(piece(0,1).steps,10);assert.equal(piece(0,2).steps,10);
});
test('a bonded group is blocked if any member is weaker than an occupant',()=>{
  const p=put(0,0,10),q=put(0,1,5);card('formBond',{fi:0,pi:1});
  const enemy=put(1,0,9);p.react=1;q.react=.1;enemy.react=.5;
  g().turn=0;g().phase='moving';r.resolve(0,0,false);
  assert.equal(p.steps,9);assert.equal(q.steps,9);assert(!enemy.base);
});

function invariant(){
  assert(['roll','card','over'].includes(g().phase),'an action failed to settle: '+g().phase);
  for(let fi=0;fi<4;fi++)for(const p of g().families[fi].pieces){
    assert(Number.isInteger(p.steps));
    if(p.base){assert(!p.done);assert.equal(p.pos,-1);assert.equal(p.steps,0);assert.equal(p.bonded,null);}
    else if(p.done){assert(p.steps>=52);assert.equal(p.pos,-1);assert.equal(p.bonded,null);}
    else {assert(p.steps<52);assert.equal(p.pos,((r.starts[fi]+p.steps)%52+52)%52);}
    if(p.bonded!==null){
      const mates=g().families[fi].pieces.filter(q=>q.bonded===p.bonded);
      assert(mates.length>=2);assert(mates.every(q=>q.pos===p.pos && q.steps===p.steps));
    }
  }
}
let totalActions=0, wins=0;
const seenCards=new Set();
for(let run=1;run<=40;run++){
  queue=[];seed=run;r.generated(run,run%4);
  for(let action=0;action<6000 && g().phase!=='over';action++){
    invariant();
    if(g().phase==='card'){
      seenCards.add(g().card.act);
      const options=r.targets(g().card);
      g().card.target=options[Math.floor(ctx.Math.random()*options.length)]||null;r.apply(g().card);
    }else{
      r.roll();
      if(g().phase==='select'){
        const f=g().families[g().turn];
        const options=f.pieces.map((p,pi)=>({p,pi})).filter(o=>!o.p.done && (!o.p.base || g().dice===6));
        const t=options[Math.floor(ctx.Math.random()*options.length)];
        if(t.p.base)r.spawn(t.pi);else r.pick(t.pi);
      }
    }
    flush();invariant();totalActions++;
  }
  assert.equal(g().phase,'over','full game failed to finish, seed '+run);wins++;
}
assert.equal(seenCards.size,r.cards.length,'the full games must cover every reaction card');
console.log(`${passed} regression tests passed; ${wins} complete seeded games, ${totalActions} actions with state invariants; all ${seenCards.size} cards covered.`);
