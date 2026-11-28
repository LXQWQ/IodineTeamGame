// Run: node deploy/public/games/chem-territory/_ai_test.cjs
// Exercise the shipped search and settlement; replace only browser adapters.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const {performance}=require('node:perf_hooks');

function harness(){
    const source=fs.readFileSync(path.join(__dirname,'index.html'),'utf8').match(/<script>\s*([\s\S]*?)<\/script>/)[1];
    new vm.Script(source);
    let seed=1, clock=0, next=0;
    const timers=new Map(),store=new Map(),nodes=new Map();
    function node(){return {children:[],style:{},classList:{add(){},remove(){}},
        getContext:()=>({}),addEventListener(){},replaceChildren(){this.children=[];},
        appendChild(n){this.children.push(n);},removeChild(n){this.children.splice(this.children.indexOf(n),1);},
        get firstChild(){return this.children[0];},set innerHTML(v){this.children=[];},querySelectorAll:()=>[]};}
    const context={document:{querySelector:id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);},createElement:node},
        location:{search:''},performance,addEventListener(){},
        setTimeout(fn,ms=0){const id=++next;timers.set(id,{fn,at:clock+ms});return id;},clearTimeout:id=>timers.delete(id),
        localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
        Math:Object.assign(Object.create(Math),{random:()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}})};
    context.window=context;vm.createContext(context);
    const expose=`
buildRoster=renderAll=renderHud=sfx=toast=()=>{};
globalThis.rules={
 start:(mode='acid-base')=>newGame(mode,false,'hard',false,1),
 state:()=>G,restore:s=>{G=s;},hex:getHex,modes:MODES,ui:UI,capHex,
 sim:v=>{SIM.on=v;},simValue:()=>SIM.on,
 deploy:(c,r,i,pid=G.cur)=>deploy(getHex(c,r),i,pid,true),end:()=>endDeploy(true),
 plan:(state=G,diff='hard')=>{const gen=aiSearch(aiClone(state),diff);let step;do{step=gen.next();}while(!step.done);return step.value;},
 search:aiSearch,clone:aiClone,sandbox:aiSandbox,apply:aiApply,advance:aiAdvance,
 seed:aiPublicSeed,evaluate:pid=>aiEvaluate(pid),candidates:aiCandidates,commit:aiCommit,
 play:aiPlayFor,greedy:aiGreedyPlayFor,settle:settleBoard,neighbors,territory,income,
 aiTurn,clearTimers:clearGameTimers,job:()=>aiJob,last:()=>aiLastSearch,
};
`;
    vm.runInContext(source.replace('\nboot();','\n'+expose),context);
    const r=context.rules;
    const start=r.start;
    r.start=(mode='acid-base',s=1)=>{seed=s;start(mode,s);};
    r.store=store;
    r.flush=()=>{
        let count=0;
        while(timers.size){assert(++count<20000,'timer chain did not stop');
            const [id,t]=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];timers.delete(id);clock=t.at;t.fn();}
    };
    return r;
}
module.exports={harness};
if(require.main!==module) return;
const r=harness(),g=()=>r.state();
let passed=0;
function test(name,fn){r.start();fn();passed++;console.log('PASS '+name);}
function clear(){
    for(const row of g().hexes)for(const h of row)Object.assign(h,{owner:0,unit:null,ph:7,potential:0,wildElement:null,press:{1:0,2:0}});
    r.capHex(1).owner=1;r.capHex(2).owner=2;
    g().turn=2;g().players.forEach(p=>p.res=50);
}
function army(pid,atk=3,def=3,abi='expand',power=1){return {id:'fixture',name:'fixture',formula:'T',player:pid,atk,def,abi,power};}
const plain=x=>JSON.parse(JSON.stringify(x));
function comparable(s){return plain({mode:s.mode,hexes:s.hexes,players:s.players,rng:s.rng,turn:s.turn,cur:s.cur,
    deployed:s.deployed,phase:s.phase,over:s.over,winner:s.winner,reason:s.reason,firstBlood:s.firstBlood});}

