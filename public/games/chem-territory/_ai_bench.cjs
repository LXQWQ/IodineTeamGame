// Run: node deploy/public/games/chem-territory/_ai_bench.cjs [seed-pairs-per-mode=8]
// Same initial board, swapped seats. Both policies use identical shipped rules.
const assert=require('node:assert/strict');
const {performance}=require('node:perf_hooks');
const {harness}=require('./_ai_test.cjs');
const r=harness(),pairs=Number(process.argv[2]||8),report=[];
assert(Number.isInteger(pairs) && pairs>=1 && pairs<=100);
r.sim(true);
for(const mode of Object.keys(r.modes)){
    const result={mode,games:pairs*2,newWins:0,oldWins:0,draws:0,newFirstWins:0,newSecondWins:0,
        turns:[],newMs:[],oldMs:[],reasons:{}};
    for(let seed=1;seed<=pairs;seed++){
        r.start(mode,20261128+seed);
        const initial=JSON.stringify(r.state());
        for(const newSide of [1,2]){
            r.restore(JSON.parse(initial));
            while(!r.state().over){
                const s=r.state(),pid=s.cur,t=performance.now();
                if(pid===newSide){r.play(pid,'hard');result.newMs.push(performance.now()-t);}
                else{r.greedy(pid,'hard');result.oldMs.push(performance.now()-t);}
                assert(s.deployed<=(s.turn===1?1:2));assert(s.players[pid-1].res>=0);
                r.end();assert(r.state().turn<=30);
            }
            const s=r.state();
            if(s.winner===newSide){result.newWins++;if(newSide===1)result.newFirstWins++;else result.newSecondWins++;}
            else if(!s.winner)result.draws++;else result.oldWins++;
            result.turns.push(s.turn);result.reasons[s.reason]=(result.reasons[s.reason]||0)+1;
            console.log(JSON.stringify({mode,seed,newSide,winner:s.winner,turn:s.turn,reason:s.reason}));
        }
    }
    const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
    const percentile=(a,q)=>[...a].sort((x,y)=>x-y)[Math.floor((a.length-1)*q)];
    report.push({...result,newMs:undefined,oldMs:undefined,turns:undefined,
        meanTurns:mean(result.turns),newMeanMs:mean(result.newMs),newP95Ms:percentile(result.newMs,.95),newMaxMs:Math.max(...result.newMs),oldMeanMs:mean(result.oldMs)});
    console.log('MODE_RESULT '+JSON.stringify(report.at(-1)));
}
console.log('BENCHMARK '+JSON.stringify(report));
