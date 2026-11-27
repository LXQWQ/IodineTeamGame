// Run: node deploy/public/games/chem-territory/_rules_test.cjs
// Executes the shipped rules; only DOM/audio/animation adapters are replaced.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');
const source=html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
new vm.Script(source);
const store=new Map();
const dummy={getContext:()=>({}),addEventListener(){},replaceChildren(){},classList:{add(){},remove(){}},style:{}};
const context={
    document:{querySelector:()=>dummy},location:{search:''},performance:{now:()=>0},
    setTimeout:()=>1,clearTimeout(){},addEventListener(){},
    localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
};
context.window=context;
vm.createContext(context);
const expose=`
buildRoster=renderAll=renderHud=sfx=addLog=toast=pushFx=()=>{};
finish=(w,why)=>{G.over=true;G.winner=w;G.reason=why;};
globalThis.rules={
    start:(mode='acid-base')=>newGame(mode,false,'hard',false,1),
    state:()=>G,hex:getHex,modes:MODES,
    deploy:(c,r,i,pid=G.cur)=>deploy(getHex(c,r),i,pid),
    undo:undoDeploy,end:()=>endDeploy(true),save:saveGame,load:loadSave,resume:resumeGame,
    income,checkWin,previewDeployment,aiScore,aiIntent,aiPlayFor,chemistryNote,
    assimilate:resolveAssimilation,influence:resolveInfluence,react:resolveReactions,
    neighbors,ui:UI,sim:v=>{SIM.on=v;},
};
`;
assert(source.includes('\nboot();'));
vm.runInContext(source.replace('\nboot();','\n'+expose),context);
const r=context.rules;
let passed=0;
function test(name,fn){r.start();fn();passed++;console.log('PASS '+name);}
const army=(pid,abi,atk=2,def=2.5,power=1)=>({player:pid,id:abi,name:abi,formula:abi,abi,atk,def,power});
function clear(){
    for(const row of r.state().hexes)for(const h of row)Object.assign(h,{owner:0,unit:null,ph:7,potential:0,wildElement:null,press:{1:0,2:0}});
    r.hex(2,2).owner=1;r.hex(8,8).owner=2;
}
function index(ability,pid=1){return r.modes[r.state().mode].sides[pid-1].units.findIndex(u=>u.ability===ability);}
function card(ability,pid=1){return r.modes[r.state().mode].sides[pid-1].units[index(ability,pid)];}
function serialized(){return JSON.stringify(r.state());}