test('every search yield restores live state, identities, UI, save and RNG',()=>{
    g().rng=12345;r.ui.shake=3;r.ui.fx=[{kind:'fixture'}];r.ui.sel=2;
    const before=JSON.stringify(g()),ui=JSON.stringify(r.ui),saved=JSON.stringify([...r.store]);
    const live=g(),h=r.hex(2,2),player=g().players[0];
    const gen=r.search(r.clone(g()),'hard');let step,n=0;
    do{
        step=gen.next();n++;
        assert.equal(g(),live);assert.equal(r.hex(2,2),h);assert.equal(g().players[0],player);
        assert.equal(JSON.stringify(g()),before);assert.equal(JSON.stringify(r.ui),ui);
        assert.equal(JSON.stringify([...r.store]),saved);assert.equal(r.simValue(),false);
    }while(!step.done);
    assert(n>10);assert(step.value.replies>0);assert(step.value.nodes>20);
});
test('search cannot peek at the future game RNG',()=>{
    r.start('element',42);r.hex(3,2).wildElement='F';r.hex(2,2).wildElement='Na';
    g().rng=111;const candidates=r.candidates(g(),20),a=r.plan();
    g().rng=99999;const otherCandidates=r.candidates(g(),20),b=r.plan();
    assert.deepEqual(plain(candidates),plain(otherCandidates));
    assert.deepEqual(plain(a.actions),plain(b.actions));assert.equal(a.score,b.score);
    assert.equal(g().rng,99999);
});
test('sandbox restoration also holds if rule evaluation throws',()=>{
    const live=g(),before=JSON.stringify(g());r.ui.shake=2;
    assert.throws(()=>r.sandbox(g(),()=>{g().players[0].res=0;r.ui.shake=9;throw Error('probe');}),/probe/);
    assert.equal(g(),live);assert.equal(JSON.stringify(g()),before);assert.equal(r.ui.shake,2);assert(!r.simValue());
});
test('whole-turn simulation equals the actual rule pipeline in all modes',()=>{
    for(const mode of Object.keys(r.modes)){
        r.start(mode,91);g().turn=4;g().rng=456789;g().players[0].res=80;
        const plan=r.plan(g(),'medium');
        const expected=r.apply(g(),plan.actions,true,g().rng);
        r.commit(plan.actions,g().cur);r.end();
        assert.deepEqual(comparable(g()),comparable(expected));
    }
});
test('search supports partially spent turns and rejects the wrong faction',()=>{
    g().turn=2;assert(r.deploy(3,2,0));
    const before=JSON.stringify(g());assert.deepEqual(plain(r.play(2,'hard')),[]);assert.equal(JSON.stringify(g()),before);
    const plan=r.plan();assert(plan.actions.length<=1);r.commit(plan.actions,1);assert(g().deployed<=2);
});
test('an imminent siege loss is defended before expansion',()=>{
    clear();g().players[0].res=50;
    const cap=r.capHex(1);cap.press[2]=10;
    for(const enemy of [r.hex(3,2),r.hex(2,1)]){
        enemy.owner=2;enemy.unit=army(2,6.6,5.4,'corrode',5);
        for(const n of r.neighbors(enemy.col,enemy.row)){const h=r.hex(n.col,n.row);if(h!==cap)h.owner=2;}
    }
    const plan=r.plan(),after=r.apply(g(),plan.actions,true,17);
    assert.equal(after.hexes[2][2].owner,1);assert(!after.over || after.winner!==2);
    assert(plan.actions.some(a=>a.c===2 && a.r===2));
});
test('a guaranteed capital capture takes precedence over resources and unit score',()=>{
    clear();const cap=r.capHex(2);cap.press[1]=10;
    const h=r.hex(cap.col-1,cap.row);h.owner=1;h.unit=army(1,6,8,'corrode',5);
    for(const n of r.neighbors(h.col,h.row)){const x=r.hex(n.col,n.row);if(x!==cap)x.owner=1;}
    const plan=r.plan(),after=r.apply(g(),plan.actions,true,3);
    assert(after.over);assert.equal(after.winner,1);
});
test('joint planning can use two cheap flankers to break an otherwise stable wall',()=>{
    clear();g().players[0].res=20;
    const attacker=r.hex(5,5),target=r.hex(6,5);attacker.owner=1;attacker.unit=army(1,3,20);
    target.owner=2;target.unit=army(2,0,3.5,'buffer');
    for(const [c,row] of [[6,4],[6,6]])r.hex(c,row).owner=1;
    const owned=g().hexes.flat().filter(h=>h.owner===1);
    for(const h of owned)for(const n of r.neighbors(h.col,h.row)){const x=r.hex(n.col,n.row);if(!x.owner)x.owner=2;}
    const plan=r.plan();assert.equal(plan.actions.length,2);
    const after=r.apply(g(),plan.actions,true,4);
    assert.equal(after.hexes[5][6].unit,null);assert.equal(after.hexes[5][6].owner,1);
});
test('late-game planning finds the territory win before the final settlement',()=>{
    clear();g().cur=2;g().turn=30;g().players[1].res=28;
    r.hex(2,1).owner=1;r.hex(3,2).owner=1;r.hex(3,1).owner=1;
    const plan=r.plan(),after=r.apply(g(),plan.actions,true,1);
    assert(after.over);assert.equal(after.winner,2);
});
test('a final-turn lead does not trigger pointless resource investments',()=>{
    clear();g().cur=2;g().turn=30;g().players[1].res=28;
    const cap=r.capHex(2);
    Object.assign(r.hex(cap.col,cap.row-1),{owner:2,ph:11});Object.assign(r.hex(cap.col-1,cap.row),{owner:2,ph:11});
    const plan=r.plan(),after=r.apply(g(),plan.actions,true,1);
    assert(after.over);assert.equal(after.winner,2);assert.equal(plan.actions.length,0);
});
test('position evaluation is antisymmetric and terminal wins dominate material',()=>{
    assert(Math.abs(r.evaluate(1)+r.evaluate(2))<1e-9);
    g().over=true;g().winner=1;assert.equal(r.evaluate(1),1000000);assert.equal(r.evaluate(2),-1000000);
    g().winner=0;assert.equal(r.evaluate(1),0);
});
test('saving resources and passing remains available when no unit is affordable',()=>{
    g().players[0].res=0;const plan=r.plan();assert.equal(plan.actions.length,0);assert(Number.isFinite(plan.score));
});
test('AI can use a free reserve without modifying the live reserve during search',()=>{
    g().turn=2;
    const player=g().players[0], unit=r.modes[g().mode].sides[0].units[0];
    player.res=0;player.reserve.push({id:unit.id,round:1});
    const before=JSON.stringify(g()), plan=r.plan();
    assert(plan.actions.some(a=>a.reserve===0));
    assert.equal(JSON.stringify(g()),before);
    const expected=r.apply(g(),plan.actions,false,g().rng);
    assert.equal(expected.players[0].reserve.length,0);assert.equal(player.reserve.length,1);
    r.commit(plan.actions,1);assert.equal(player.reserve.length,0);assert.equal(player.res,0);
});
test('clearing timers cancels an in-progress AI before it can deploy',()=>{
    g().vsAI=true;g().humanSide=2;r.aiTurn();assert(r.job());
    r.clearTimers();assert.equal(r.job(),null);const before=JSON.stringify(g());r.flush();assert.equal(JSON.stringify(g()),before);
});
test('asynchronous AI completes a legal turn with search diagnostics',()=>{
    g().vsAI=true;g().humanSide=2;r.aiTurn();r.flush();
    assert.equal(g().cur,2);assert.equal(g().phase,'deploy');assert(g().hexes.flat().some(h=>h.unit?.player===1));
    assert(r.last().nodes>0);assert(g().log.some(e=>e.m.includes('推演')));
});
console.log(`${passed} AI regressions passed.`);