test('each mode has one resource unit per faction',()=>{
    for(const m of Object.values(r.modes))for(const side of m.sides){
        assert.equal(side.units.length,10);assert.equal(side.units.filter(u=>u.ability==='harvest').length,1);
    }
});
test('core rejects a second deployment in round one',()=>{
    assert(r.deploy(2,2,index('expand')));const before=serialized();
    assert.equal(r.deploy(3,2,index('expand')),false);assert.equal(serialized(),before);
});
test('core rejects another faction and non-deployment phases',()=>{
    assert.equal(r.deploy(8,8,index('expand',2),2),false);
    r.state().phase='reaction';assert.equal(r.deploy(2,2,index('expand')),false);
});
test('resume preserves exhausted deployment budget and the board',()=>{
    r.state().turn=2;r.deploy(2,2,index('expand'));r.deploy(3,2,index('expand'));
    const saved=r.load(),board=JSON.stringify(saved.hexes),resources=saved.players[0].res;
    r.resume(saved);assert.equal(r.state().deployed,2);
    assert.equal(JSON.stringify(r.state().hexes),board);assert.equal(r.state().players[0].res,resources);
    assert.equal(r.deploy(2,1,index('expand')),false);
});
test('thirty full rounds give exactly thirty actions to each side',()=>{
    const actions=[0,0];while(!r.state().over){actions[r.state().cur-1]++;r.end();assert(actions[0]+actions[1]<=60);}
    assert.deepEqual(actions,[30,30]);assert.equal(r.state().turn,30);
});
test('the first player cannot force a territory tiebreak in round thirty',()=>{
    r.state().turn=30;r.end();assert.equal(r.state().over,false);assert.equal(r.state().cur,2);
    r.end();assert.equal(r.state().over,true);
});
test('both factions start their first action with fifty resources',()=>{
    assert.equal(r.state().players[0].res,50);r.end();assert.equal(r.state().players[1].res,50);
});
test('later rounds still receive the ordinary supply',()=>{
    r.end();r.end();assert.equal(r.state().turn,2);assert(r.state().players[0].res>50);
});
test('a resource unit adds two net supply on fixed ordinary land in all modes',()=>{
    for(const mode of Object.keys(r.modes)){
        r.start(mode);const h=r.hex(3,2),base=r.income(1).total;
        h.unit=army(1,'harvest',1.2,1.6);assert.equal(r.income(1).total-base,2);
    }
});
test('capital supply is not increased by parking a resource unit there',()=>{
    const base=r.income(1).total;r.hex(2,2).unit=army(1,'harvest',1.2,1.6);
    assert.equal(r.income(1).total-base,-1);
});
test('resource cap is enforced by the deployment core',()=>{
    r.state().turn=2;r.state().players[0].res=100;
    for(const [c,row]of[[1,1],[1,2],[1,3],[1,4]]){const h=r.hex(c,row);h.owner=1;h.unit=army(1,'harvest');}
    assert.equal(r.deploy(2,2,index('harvest')),false);
});
test('five-tier corrode really assimilates six neighboring cells',()=>{
    clear();const h=r.hex(5,5);h.owner=1;h.unit=army(1,'corrode',6.6,5.4,5);
    assert.equal(r.assimilate(),6);
});
test('corrode collateral cannot capture an adjacent capital',()=>{
    clear();const a=r.hex(7,7),b=r.hex(8,7),cap=r.hex(8,8);
    a.owner=1;a.unit=army(1,'corrode',6.6,5.4,5);b.owner=2;b.unit=army(2,'expand');
    for(const n of r.neighbors(b.col,b.row)){const h=r.hex(n.col,n.row);if(!h.cap && h!==a)h.owner=1;}
    r.react();assert.equal(b.owner,1);assert.equal(cap.owner,2);assert.equal(r.checkWin(),null);
});
test('an empty capital requires all eight siege pressure points',()=>{
    clear();const cap=r.hex(8,8),a=r.hex(8,7);a.owner=1;a.unit=army(1,'corrode',6.6,5.4,5);
    for(const n of r.neighbors(a.col,a.row)){const h=r.hex(n.col,n.row);if(!h.cap)h.owner=1;}
    for(let step=0;step<7;step++){r.influence();assert.equal(cap.owner,2);}
    r.influence();assert.equal(cap.owner,1);
});
test('a direct capital victory names the actual mode faction',()=>{
    r.start('electrochem');r.hex(8,8).owner=1;assert(r.checkWin().why.includes('阴极'));
});
test('simultaneous capital losses produce a draw',()=>{
    r.hex(2,2).owner=2;r.hex(8,8).owner=1;assert.equal(r.checkWin().w,0);
});
test('previews leave all state and future random outcomes unchanged',()=>{
    r.start('element');r.state().rng=12345;r.hex(3,2).wildElement='Na';const before=serialized();
    for(let n=0;n<10;n++)assert(r.previewDeployment(r.hex(3,2),card('expand'),1));
    assert.equal(serialized(),before);
});
test('preview income and environment agree with the actual deployment',()=>{
    r.start('element');r.state().rng=12345;r.hex(3,2).wildElement='Na';
    const before=r.income(1).total,p=r.previewDeployment(r.hex(3,2),card('expand'),1);
    assert(r.deploy(3,2,index('expand')));assert.equal(r.income(1).total-before,p.incomeDelta);
    assert.equal(r.modes.element.envText(r.hex(3,2)),p.env);
});
test('preview and AI both account for enemy pierce',()=>{
    clear();r.state().turn=2;r.state().players[0].res=100;
    const a=r.hex(5,5),b=r.hex(6,5);a.owner=1;a.ph=3;b.owner=2;b.ph=11;b.unit=army(2,'pierce',7,2.4,4);
    const before=serialized(),u=card('home'),p=r.previewDeployment(a,u,1);
    assert.equal(p.duels[0].killB,true);const risky=r.aiScore(a,u,1,r.aiIntent(1));
    assert.equal(serialized(),before);b.unit.abi='expand';
    const safe=r.aiScore(a,u,1,r.aiIntent(1));assert(safe>risky+5);
});
test('undo restores the logical random stream as well as the board',()=>{
    r.start('element');r.state().rng=12345;const board=JSON.stringify(r.state().hexes),rng=r.state().rng;
    r.deploy(3,2,index('expand'));r.undo();
    assert.equal(JSON.stringify(r.state().hexes),board);assert.equal(r.state().rng,rng);
});
test('resuming a handoff advances once without replaying settlement',()=>{
    r.state().pass=true;r.end();const saved=r.load();assert.equal(saved.phase,'end');
    const board=JSON.stringify(saved.hexes);r.resume(saved);assert.equal(r.state().cur,2);
    assert.equal(r.state().phase,'deploy');assert.equal(JSON.stringify(r.state().hexes),board);
});
test('invalid save mode and truncated board are rejected',()=>{
    r.save();const saved=r.load();store.set('ct.save.v2',JSON.stringify({...saved,mode:'missing'}));assert.equal(r.load(),null);
    store.set('ct.save.v2',JSON.stringify({...saved,hexes:[]}));assert.equal(r.load(),null);
});
test('chemical notes match only the documented material pair',()=>{
    assert(r.chemistryNote({id:'HCl'},{id:'NaOH'}).includes('NaCl'));
    assert.equal(r.chemistryNote({id:'HCl'},{id:'KOH'}),'');
});
test('seeded hard AI games terminate legally in every mode',()=>{
    r.sim(true);
    for(const mode of Object.keys(r.modes)){
        r.start(mode);r.state().rng=20261127;
        while(!r.state().over){
            const pid=r.state().cur;r.aiPlayFor(pid,'hard');
            assert(r.state().deployed<=(r.state().turn===1?1:2));
            assert(r.state().players[pid-1].res>=0);r.end();assert(r.state().turn<=30);
        }
    }
    r.sim(false);
});
console.log(`${passed} rule regression tests passed; embedded JavaScript syntax valid.`);
