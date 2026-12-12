(function () {
  'use strict';
  var CFG = Object.freeze({ step: 1/60, effectMs: 2000, radius: .28, castPerAP: 26,
    minCast: 180, cooldownBase: 700, cooldownPerAP: 38, chantWord: 180, sealMs: 420,
    cone: Math.PI*2/3, lineWidth: .7 });
  var RT = {on:false,eng:null,ui:null,raf:0,time:0,now:0,casting:null,cd:{},keys:{},stick:{x:0,y:0},dir:0,
    states:new Map(),listeners:[],dom:null,errors:[],finished:false,worldScale:1,relSpeed:1,accumulator:0,effectClock:0,effectNow:0,manualPause:false};
  var CHANTS = [
    [/茈/,['九纲','偏光','乌与声明','表里之间']], [/苍/,['位相','黄昏','智慧之瞳']],
    [/赫/,['位相','波罗蜜','光之柱']], [/^解(?:·|$)/,['龙鳞','反发','成双之流星']],
    [/布瑠|魔虚罗/,['布瑠部','由良由良']]
  ];
  var MODES = {normal:{label:'普通',stage:0},chant:{label:'咏唱',stage:1},seal:{label:'结印',stage:1,seal:true},both:{label:'咏唱＋结印',stage:2,seal:true}};
  function clamp(v,a,b){return Math.max(a,Math.min(b,v));}
  function zone(u){return u.zone==='inner'?'inner':'outer';}
  function point(u){return {x:u.fx==null?u.gx:u.fx,z:u.fz==null?u.gy:u.fz};}
  function dist(a,b){if(!a||!b||zone(a)!==zone(b))return 999;var p=point(a),q=point(b),r=a.shell||b.shell?(RT.eng.shell&&RT.eng.shell.ballR||1.4):0;return Math.max(0,Math.hypot(p.x-q.x,p.z-q.z)-r);}
  function diff(a,b){return Math.atan2(Math.sin(a-b),Math.cos(a-b));}
  function player(){return RT.eng&&RT.eng.player;}
  function state(u){if(!RT.states.has(u))RT.states.set(u,{clock:0,ready:450,cast:null,decide:0,stunUntil:0,recoveryAt:RT.effectNow+1000});return RT.states.get(u);}
  function lockedTarget(){
    var t=RT.target,p=player();
    if(t&&(!aimTarget(t,p)||!RT.eng.units.includes(t))){
      RT.target=null;t=null;
    }
    const selected=RT.ui.selectedTargetIdx;
    if(selected!=null&&!aimTarget(RT.eng.units[selected],p)){RT.ui.selectedTargetIdx=null;RT.dirty=true;}
    return t;
  }
  function faceTarget(){
    var t=lockedTarget(),p=player();
    if(t&&!stopped(p)&&!blocked(p)){var a=point(p),b=point(t);RT.dir=Math.atan2(b.z-a.z,b.x-a.x);p.dir=RT.dir;}
  }
  function selectTarget(index){
    if(!RT.on)return false;
    var t=RT.eng.units[index],p=player();
    if(!aimTarget(t,p))return false;
    RT.target=RT.ui.selectedTargetIdx===index?null:t;RT.ui.selectedTargetIdx=RT.target?index:null;
    RT.dirty=true;faceTarget();paint();return true;
  }
  function aimTarget(t,p=player()){
    return !!(RT.on&&p?.alive&&t?.alive&&!t.hidden&&t!==p&&(t.side!==p.side||RT.friendlyFire&&!t.shell&&t.side===p.side)
      &&zone(t)===zone(p)&&(!RT.eng.cfg.chapter?.locked||RT.eng.cfg.chapter.visible(RT.eng,t)));
  }
  function setFriendlyFire(on){
    if(!RT.on)return false;
    RT.friendlyFire=!!on;
    lockedTarget();
    const b=document.getElementById('rtFriendlyFire');
    if(b){b.setAttribute('aria-pressed',String(RT.friendlyFire));b.textContent=RT.friendlyFire?'友伤：开':'友伤：关';}
    RT.dirty=true;paint();
    return RT.friendlyFire;
  }
  function correctDirection(){
    const p=player(),t=RT.eng.units[RT.ui.selectedTargetIdx];
    if(!aimTarget(t,p)){tip(RT.friendlyFire?'请先在侧栏选中同一战场的目标':'请先在敌方侧栏选中同一战场的目标');return;}
    if(stopped(p)||blocked(p)){tip('当前无法转向');return;}
    const a=point(p),b=point(t);
    RT.target=t;
    if(Math.hypot(b.x-a.x,b.z-a.z)>1e-6)p.dir=RT.dir=Math.atan2(b.z-a.z,b.x-a.x);
    paint();
  }
  function attackPreview(viewZone){
    const p=player();
    if(!RT.on||!RT.showRange||!p?.alive||zone(p)!==viewZone)return null;
    const sk=RT.casting?(RT.casting.sk||skill(RT.casting.id)):
      skill(RT.previewCard)||skill(RT.focusCard)||skill(RT.modeCard)||skill('basic');
    if(!sk||['domain','bfmove','filler'].includes(sk.special))return null;
    const g=geometry(sk);
    if(g.shape==='self'||!(g.max>g.min))return null;
    const grid=RT.eng.bfGrid(viewZone);
    if(!grid)return null;
    const selected=RT.eng.units[RT.ui.selectedTargetIdx];
    const hit=aimTarget(selected,p)&&attackHitSet(sk,p).includes(selected)?point(selected):null;
    return {...g,shape:expanded(sk,p)?'circle':g.shape,origin:point(p),dir:RT.dir,hit,
      cols:grid.cols,rows:grid.rows,casting:!!RT.casting};
  }
  function installAimControls(modal,pad,tools){
    const aim=document.createElement('button'),range=document.createElement('button'),friendly=document.createElement('button');
    aim.type=range.type='button';aim.id='rtCorrect';range.id='rtRange';
    aim.textContent='矫正方向';aim.title='原地转向侧栏选中的目标';
    range.textContent='攻击范围';range.title='显示普攻、指向的技能或当前施放技能的范围';
    range.setAttribute('aria-pressed','true');
    aim.onclick=correctDirection;
    range.onclick=()=>{RT.showRange=!RT.showRange;range.setAttribute('aria-pressed',String(RT.showRange));};
    friendly.type='button';friendly.id='rtFriendlyFire';friendly.textContent='友伤：关';friendly.setAttribute('aria-pressed','false');
    friendly.title='开启后可选中友方，范围攻击也可能命中友方';friendly.onclick=()=>setFriendlyFire(!RT.friendlyFire);
    tools.append(friendly);
    const row=document.createElement('div');row.id='rtAimTools';row.append(aim,range);pad.appendChild(row);
    const cardID=el=>{
      const d=el?.closest?.('.rt-skill')?.dataset;
      return d&&(d.rt||d.sx||d.bx||d.cpx)||null;
    };
    listen(modal,'pointerover',e=>{if(e.pointerType!=='touch')RT.previewCard=cardID(e.target);});
    listen(modal,'pointerout',e=>{if(e.pointerType!=='touch')RT.previewCard=cardID(e.relatedTarget);});
    listen(modal,'focusin',e=>{RT.focusCard=cardID(e.target);});
    listen(modal,'focusout',e=>{RT.focusCard=cardID(e.relatedTarget);});
  }

  function timedEffects(u){
    var s=state(u),b=u.buff||{};s.effects=s.effects||{};
    if(b.bind>0){s.bindUntil=Math.max(s.bindUntil||0,RT.effectNow+b.bind*1000);b.bind=0;}
    ['shadowDive','defend','rabbit','copyLink','crowVision','mindLock','possess'].forEach(function(key){
      var value=key==='possess'?u.possess:b[key],active=s.effects[key];
      if(key==='possess'&&(!u.isPlayer||!value||!(value.left>0)||value.left>=90))return;
      if(!value){delete s.effects[key];return;}
      if(!active||typeof value==='object'&&active.value!==value){
        active=s.effects[key]={value:value,until:(key==='copyLink'||key==='mindLock')&&Number.isFinite(value.until)
          ?value.until:RT.effectNow+(typeof value==='object'?value.left:1)*CFG.effectMs};
      }
      if(RT.effectNow+.001>=active.until){
        if(key==='copyLink'){var out=[];RT.eng.copyLinkDown(u,out);push(out);}
        else if(key==='possess'){
          if(value.kind==='wheel')u.makora=false;
          RT.eng.clearPossess();RT.eng.cfg.player.possess=null;u.possess=null;
          push([{type:'info',text:'【式神附体】持续时间结束，借来的术式消散。'}]);
        }
        else b[key]=typeof value==='object'?null:false;
        delete s.effects[key];return;
      }
      if(typeof value==='object')value.left=Math.ceil((active.until-RT.effectNow)/CFG.effectMs);
    });
  }
  function listen(el,name,fn,opt){el.addEventListener(name,fn,opt);RT.listeners.push(function(){el.removeEventListener(name,fn,opt);});}
  function wordsOf(name){for(var c of CHANTS)if(c[0].test(name||''))return c[1].slice();return [];}
  function skill(id){
    var sk=(player().skillBar||[]).find(function(s){return s.id===id;});
    if(!sk&&id==='limitless:unlimited'&&RT.eng.canUnlimitedMukai())return {id:id,name:'无限制茈',special:'unlimited',ap:[60],spd:[2],scope:'all',kind:'tech'};
    return sk;
  }
  function profOf(sk){if(sk.borrowed&&player().borrow)return player().borrow.prof||0;var P=RT.eng.cfg.player,f=sk.flag||String(sk.id).split(':')[0];var ex=[].concat(P.extraTechs||[],P.extraTech||[]).find(function(t){return t.flag===f;});return ex&&ex.prof!=null?ex.prof:(P.prof||0);}
  function speed(u){return clamp(RT.eng.effSpeed?RT.eng.effSpeed(u):u.speed||10,1,150);}
  function pace(u){return clamp(30/speed(u),.5,1.8);}
  const SWAP_COOLDOWN_KEY='__panel:playerSwapClap';
  const moveProfile=sk=>RT.rules?.moveBalanceOf(sk.name);
  function cooldownKey(sk){return sk.special==='swapClap'?SWAP_COOLDOWN_KEY:sk.id;}
  function cooldownLeft(id){const left=(RT.cd[id]||0)-RT.now;return left>.001?left:0;}
  function cooldownText(ms){return (Math.ceil((ms-.001)/100)/10).toFixed(1);}
  function timing(sk,u,mode){
    var m=MODES[mode]||MODES.normal,ap=sk.ap&&sk.ap[0]||24,words=(mode==='chant'||mode==='both')?wordsOf(sk.name):[];
    var extra=(words.length*CFG.chantWord+(m.seal?CFG.sealMs:0))/Math.max(1,u.handSealBonus||1);
    return {cast:Math.round((Math.max(CFG.minCast,ap*CFG.castPerAP)+extra)*pace(u)),
      cooldown:sk.special==='swapClap'?100:moveProfile(sk)?.cooldown??Math.round((CFG.cooldownBase+ap*CFG.cooldownPerAP+extra*.5)*pace(u)),words:words,stage:m.stage,seal:!!m.seal};
  }
  function foes(u){return RT.eng.alive(u.side==='ally'?'enemy':'ally').filter(function(t){return !t.hidden&&zone(t)===zone(u)&&(!RT.eng.cfg.chapter?.locked||RT.eng.cfg.chapter.eligible(RT.eng,u,t));});}
  function geometry(sk){
    var r=sk.range||RT.eng.bfRangeOf(sk),shape=sk.shape||moveProfile(sk)?.shape;
    if(!shape)shape=sk.scope==='self'||['defend','shadowDive','copyLink'].includes(sk.special)?'self':(sk.scope==='all'||sk.scope==='near')?'circle':RT.eng.bfStraight(null,sk.kind,sk.name)?'line':'cone';
    return {shape:shape,min:r.min||0,max:r.max>=99?150:r.max,angle:sk.angle||CFG.cone,width:sk.width||CFG.lineWidth};
  }
  function expanded(sk,u){return !!(u.isPlayer&&!sk.special&&sk.kind==='tech'&&sk.scope==='one'&&RT.eng.cfg.player.adv?.targetExpand);}
  function directedAttack(sk){
    return !!sk&&!['self','ally','allies','friend'].includes(sk.scope)&&
      !['domain','court','brainExpand','startouch','starmove','crowVision','copyLink','shadowDive','defend','swapClap','bfmove','filler'].includes(sk.special)&&
      !(sk.special==='shadowCast'&&['heal','rabbit'].includes(sk.possessKey))&&geometry(sk).shape!=='self';
  }
  function targets(sk,u){
    if(!sk)return [];
    var g=geometry(sk),a=point(u),dir=u.isPlayer?RT.dir:u.dir||0;if(g.shape==='self')return [];
    const broaden=expanded(sk,u);
    const list=foes(u),attacking=directedAttack(sk),ch=RT.eng.cfg.chapter;
    if(u.isPlayer&&RT.friendlyFire&&attacking&&sk.special!=='rctOut')
      for(const t of RT.eng.alive(u.side))
        if(aimTarget(t,u)&&(!ch?.locked||ch.eligible(RT.eng,u,t)))list.push(t);
    const chosen=u.isPlayer&&attacking&&lockedTarget();
    const lock=chosen&&!(sk.special==='rctOut'&&chosen.side===u.side)?chosen:null;
    const single=sk.scope==='one'&&g.shape!=='line'&&!broaden;
    return list.filter(function(t){var b=point(t),dx=b.x-a.x,dz=b.z-a.z,d=dist(u,t);
      if(single&&lock&&t!==lock)return false;
      if(d<g.min||d>g.max+.001)return false;
      if(!broaden&&g.shape==='cone'&&Math.abs(diff(Math.atan2(dz,dx),dir))>g.angle/2)return false;
      if(!broaden&&g.shape==='line'&&(dx*Math.cos(dir)+dz*Math.sin(dir)<0||Math.abs(dx*Math.sin(dir)-dz*Math.cos(dir))>g.width))return false;
      return (sk.special!=='rctOut'||RT.eng.reverseOutCanDamage(u,t))&&(!RT.eng.bfStraight(null,sk.kind,sk.name)||lineOfSight(u,t));
    }).sort(function(a2,b2){return lock&&(a2===lock||b2===lock)?(a2===lock?-1:1):dist(u,a2)-dist(u,b2);});
  }
  function terrainBlocked(u,x,z,r){
    r=r==null?CFG.radius:r;var eng=RT.eng,f=eng.bfGrid(zone(u));
    if(!f||x<-.5+r||z<-.5+r||x>f.cols-.5-r||z>f.rows-.5-r)return true;
    if(zone(u)==='outer'&&eng.cfg.chapter?.blocked){if(eng.cfg.chapter.blocked(x,z,r))return true;}
    else if(zone(u)==='outer'&&eng.rtCityOffset&&window.City3D){if(City3D.blocked(x+eng.rtCityOffset.x,z+eng.rtCityOffset.z,r))return true;}
    else for(var j=Math.floor(z-r+.5);j<=Math.floor(z+r+.5);j++)for(var i=Math.floor(x-r+.5);i<=Math.floor(x+r+.5);i++){
      var c=eng.bfCell(i,j,zone(u));if(c&&c.block&&Math.hypot(clamp(x,i-.5,i+.5)-x,clamp(z,j-.5,j+.5)-z)<r)return true;
    }
    var sh=eng.shell;return !!(sh&&zone(u)==='outer'&&Math.hypot(x-sh.x,z-sh.y)<(sh.ballR||1.4)+r);
  }
  function canStand(u,x,z,fromX=u.fx,fromZ=u.fz){
    const ch=RT.eng.cfg.chapter,wall=zone(u)==='outer'&&ch?.crossing?.(u,fromX,fromZ,x,z);
    if(wall){if(u.isPlayer)ch.notice=wall.id+' 帐 · '+wall.rule;return false;}
    return !terrainBlocked(u,x,z)&&!RT.eng.units.some(function(o){if(o===u||!o.alive||o.hidden||o.shell||zone(o)!==zone(u))return false;var p=point(o);return Math.hypot(p.x-x,p.z-z)<CFG.radius*2;});
  }
  function lineOfSight(a,b){
    if(zone(a)!==zone(b))return false;var p=point(a),q=point(b),d=Math.hypot(q.x-p.x,q.z-p.z);
    if(b.shell&&d){var r=RT.eng.shell&&RT.eng.shell.ballR||1.4;q={x:p.x+(q.x-p.x)*Math.max(0,d-r)/d,z:p.z+(q.z-p.z)*Math.max(0,d-r)/d};}
    var n=Math.ceil(Math.hypot(q.x-p.x,q.z-p.z)/.2);
    for(var k=1;k<n;k++)if(terrainBlocked(a,p.x+(q.x-p.x)*k/n,p.z+(q.z-p.z)*k/n,.04))return false;return true;
  }
  function sync(){
    var e=RT.eng;if(e.units.some(function(u){return u.alive&&u.gx==null;}))e.bfInit();
    e.units.forEach(function(u){if(u.gx==null)return;
      // Teleports and domain transitions supersede any residual impact.
      if((u._rtGX!==u.gx||u._rtGZ!==u.gy||u._rtZone!==zone(u))&&impactActive(u))state(u).impact=null;
      if(!Number.isFinite(u.fx)||u._rtGX!==u.gx||u._rtGZ!==u.gy||u._rtZone!==zone(u)){
        const wall=u._rtZone==='outer'&&zone(u)==='outer'&&e.cfg.chapter?.crossing?.(u,u.fx,u.fz,u.gx,u.gy);
        if(wall){u.gx=Math.round(u.fx);u.gy=Math.round(u.fz);}else{u.fx=u.gx;u.fz=u.gy;}
      }
      u._rtGX=u.gx;u._rtGZ=u.gy;u._rtZone=zone(u);if(!Number.isFinite(u.dir))u.dir=u.side==='enemy'?Math.PI:0;
      if(u.alive){u.ap=1000000;u.doneRound=false;timedEffects(u);}
    });
  }
  function move(u,dx,dz){
    var steps=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.15)),moved=false;
    for(var i=0;i<steps;i++){if(dx&&canStand(u,u.fx+dx/steps,u.fz)){u.fx+=dx/steps;moved=true;}if(dz&&canStand(u,u.fx,u.fz+dz/steps)){u.fz+=dz/steps;moved=true;}}
    u.gx=Math.round(u.fx);u.gy=Math.round(u.fz);u._rtGX=u.gx;u._rtGZ=u.gy;return moved;
  }
  const IMPACT_DRAG=5.5, IMPACT_CAP=58;
  function launchImpact(att,tar,distance){
    const a=point(att),b=point(tar);
    if(tar.shell||zone(att)!==zone(tar)||!Number.isFinite(b.x+b.z)||!distance)return 0;
    const dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz);
    const duration=Math.min(1.15,.46+Math.abs(distance)*.065),v=distance*IMPACT_DRAG/-Math.expm1(-IMPACT_DRAG*duration);
    const s=state(tar),old=s.impact,dir=att.isPlayer?RT.dir:att.dir||0;
    let vx=(len>.001?dx/len:Math.cos(dir))*v+(old?.vx||0);
    let vz=(len>.001?dz/len:Math.sin(dir))*v+(old?.vz||0);
    const cap=Math.max(1,Math.hypot(vx,vz)/IMPACT_CAP);vx/=cap;vz/=cap;
    s.impact={vx,vz,left:duration,zone:zone(tar)};
    return Math.abs(distance);
  }
  function impactActive(u){return !!RT.states.get(u)?.impact;}
  function advanceImpacts(dt){
    for(const [u,s] of RT.states){
      const p=s.impact;if(!p)continue;
      if(!u.alive||u.hidden||p.zone!==zone(u)){s.impact=null;continue;}
      if(stopped(u))continue;
      const t=Math.min(dt,p.left),factor=Math.exp(-IMPACT_DRAG*t),scale=(1-factor)/IMPACT_DRAG;
      const dx=p.vx*scale,dz=p.vz*scale,n=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.07));
      // Sweep the actual push vector; no corner cutting or sliding on the wall.
      let hit=false;
      for(let i=0;i<n;i++){
        if(!canStand(u,u.fx+dx/n,u.fz+dz/n)){hit=true;break;}
        u.fx+=dx/n;u.fz+=dz/n;
      }
      u.gx=u._rtGX=Math.round(u.fx);u.gy=u._rtGZ=Math.round(u.fz);
      p.vx*=factor;p.vz*=factor;p.left-=t;
      if(hit||p.left<1e-6)s.impact=null;
    }
  }

  function relocate(u){
    if(canStand(u,u.fx,u.fz))return;
    for(var r=.5;r<40;r+=.5)for(var a=0;a<16;a++){
      var x=u.fx+Math.cos(a*Math.PI/8)*r,z=u.fz+Math.sin(a*Math.PI/8)*r;
      if(canStand(u,x,z)){u.fx=x;u.fz=z;u.gx=Math.round(x);u.gy=Math.round(z);u._rtGX=u.gx;u._rtGZ=u.gy;return;}
    }
  }
  const rtLogLimit=120, rtLogArchiveLimit=240;
  function logBox(){return document.getElementById('bfLog');}
  function battleLogRow(e){
    const row=document.createElement('div');
    row.className={hit:'hit',heal:'heal',domain:'domain',flash:'flash',die:'lred',skill:'skill'}[e.type]||'sys';
    row.textContent=e.text;
    return row;
  }
  function displayEvents(events){
    if(!events.length)return;
    const box=logBox();if(!box)return;
    const follow=box.scrollHeight-box.clientHeight-box.scrollTop<24;
    const fragment=document.createDocumentFragment();
    for(const e of events.slice(-rtLogLimit))fragment.appendChild(battleLogRow(e));
    box.appendChild(fragment);
    while(box.children.length>rtLogLimit)box.firstChild.remove();
    if(follow)box.scrollTop=box.scrollHeight;
  }
  function push(events){
    if(!events?.length)return;
    const log=RT.battleLog;
    if(!log){displayEvents(events.filter(e=>e?.text));return;}
    const output=[],detailed=[];
    for(const e of events){
      if(!e?.text)continue;
      const text=String(e.text).replace(/(\d+) 个?回合/g,(_,n)=>(+n*2)+' 秒').replace(/本回合/g,'当前时段');
      const entry={...e,text};log.raw.push(entry);
      if(log.raw.length>rtLogArchiveLimit)log.raw.shift();
      if(log.detail)detailed.push(entry);
      if(e.type==='heal'&&e.heal>0&&!e.important){
        const key=(e.from||'')+'\0'+(e.to||'')+'\0'+(e.label||text.replace(/\d+(?:\.\d+)?(?=\s*点生命)/g,'#'));
        const prior=log.heals.get(key);
        if(prior)prior.total+=e.heal;
        else log.heals.set(key,{entry,total:e.heal});
        continue;
      }
      if(e.type==='skill'&&/^你 发动【/.test(text))continue;
      if(e.type==='info'&&/的结界只罩住|没有必中效果，领域内|集火目标.*现在打不到|开始准备/.test(text))continue;
      if(/相互抵消了必中|将.*完全化解|（.*命中率|术式未能发动/.test(text)){
        const key=text.replace(/\d+(?:\.\d+)?%/g,'#%');
        const last=log.repeats.get(key);
        if(last!=null&&RT.effectNow-last<3500)continue;
        if(log.repeats.size>=240)log.repeats.delete(log.repeats.keys().next().value);
        log.repeats.set(key,RT.effectNow);
      }
      output.push(entry);
    }
    appendCompact(output);
    if(log.detail)displayEvents(detailed);
    RT.dirty=true;
  }
  function flushBattleLog(force){
    const log=RT.battleLog;
    if(!log||(!force&&RT.effectNow<log.flushAt))return;
    log.flushAt=RT.effectNow+900;
    if(!log.heals.size)return;
    const output=[];
    for(const {entry,total} of log.heals.values()){
      const who=entry.to||entry.from||'',label=entry.label||'恢复';
      output.push({...entry,text:who?'【'+label+'】'+who+' 恢复 '+Math.round(total)+' 点生命。':entry.text});
    }
    log.heals.clear();appendCompact(output);
  }
  function appendCompact(events){
    const log=RT.battleLog;
    if(!events.length)return;
    log.compact=log.compact.concat(events).slice(-rtLogLimit);
    if(!log.detail)displayEvents(events);
  }
  function installBattleLogToggle(tools){
    const b=document.createElement('button');b.id='rtLogMode';b.type='button';b.textContent='详细战报';
    b.setAttribute('aria-pressed','false');tools.appendChild(b);
    b.onclick=()=>{
      const log=RT.battleLog;if(!log)return;
      flushBattleLog(true);
      log.detail=!log.detail;
      b.textContent=log.detail?'精简战报':'详细战报';b.setAttribute('aria-pressed',String(log.detail));
      const box=logBox();
      if(box)box.replaceChildren();
      displayEvents(log.detail?log.raw.slice(-rtLogLimit):log.compact);
    };
  }

  function describe(text){
    return String(text||'').replace(/这些招式用你自己的行动点打出/g,'按朝向施放 · 不额外耗咒力')
      .replace(/每回合行动点减半/g,'实时行动速度减半').replace(/每行动一次/g,'每 2 秒').replace(/(\d+)\s*个?回合/g,function(_,n){return (+n*2)+' 秒';})
      .replace(/本回合/g,'当前时段').replace(/每回合/g,'每 2 秒').replace(/回合末/g,'每 2 秒')
      .replace(/行动点\s*(\d+)/g,function(_,n){return '准备 '+(Math.max(CFG.minCast,+n*CFG.castPerAP)*pace(player())/1000).toFixed(2)+'秒';})
      .replace(/(\d+)\s*点?行动点/g,function(_,n){return (Math.max(CFG.minCast,+n*CFG.castPerAP)*pace(player())/1000).toFixed(2)+'秒准备';})
      .replace(/不占行动点|不消耗行动点/g,'不限制出手次数').replace(/行动点/g,'准备时间');
  }
  function tip(text){if(RT.dom){RT.dom.tip.textContent=text;RT.tipUntil=RT.now+1800;}}
  function error(e){RT.errors.push(e&&e.stack||String(e));console.error('[BattleRT]',e);tip('战斗异常：'+(e.message||e));}
  function voidMobility(u){return u._rtVoidExposed?Math.max(0,1-(u.voidExposureMs||0)/5000):1;}
  function blocked(u){var b=u.buff||{},s=state(u);if(b.stun>0){s.stunUntil=Math.max(s.stunUntil,s.clock+b.stun*3000);b.stun=0;}return s.clock<s.stunUntil||RT.effectNow<(s.bindUntil||0)||!!(b.mindLock&&b.mindLock.left>0)||(u._rtVoidExposed&&(u.voidExposureMs||0)>=5000-.001);}
  function attackHitSet(sk,u){
    const hit=targets(sk,u);
    return sk.scope==='one'&&geometry(sk).shape!=='line'&&!expanded(sk,u)?hit.slice(0,1):hit;
  }
  function withAttack(u,sk,fn){
    var old=RT.attack,hit=attackHitSet(sk,u);
    var e=RT.eng,n=e._rtSpeechSize,back=e._speechBacklash;
    if(/^咒言·/.test(sk.name||'')){e._rtSpeechSize=hit.length;e._speechBacklash=false;}
    RT.attack={actor:u,targets:hit,skill:sk,offensive:directedAttack(sk)};try{return fn(hit);}finally{RT.attack=old;e._rtSpeechSize=n;e._speechBacklash=back;sync();}
  }
  function accepts(a,t){
    if(!RT.attack||RT.attack.actor!==a)return true;
    if(!t)return false;
    if(a.isPlayer&&RT.attack.offensive){
      if(a===t&&RT.attack.skill.special==='unlimited')return true;
      return RT.attack.targets.includes(t);
    }
    return t.side===a.side||RT.attack.targets.includes(t);
  }
  function timeStopper(){return RT.eng.units.find(function(u){return u.alive&&!u.hidden&&u.buff&&u.buff.zaWorld>0;});}
  function stopped(u){var owner=timeStopper();return !!(owner&&owner!==u);}
  function clockRate(u){var marked=RT.eng.starMarkedEnemies?RT.eng.starMarkedEnemies():[];return (u.isPlayer?1:RT.worldScale)*(marked.indexOf(u)>=0?.5:1);}
  function defer(id,name,ap,resolve,options){
    var p=player(),o=options||{};
    if(!RT.on||!p||!p.alive||RT.eng.ended)return {ok:false,why:'战斗已经结束'};
    if(RT.casting||p._rtWardPending||blocked(p)||stopped(p))return {ok:false,why:'当前无法开始另一个动作'};
    if(cooldownLeft(id))return {ok:false,why:'该动作正在冷却'};
    if(o.validate){var why=o.validate();if(why)return {ok:false,why:why};}
    var sk=Object.assign({id:id,name:name,ap:[ap],kind:'tech',scope:'self'},o.skill),t=timing(sk,p,'normal');
    RT.casting={id:id,name:name,t0:RT.now,dur:t.cast,words:[],resolve:function(){
      if(o.validate){var why=o.validate();if(why)return {ok:false,why:why};}
      RT.commitPass=true;try{var r=o.attack?withAttack(p,sk,resolve):resolve();if(r&&r.ok!==false)RT.cd[id]=RT.now+t.cooldown;return r;}finally{RT.commitPass=false;sync();}
    }};
    RT.panelSkill=null;RT.dirty=true;return {ok:true,events:[{type:'info',text:'【'+name+'】开始准备……'}]};
  }
  function installEngine(e){
    RT.restore=[];e.rtMode=true;RT.rules=e.realtimeRules();
    function wrap(name,maker){var original=e[name];if(!original)return;e[name]=maker(original.bind(e));RT.restore.push(function(){e[name]=original;});}
    wrap('bfDist',function(){return dist;});wrap('bfLos',function(){return lineOfSight;});
    ['pickEnemyTarget','pickAllyTarget'].forEach(function(name){wrap(name,function(orig){return function(){
      if(RT.attack&&(RT.attack.actor.isPlayer?RT.attack.offensive:RT.attack.skill.scope!=='self'))return RT.attack.targets[0]||null;return orig.apply(null,arguments);
    };});});
    wrap('playerCastShadowSkill',function(orig){return function(){
      var attack=RT.attack,sk=attack&&attack.skill;
      if(sk&&sk.special==='shadowCast'&&!attack.targets.length&&!['heal','rabbit'].includes(sk.possessKey))return {ok:true,events:[{type:'info',text:'【'+sk.name+'】朝向内没有目标，攻击落空。'}]};
      return orig.apply(null,arguments);
    };});
    wrap('fixStuckUnits',function(){return function(){sync();e.units.filter(function(u){return u.alive&&!u.shell&&!u.hidden;}).forEach(relocate);return 0;};});
    ['performStrike','dealDamage'].forEach(function(name){wrap(name,function(orig){return function(a,t){if(!accepts(a,t)||e.cfg.chapter?.locked&&!e.cfg.chapter.eligible(e,a,t))return 0;return orig.apply(null,arguments);};});});
    wrap('dealDamage',function(orig){return function(att,tar,base,mult,kind,ev,label,flash,ignoreImmune,isDot,redirected){if(att?.isPlayer&&tar&&tar!==att&&tar.side===att.side&&!RT.friendlyFire)return 0;if(RT.roundEffects&&(isDot||kind==='domain'||/领域必中/.test(String(label||''))))return 0;return orig.apply(null,arguments);};});
    wrap('domainSureVolley',function(orig){return function(u,ev){return RT.effectPass?orig(u,ev):false;};});
    wrap('playerSummonNow',function(orig){RT.originalSummon=orig;return summon;});
    wrap('clearBorrow',function(orig){return function(){if(!RT.effectPass)return orig();};});
    wrap('playerCopyDeclare',function(){return function(id,pick){
      var P=e.cfg.player,old=P._copyPick;P._copyPick=typeof pick==='object'?pick:{flag:pick,mode:'domain'};
      if(!request(id,'normal',{})){P._copyPick=old;return {ok:false,why:'当前无法展开复制领域'};}
      return {ok:true,events:[{type:'info',text:'【真赝相爱】必中已选定，开始准备领域。'}]};
    };});
    // Committing a functional panel also occupies the player's action channel.
    // Returning a pending result lets the existing panel close normally; resources
    // and actual effects are validated again only when the cast completes.
    [['playerHideToggle','影藏',25],['playerPossess','式神附体',25],['playerSoulSummon','灵魂塑形',30],
      ['playerSwapClap','不义游戏·拍手',10],['playerVortexDeclare','极之番·漩涡',60],
      ['starTouch','星间移动·触碰',15],['copyDraw','拔刀祓赝',15],['playerRecall','收回召唤',10]].forEach(function(def){
      wrap(def[0],function(orig){return function(){
        if(RT.commitPass)return orig.apply(null,arguments);
        if(def[0]==='playerSwapClap'&&player()._rtWardHands&&!e.hasTwoSealHands(player()))return {ok:false,why:'没有两只空闲的手可以拍手'};
        var args=Array.from(arguments),vortex=def[0]==='playerVortexDeclare';
        return defer('__panel:'+def[0],def[1],def[2],function(){return orig.apply(null,args);},
          {attack:vortex,skill:{special:vortex?'ult':def[0]==='playerSwapClap'?'swapClap':undefined,scope:vortex?'all':'self'},validate:def[0]==='starTouch'?function(){var t=e.units[args[0]];return !t||!t.alive||dist(player(),t)>1?'需要在同一战场贴近目标后触碰':'';}:null});
      };});
    });
    wrap('npcSummonAI',function(orig){return function(u,ev){
      if(RT.summonPass)return orig(u,ev);var s=state(u);
      if(s.clock<(s.summonReady||0))return 0;
      if(u.duelFighter?!e.duelSummonReady(u):!e.hasFlag(u,'shadows')&&!e.hasFlag(u,'spiritControl'))return 0;
      s.summonReady=s.clock+4000;s.pendingSummon=function(){RT.summonPass=true;try{var out=[];orig(u,out);push(out);}finally{RT.summonPass=false;sync();}};return 0;
    };});
  }
  function panelOpen(){return ['bfSummonMask','bfPickMask','rtStage','chapterAtlas'].some(function(id){var e=document.getElementById(id);return e&&!e.classList.contains('hidden')&&getComputedStyle(e).display!=='none';});}
  function privatePanel(name,arg){if(RT.ui.rtPanel)RT.ui.rtPanel(name,arg);else tip('此面板暂时无法打开');}
  function openPanel(sk){
    if(sk.special==='domain'){
      if(sk.flag==='copy'&&!RT.eng.cfg.player._copyPick){privatePanel('openCopyPick',sk.id);return true;}
      return RT.ui.openDomainSure('domain',{domainIdx:sk.domainIdx||0});
    }
    if(sk.special==='ult'&&RT.eng.isVortexArt(sk.flag)){RT.ui.openVortex(sk.flag);return true;}
    var methods={shadowHide:'openHide',possession:'openPossess',soulPanel:'openSoul',extractPanel:'openExtract',swapClap:'openSwapPick'};
    if(methods[sk.special]){RT.ui[methods[sk.special]](sk.soulForm);return true;}
    var priv={starmove:'openStarPick',startouch:'openStarTouch',court:'openCourt'};
    if(priv[sk.special]){privatePanel(priv[sk.special]);return true;}return false;
  }
  function preflight(sk,mode){
    var p=player(),m=MODES[mode];if(!p||!p.alive||RT.eng.ended)return '战斗已经结束';if(!m)return '未知蓄力方式';
    if(p._rtWardPending)return '正在展开简易领域';
    if(sk.kind==='melee'&&sk.scope!=='self'&&p._rtWardHands>=RT.rules.usableHands(p)&&p._rtWardHands>0)return '双手正在维持弥须葛笼';
    if(RT.casting)return '正在施放 '+RT.casting.name;if((m.seal||sk.special==='domain')&&!RT.eng.hasTwoSealHands(p))return '可用的手不足两只';
    if(sk.special==='domain'){const why=RT.eng.domainStartReason(p,sk.domainIdx||0);if(why)return why;}
    if(blocked(p))return '受到控制，暂时无法出手';
    if(stopped(p))return '对方的时间暂停尚未结束';
    if(sk.special==='shadowDive'&&p.buff.shadowDive)return '已经处于影潜中';
    if(sk.special==='court'&&!(p.buff.courtPending&&p.buff.courtPending.role==='accused')&&!(p.domainField&&p.domainField.flag==='judge'))return '需要先展开诛伏赐死领域';
    if((sk.special==='starmove'||sk.special==='startouch')&&!RT.eng.starChainActive())return '星链尚未展开或正在熔断';
    if(sk.special==='starmove'&&RT.eng.round>1)return '重排仅在开场时段可用，之后请用触碰';
    if(m.seal&&profOf(sk)<(mode==='both'?500:300))return '术式熟练度不足';
    if((mode==='chant'||mode==='both')&&!wordsOf(sk.name).length)return '这门招式没有咒词';
    if(sk.special==='rctOut'&&!targets(sk,p).length)return '朝向内没有可被反转外放克制的咒灵';
    const left=cooldownLeft(cooldownKey(sk));if(left)return '冷却中 '+cooldownText(left)+' 秒';
    if(RT.eng.ampActive(p)&&RT.eng.ampBlocks(sk))return '领域展延期间无法使用生得术式';
    var f=sk.flag||String(sk.id).split(':')[0];if(f!=='output'&&RT.eng.burned(p,f))return '这门术式正在熔断';
    if(sk.once&&p['_used_'+sk.id])return '本场已经使用过';
    if(sk.special==='ult'&&RT.eng.ultLeft(p,sk.flag)<=0)return '本场次数已经用尽';
    var cost=RT.eng.skillCpCost(sk,p,Math.min(m.stage,(sk.ap||[0]).length-1));if(p.cp<cost)return '咒力不足（需要 '+cost+'）';return '';
  }
  function request(id,mode,opts){
    if(!RT.on||RT.eng.cfg.chapter?.actionTime&&(RT.manualPause||document.hidden||panelOpen()))return false;var sk=skill(id);if(!sk||sk.special==='bfmove'||sk.special==='filler')return false;mode=mode||'normal';
    var why=preflight(sk,mode);if(why){tip(why);return false;}
    if(!opts&&openPanel(sk)){RT.panelSkill=sk;clearInput();return true;}
    if(!opts&&mode==='normal'&&(wordsOf(sk.name).length||sk.chargeable)){chooseMode(sk);return true;}
    return startCast(sk,mode,opts||{});
  }
  function startCast(sk,mode,opts){
    var why=preflight(sk,mode);if(why){tip(why);return false;}var t=timing(sk,player(),mode);
    RT.casting={id:sk.id,name:sk.name,mode:mode,stage:t.stage,words:t.words,seal:t.seal,dur:t.cast,t0:RT.now,cooldown:t.cooldown,opts:opts||{},sk:sk};RT.dirty=true;return true;
  }
  function chooseMode(sk){
    clearInput();RT.modeCard=sk.id;var el=RT.dom.stage;el.style.display='flex';el.querySelector('.rts-title').textContent=sk.name;
    el.querySelector('.rts-words').textContent=wordsOf(sk.name).map(function(w){return '『'+w+'』';}).join(' ')||'选择施放方式';
    var row=el.querySelector('.rts-row');row.replaceChildren();
    Object.keys(MODES).forEach(function(mode){var m=MODES[mode],t=timing(sk,player(),mode),b=document.createElement('button');b.dataset.mode=mode;b.textContent=m.label+' · '+(t.cast/1000).toFixed(2)+'秒';b.disabled=!!preflight(sk,mode);b.title=preflight(sk,mode)||('咒力 '+RT.eng.skillCpCost(sk,player(),Math.min(m.stage,(sk.ap||[0]).length-1)));b.onclick=function(){el.style.display='none';RT.modeCard=null;startCast(sk,mode,{});};row.appendChild(b);});
    var cancel=document.createElement('button');cancel.textContent='取消';cancel.onclick=function(){el.style.display='none';RT.modeCard=null;};row.appendChild(cancel);
  }
  function routeResult(r){
    if(!r)return;if(r.ok===false){tip(r.why||'施放失败');return;}
    for(var k of ['openHide','openPossess','openSoul','openVortex','openExtract','openSwapPick'])if(r[k]){RT.ui[k](r[k]===true?undefined:r[k]);return;}
    if(r.openCopyPick)privatePanel('openCopyPick',r.cardId);if(r.openCourt)privatePanel('openCourt',r.courtRole);push(r.events);
    if(r.shadowDive)push([{type:'skill',text:'【影潜】潜入影子，接下来 2 秒受到的伤害降低 95%。'}]);
    if(r.defend)push([{type:'info',text:'【防御】接下来 2 秒受到的伤害减半。'}]);
  }
  function release(){
    var c=RT.casting;RT.casting=null;if(!player().alive||RT.eng.ended)return;
    if(c.resolve){try{routeResult(c.resolve());}catch(e){error(e);}sync();return;}var sk=skill(c.id);if(!sk){tip('这门招式已失效');return;}
    var why=preflight(sk,c.mode);if(why){tip(why);return;}
    try{var r;
      if(sk.special==='domain'){var ev=[];var ok=RT.eng.castDomain(player(),ev,sk.domainIdx||0,false,c.opts);if(ok!==false)RT.eng.afterAction(player(),ev,true,true);r={ok:ok!==false,events:ev};}
      else r=withAttack(player(),sk,function(hit){
        if(!hit.length&&!sk.special&&sk.scope!=='self')push([{type:'info',text:'【'+sk.name+'】朝向内没有目标，攻击落空。'}]);
        return RT.eng.playerDeclare(c.id,c.stage,hit.length?RT.eng.units.indexOf(hit[0]):-1);
      });
      routeResult(r);if(!r||r.ok!==false){RT.cd[cooldownKey(sk)]=RT.now+c.cooldown;emitFX(player(),sk,targets(sk,player()));}
    }catch(e){error(e);}sync();RT.dirty=true;
  }
  function summon(keys){
    if(!RT.on||!player().alive)return {ok:false,why:'战斗已经结束'};if(RT.casting||player()._rtWardPending||blocked(player())||stopped(player()))return {ok:false,why:'当前无法念名召唤'};
    var opts=RT.eng.summonOptions(),selected=Array.from(new Set(keys||[])).map(function(k){return opts.find(function(o){return o.key===k;});});
    if(!selected.length||selected.some(function(o){return !o||o.onField&&!o.canDup||o.flag&&RT.eng.burned(player(),o.flag);}))return {ok:false,why:'召唤对象无效、已在场或正在熔断'};
    if(selected.reduce(function(n,o){return n+(o.cp||0);},0)>player().cp)return {ok:false,why:'咒力不足'};
    var words=[];selected.forEach(function(o){var w=wordsOf(o.name);words=words.concat(w.length?w:[o.name.replace(/·.*$/,'')]);});
    var dur=Math.round((500+words.length*320/Math.max(1,player().handSealBonus||1))*pace(player()));
    RT.casting={id:'__summon',name:'召唤·'+selected.map(function(o){return o.name;}).join('、'),t0:RT.now,dur:dur,words:words,
      resolve:function(){
        var current=RT.eng.summonOptions(),chosen=selected.map(function(o){return current.find(function(c){return c.key===o.key;});});
        if(chosen.some(function(o){return !o||o.onField&&!o.canDup||o.flag&&RT.eng.burned(player(),o.flag);}))return {ok:false,why:'召唤对象已失效'};
        if(chosen.reduce(function(n,o){return n+(o.cp||0);},0)>player().cp)return {ok:false,why:'咒力不足，本次召唤未能完成'};
        return RT.originalSummon(chosen.map(function(o){return o.key;}));
      }};
    clearInput();return {ok:true,events:[{type:'info',text:'【念名】'+words.join(' · ')+'——念完后应召。'}]};
  }
  function emitFX(u,sk,hit){
    u.rtAttackUntil=RT.now+300;if(!window.BattleMap3D)return;
    var type=/解|捌|斩|刃/.test(sk.name)?'slash':/灶|开|火|炎/.test(sk.name)?'fire':/雷|电/.test(sk.name)?'thunder':'cast';
    var color=type==='fire'?'#ff9f43':/茈/.test(sk.name)?'#a855f7':'#ffd166';BattleMap3D.fxAt(u.fx,u.fz,'cast',color);hit.forEach(function(t){BattleMap3D.fxAt(t.fx,t.fz,type,color);});
  }
  // Perception uses bodies and lines of sight, never combat faction or the VFX list.
  function ordinaryCivilian(u){
    return !u.isPlayer&&!u.shell&&(u._worldPopulation==='civilian'||['非术师','普通人','平民'].includes(u.type));
  }
  function civilianBody(u){
    return !!u&&!u.hidden&&!u.shell&&!u._rtVacant&&!u.buff?.shadowDive&&!RT.eng.isCurseUnit(u)&&
      !u.shadow&&!u.copyPet&&!u.judgePet&&!['式神','咒灵','结界外壳'].some(tag=>tag===u.summonTag||tag===u.type);
  }
  function civilianSees(u,o,range){
    return civilianBody(o)&&zone(u)===zone(o)&&dist(u,o)<=range&&lineOfSight(u,o);
  }
  function noticeCivilianDeath(e,killer,victim){
    if(!RT.on||RT.eng!==e||!civilianBody(victim))return;
    const attack=RT.attack;
    const contact=attack?.actor===killer&&attack.skill?.kind==='melee'&&attack.targets.includes(victim)&&
      dist(killer,victim)<=3;
    for(const u of e.units){
      if(!u.alive||u.hidden||!ordinaryCivilian(u)||!civilianSees(u,victim,16))continue;
      const s=state(u),seen=contact&&civilianSees(u,killer,16),source=seen?killer:victim;
      // An unexplained collapse cannot erase a murderer already recognized.
      if(!seen&&s.civilianFear?.actor&&s.civilianFear.until>s.clock)continue;
      s.civilianFear={...point(source),zone:zone(source),actor:seen?killer:null,until:s.clock+(seen?9000:4200)};
      s.civilianScan=0;
    }
  }
  function civilianSteer(u,x,z,step){
    if(!step||Math.hypot(x,z)<.02)return;
    const a=Math.atan2(z,x);
    for(const delta of [0,.52,-.52,1.04,-1.04,1.5,-1.5]){
      const dir=a+delta,dx=step*Math.cos(dir),dz=step*Math.sin(dir);
      if(canStand(u,u.fx+dx,u.fz+dz)&&move(u,dx,dz)){u.dir=dir;return;}
    }
  }
  function civilianAI(u,dt){
    if(blocked(u)||impactActive(u))return;
    const s=state(u),p=point(u),step=dt*voidMobility(u);
    if(s.clock>=(s.civilianScan||0)){
      s.civilianScan=s.clock+250;
      let fear=s.civilianFear;
      if(fear&&(fear.until<=s.clock||fear.zone!==zone(u)))s.civilianFear=fear=null;
      if(fear?.actor?.alive&&civilianSees(u,fear.actor,16))Object.assign(fear,point(fear.actor));
      let danger=null,closest=9,neighbors=[];
      for(const o of RT.eng.units){
        if(o===u||!o.alive||o.hidden||zone(u)!==zone(o))continue;
        const changed=o._worldPopulation==='changed'||o.type==='改造人'||o.summonTag==='改造人';
        if(!changed&&!ordinaryCivilian(o))continue;
        const d=dist(u,o);
        if(changed&&d<closest&&civilianSees(u,o,9)){danger=point(o);closest=d;}
        if(!changed&&d<=18&&civilianSees(u,o,18))neighbors.push({p:point(o),d});
      }
      const hazard=fear||danger;
      if(hazard){
        s.civilianGoal={x:hazard.x,z:hazard.z,flee:true};
      }else{
        // A local group coalesces; personal space prevents a stack at its centre.
        const group=neighbors.sort((a,b)=>a.d-b.d).slice(0,4);
        let dx=0,dz=0;
        for(const n of group){
          const weight=n.d<1.7?-(1.7-n.d)*2:n.d>2.8?Math.min(3,n.d-2.8)/group.length:0;
          dx+=(n.p.x-p.x)*weight/Math.max(.05,n.d);dz+=(n.p.z-p.z)*weight/Math.max(.05,n.d);
        }
        s.civilianGoal={x:p.x+dx,z:p.z+dz};
      }
    }
    const g=s.civilianGoal;if(!g)return;
    const dx=g.x-p.x,dz=g.z-p.z;
    if(g.flee)civilianSteer(u,-dx,-dz,2.8*step);
    else civilianSteer(u,dx,dz,Math.min(1.25*step,Math.hypot(dx,dz)));
  }
  function npcSkill(a,u){var name=typeof a.move==='string'?a.move:a.move&&a.move.name||a.name||'咒力打击',base=a.move?RT.eng.npcMoveCard(u,name):{};
    return Object.assign({},base,{id:a.skillId||a.special||a.name,name:name,kind:a.kind||base.kind||'melee',scope:a.special==='domain'||a.special==='ult'?'all':base.scope||'one',ap:[a.ap==null?15:a.ap],spd:[a.spd||10],special:a.special||base.special});}
  function approachRange(u){
    const e=RT.eng;
    let reach=(e.bfRangeOf({kind:'melee'}).max||1)*.82;
    for(const name of e.unitMoves(u)){
      const sk=e.npcMoveCard(u,name),r=e.bfRangeOf(sk);
      if(sk.scope==='self'||e.skillCpCost(sk,u,0)>u.cp||e.burned(u,sk.flag)||e.ampActive(u)&&e.ampBlocks(sk))continue;
      reach=Math.max(reach,Math.min(4,Math.max(r.min+.2,r.max*.8)));
    }
    return reach;
  }
  function pathTo(u,target,range){
    const f=RT.eng.bfGrid(zone(u));if(!f)return null;
    const start=[Math.round(u.fx),Math.round(u.fz)],heap=[],seen=new Map();
    const dirs=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
    const probe=(x,z)=>({fx:x,fz:z,zone:u.zone});
    const h=(x,z)=>Math.max(0,dist(probe(x,z),target)-range);
    const priority=n=>n.g+n.h;
    function insert(n){
      let i=heap.length;heap.push(n);
      while(i){const p=(i-1)>>1;if(priority(heap[p])<=priority(n))break;heap[i]=heap[p];i=p;}
      heap[i]=n;
    }
    function pop(){
      const top=heap[0],last=heap.pop();if(!heap.length)return top;
      let i=0;
      for(let c=1;c<heap.length;c=i*2+1){
        if(c+1<heap.length&&priority(heap[c+1])<priority(heap[c]))c++;
        if(priority(last)<=priority(heap[c]))break;
        heap[i]=heap[c];i=c;
      }
      heap[i]=last;return top;
    }
    const key=(x,z)=>z*f.cols+x;
    insert({x:start[0],z:start[1],g:0,h:h(...start),prev:null});seen.set(key(...start),0);
    let count=0;
    while(heap.length&&count++<900){
      const cur=pop();
      if(cur.g>seen.get(key(cur.x,cur.z)))continue;
      if(cur.h<.001&&cur.prev&&lineOfSight(probe(cur.x,cur.z),target)){
        const path=[];for(let n=cur;n.prev;n=n.prev)path.push([n.x,n.z]);
        return path.reverse();
      }
      for(const [dx,dz] of dirs){
        const x=cur.x+dx,z=cur.z+dz,g=cur.g+(dx&&dz?Math.SQRT2:1),k=key(x,z);
        if((seen.get(k)??Infinity)<=g||!canStand(u,x,z,cur.x,cur.z))continue;
        if(dx&&dz&&(!canStand(u,cur.x+dx,cur.z,cur.x,cur.z)||!canStand(u,cur.x,cur.z+dz,cur.x,cur.z)))continue;
        seen.set(k,g);insert({x,z,g,h:h(x,z),prev:cur});
      }
    }
    return null;
  }
  function pursue(u,target,dt,range){
    if(!target)return;
    const s=state(u),a=point(u),b=point(target);
    range=range==null?approachRange(u):range;
    if(s.pathTarget!==target||s.pathZone!==zone(u)||s.pathRange!==range){
      s.path=null;s.pathRetryAt=0;s.pathTarget=target;s.pathZone=zone(u);s.pathRange=range;
    }
    if(dist(u,target)<=range&&lineOfSight(u,target)){s.path=null;s.pathRetryAt=0;return;}
    if(s.pathGoal&&Math.hypot(s.pathGoal.x-b.x,s.pathGoal.z-b.z)>1.6)s.path=null;
    while(s.path?.length&&Math.hypot(s.path[0][0]-a.x,s.path[0][1]-a.z)<.075)s.path.shift();
    const next=s.path?.[0];
    const dx=(next?next[0]:b.x)-a.x,dz=(next?next[1]:b.z)-a.z;
    const len=Math.hypot(dx,dz);if(!len)return;
    const angle=Math.atan2(dz,dx),step=Math.min(len,(1.8+speed(u)*.075)*dt*voidMobility(u));
    u.dir=angle;
    if(step<=0)return;
    move(u,Math.cos(angle)*step,Math.sin(angle)*step);
    if(Math.hypot(u.fx-a.x,u.fz-a.z)<step*.6&&s.clock>=(s.pathRetryAt||0)){
      s.path=pathTo(u,target,Math.max(1.05,range));s.pathGoal={x:b.x,z:b.z};
      s.pathRetryAt=s.clock+(s.path?.length?240:700);
    }
  }
  function aiTarget(u,s){
    const e=RT.eng,pool=foes(u).filter(t=>!(e.cfg.hunt&&u.side==='enemy'&&dist(u,t)>20));
    if(!pool.length){s.target=null;return null;}
    if(s.target&&pool.includes(s.target)&&s.clock<(s.targetAt||0))return s.target;
    const eligible=pool.filter(t=>e.targetUsable(u,t)),list=eligible.length?eligible:pool;
    const focus=u.side==='ally'&&u.ownerName===player().name?e.playerFocusOn():null;
    const score=t=>dist(u,t)+(lineOfSight(u,t)?0:2)+(t.shell||!t.mundane?0:2)
      -(t.taunt?30:0)-(t===focus?12:0)-(t===s.target?1.4:0);
    let best=null,value=Infinity;
    for(const t of list){const n=score(t);if(n<value){best=t;value=n;}}
    s.target=best;s.targetAt=s.clock+360;return best;
  }
  function domainCounterIndex(u){
    const e=RT.eng,idx=e.nextDomainIndex(u);
    return idx>=0&&!e.domainStartReason(u,idx)&&!wardProtects(u)&&e.hostileDomainSureHits(u).length?idx:-1;
  }
  function ai(u,dt){
    const s=state(u),e=RT.eng;
    if(e.cfg.chapter?.locked&&!e.cfg.chapter.awake(e,u)){s.cast=null;s.target=null;return;}
    if(ordinaryCivilian(u)){if(u.alive&&!u.hidden)civilianAI(u,dt);return;}
    if(!u.alive||u.hidden||u.mundane||u.shell||u.judgePet||blocked(u)||u.buff.shadowDive||u.buff.courtSeal?.left>0){
      s.cast=null;return;
    }
    if(u._rtWardPending||impactActive(u))return;
    const target=aiTarget(u,s);
    if(!s.cast||s.cast.action?.special!=='domain'){
      const idx=domainCounterIndex(u);
      if(idx>=0){
        const a={name:'领域展开',special:'domain',domainIdx:idx,ap:60};
        const sk=npcSkill(a,u),t=timing(sk,u,'normal');
        s.walkRange=null;s.cast={name:sk.name,sk,action:a,target,until:s.clock+t.cast,cooldown:t.cooldown};
        return;
      }
    }
    if(!target){s.cast=null;if(u._worldHome&&zone(u)==='outer'){const h=u._worldHome;pursue(u,s.home||(s.home={fx:h.x,fz:h.z,zone:'outer'}),dt,1);}return;}
    if(s.cast){
      const c=s.cast;
      if(s.clock<c.until)return;
      s.cast=null;
      if(c.resolve){c.resolve();s.ready=s.clock+500;return;}
      const special=c.action.special,worldCast=['domain','ult','charge'].includes(special);
      const self=geometry(c.sk).shape==='self';
      if(special==='domain'&&e.domainStartReason(u,c.action.domainIdx??0)){
        s.decide=s.clock+180;return;
      }
      if(e.burned(u,c.sk.flag)||e.ampActive(u)&&e.ampBlocks(c.sk)||!worldCast&&e.skillCpCost(c.sk,u,0)>u.cp){
        s.decide=s.clock+180;return;
      }
      if(!worldCast&&!self&&!targets(c.sk,u).length){s.decide=s.clock+180;return;}
      withAttack(u,c.sk,function(hit){
        u._lockedTarget=hit[0]||target;
        push(e.execOne(u,c.action));emitFX(u,c.sk,hit);
      });
      s.ready=s.clock+(c.cooldown||1200);return;
    }
    if(s.clock<s.ready){pursue(u,target,dt,s.reach??.85);return;}
    if(s.clock<s.decide){pursue(u,target,dt,s.walkRange??s.reach??.85);return;}
    s.decide=s.clock+200;s.reach=approachRange(u);
    const ev=[];let a;
    u._actCount=0;u.ap=1000000;
    try{a=e.npcPickAction(u,ev,target);}catch(err){error(err);}
    push(ev);
    if(s.pendingSummon){s.cast={name:'念名召唤',until:s.clock+900*pace(u),resolve:s.pendingSummon};s.pendingSummon=null;return;}
    if(!a||a.special==='bfmove'){s.walkRange=Math.min(s.reach,.72);pursue(u,target,dt,s.walkRange);return;}
    if(a.kind==='melee'&&u._rtWardHands>=RT.rules.usableHands(u)&&u._rtWardHands>0)return;
    const sk=npcSkill(a,u),range=e.bfRangeOf(sk),aim=point(target),origin=point(u);
    u.dir=Math.atan2(aim.z-origin.z,aim.x-origin.x);
    if(geometry(sk).shape!=='self'&&!['domain','ult','charge'].includes(a.special)&&!targets(sk,u).length){
      s.walkRange=Math.min(s.reach,Math.max(.72,range.max*.8));pursue(u,target,dt,s.walkRange);return;
    }
    const timingNow=timing(sk,u,'normal');
    s.walkRange=null;s.cast={name:sk.name,sk,action:a,target,until:s.clock+timingNow.cast,cooldown:timingNow.cooldown};
  }

  function rtPacket(actor,target,key,dps,dt,apply){
    if(!(dps>0)||!(dt>0)||!actor||!target||!target.alive)return;
    actor._rtPackets=actor._rtPackets||Object.create(null);
    apply(dps*dt);
  }
  function rtDamage(e,source,target,dps,dt,key,label,ev){
    rtPacket(target,target,'dot:'+key,dps,dt,function(amount){
      var prev=e._rtContinuousHit;e._rtContinuousHit=true;
      try{e.dealDamage(source||target,target,amount,1,'tech',ev,label,false,false,true);}
      finally{e._rtContinuousHit=prev;}
    });
  }
  function rtContinuousDamage(dt,ev){
    var e=RT.eng;if(!e||!e.rtMode)return;
    var {effMidOf,DOT_POISON_K,DOT_GU_K,DOT_BURN_K,COMBAT_SCALE}=RT.rules;
    e.units.slice().forEach(function(target){
      if(!target.alive||target.shell)return;
      var b=target.buff||{};
      if(b.poison>0){var src=b.poisonFrom||target;rtDamage(e,src,target,Math.max(1,effMidOf(src)*DOT_POISON_K*b.poison/COMBAT_SCALE/2),dt,'poison','淀月毒素',ev);}
      if(b.gu>0){var src2=b.guFrom||target;rtDamage(e,src2,target,Math.max(1,effMidOf(src2)*DOT_GU_K*b.gu/COMBAT_SCALE/2),dt,'gu','蛊毒',ev);}
      if(b.burn&&(b.burn.left||0)>0){var src3=b.burn.from||target;rtDamage(e,src3,target,Math.max(1,effMidOf(src3)*DOT_BURN_K/COMBAT_SCALE/2),dt,'burn','灼烧',ev);}
    });
  }
  function rtShellPressure(dt,ev){
    var e=RT.eng,sh=e.shell,su=sh&&sh.unit;if(!su||!su.alive)return;
    var total=e.units.reduce(function(n,u){
      var f=u.domainField;if(!u.alive||u.side===su.side||!e.shellSureAttack(f)||e.cfg.chapter?.locked&&zone(u)==='outer'&&dist(u,su)>e.cfg.chapter.sight)return n;
      return n+su.maxHp*(zone(u)==='inner'?RT.rules.SHELL_PRESS_IN:RT.rules.SHELL_PRESS_OUT)*(f.tm||1)/2;
    },0);
    sh.press=total>0;
    su.hp=Math.max(0,su.hp-total*dt);
    if(su.hp<=.000001)e.collapseShell(ev,'结界外壳被开放式领域的必中击碎了');
  }
  const WARD_SPEC={simple:{label:'简易领域',radius:2.5,ms:200},misu:{label:'弥须葛笼',radius:1.2,ms:0}};
  function knowsWard(u,kind){
    const adv=RT.eng.fighterData(u)?.adv||u.adv;
    if(kind==='misu')return !!adv?.misu;
    return !!(adv?.simpleDomain||/日下部[篤笃]也|三輪霞|三轮霞|東堂葵|东堂葵|九十九由基|憂憂|忧忧/.test(u.name));
  }
  function stopWard(u,ev,reason){
    const w=u._rtWard;if(!w)return;
    u._rtWard=null;u._rtWardHands=0;
    ev.push({type:'skill',text:'【'+WARD_SPEC[w.kind].label+'】'+u.name+reason});
    RT.dirty=true;
  }
  function startWard(u,kind,automatic=false,elapsed=0){
    const spec=WARD_SPEC[kind];
    if(!spec||!u?.alive||!knowsWard(u,kind)||u._rtWardPending||kind==='simple'&&u.domainField||blocked(u)||stopped(u))return false;
    if(kind==='misu'&&!RT.eng.hasTwoSealHands(u))return false;
    const out=[];
    if(u._rtWard)stopWard(u,out,'收起了结界。');
    if(automatic&&u.isPlayer)RT.casting=null;
    if(!u.isPlayer)state(u).cast=null;
    u._rtWardPending={kind,automatic,at:RT.effectNow+spec.ms-elapsed,zone:zone(u)};
    if(!spec.ms)completeWard(u,out);
    push(out);RT.dirty=true;
    return true;
  }
  function completeWard(u,ev){
    const q=u._rtWardPending;if(!q||RT.effectNow+.001<q.at)return;
    u._rtWardPending=null;
    if(!u.alive||u.hidden||zone(u)!==q.zone||q.kind==='simple'&&u.domainField||blocked(u)||q.kind==='misu'&&!RT.eng.hasTwoSealHands(u))return;
    const a=point(u);
    u._rtWard={kind:q.kind,zone:q.zone,x:a.x,z:a.z,radius:WARD_SPEC[q.kind].radius,hp:1,openedAt:q.at};
    u._rtWardHands=q.kind==='misu'?2:0;
    ev.push({type:'skill',text:'【'+WARD_SPEC[q.kind].label+'】'+u.name+' 展开了结界。'});
    RT.dirty=true;
  }
  function toggleWard(kind){
    const p=player();
    if(RT.eng.cfg.chapter?.actionTime&&(RT.manualPause||document.hidden||panelOpen()))return;
    if(p._rtWard?.kind===kind){const ev=[];stopWard(p,ev,'收起了结界。');chapterAction(180);push(ev);paint();return;}
    if(p._rtWardPending?.kind===kind){p._rtWardPending=null;paint();return;}
    if(RT.casting||!startWard(p,kind))tip(kind==='misu'?'弥须葛笼需要两只可用的手，并且当前可以行动':'当前无法展开简易领域');
    else if(!p._rtWardPending)chapterAction(180);
    paint();
  }
  function hostileSure(u,fields){
    const e=RT.eng;
    return fields.filter(([a,f])=>{
      const o=f.att||a;
      return f.sureHit&&o.alive&&o.side!==u.side&&zone(o)===zone(u)&&
        (f.open||f.tier===4||f.shell&&e.inner&&zone(o)==='inner'||e.domainDistance(o,u)<=RT.rules.DOMAIN_BARRIER_R)&&
        !fields.some(([v])=>v.side!==o.side&&e.domainSureClash(a,v));
    });
  }
  function hasPendingAutoWard(u){
    if(!knowsWard(u,'simple')||u._rtWard||u.domainField||blocked(u)||stopped(u))return false;
    const fields=RT.eng.units.filter(o=>o.alive&&o.domainField).map(o=>[o,o.domainField]);
    return hostileSure(u,fields).some(([,f])=>!u._rtWardSeen?.has(f));
  }
  function wardContains(w,u){
    const a=point(u);return w.zone===zone(u)&&Math.hypot(a.x-w.x,a.z-w.z)<=w.radius+.001;
  }
  function wardProtects(u){
    if(!u?.alive||u.hidden||u.shell)return false;
    if(u._rtWard?.kind==='misu'&&RT.rules.usableHands(u)>=2)return true;
    return RT.wards.some(o=>o.alive&&o.side===u.side&&o._rtWard?.kind==='simple'&&wardContains(o._rtWard,u));
  }
  function updateWards(dt,ev){
    const e=RT.eng,fields=e.units.filter(u=>u.alive&&u.domainField).map(u=>[u,u.domainField]);
    for(const u of e.units){
      const w=u._rtWard;
      if(w&&(!u.alive||u.hidden||(w.kind==='misu'?RT.rules.usableHands(u)<2:zone(u)!==w.zone||u.domainField))){
        stopWard(u,ev,' 无法继续维持，结界解除。');
      }
      completeWard(u,ev);
      if(!u.alive||u.hidden||u.shell||u.mundane||!fields.length||!knowsWard(u,'simple'))continue;
      const threats=hostileSure(u,fields);
      if(!u.isPlayer&&!u._rtWard&&!u._rtWardPending&&domainCounterIndex(u)>=0)continue;
      const seen=u._rtWardSeen||(u._rtWardSeen=new WeakSet());
      if(threats.some(([,f])=>!seen.has(f))&&
        (u._rtWard||u._rtWardPending||startWard(u,'simple',true,dt*1000))){
        for(const [,f] of threats)seen.add(f);
      }
      completeWard(u,ev);
    }
    RT.wards=e.units.filter(u=>u._rtWard);
    // Pressure is tested against the fixed shell, even after its owner leaves it.
    for(const u of RT.wards){
      const w=u._rtWard;if(w.kind!=='simple')continue;
      const shell={side:u.side,zone:w.zone,fx:w.x,fz:w.z};
      const pressure=hostileSure(shell,fields).reduce((sum,[,f])=>sum+.30*Math.max(.35,f.tm||1),0);
      const activeDt=Math.max(0,Math.min(dt,(RT.effectNow-w.openedAt)/1000));
      w.hp-=pressure*activeDt;
      if(w.hp<=1e-6)stopWard(u,ev,' 的外壳被必中剥蚀殆尽。');
    }
  }
  function paintWards(){
    const p=player(),w=p._rtWard;
    for(const kind of Object.keys(WARD_SPEC)){
      const b=document.getElementById('rtWard-'+kind);if(!b)continue;
      const active=w?.kind===kind,arming=p._rtWardPending?.kind===kind;
      b.setAttribute('aria-pressed',String(active));
      const label=WARD_SPEC[kind].label+(arming?' · 展开中':active?kind==='simple'?' · '+Math.max(0,Math.ceil(w.hp*100))+'%':' · 维持中':'');
      if(b.textContent!==label)b.textContent=label;
    }
  }
  function installWardControls(tools){
    const row=document.createElement('div');row.id='rtWardTools';
    for(const kind of Object.keys(WARD_SPEC)){
      if(!knowsWard(player(),kind))continue;
      const b=document.createElement('button');b.type='button';b.id='rtWard-'+kind;b.onclick=()=>toggleWard(kind);row.append(b);
    }
    if(row.children.length)tools.after(row);
    return row;
  }
  function wardVisuals(viewZone){
    return RT.eng.units.filter(u=>u.alive&&!u.hidden&&u._rtWard&&(u._rtWard.kind==='misu'?zone(u):u._rtWard.zone)===viewZone).map(u=>{
      const w=u._rtWard,a=w.kind==='misu'?point(u):w;
      return {x:a.x,z:a.z,radius:w.radius,kind:w.kind,hp:w.hp};
    });
  }

  function rtContinuousDomain(dt,ev){
    var e=RT.eng;if(!e||!e.rtMode)return;
    var {effMidOf,skillTierOf,DOMAIN_BARRIER_R,COPY_SURE_HITS,DOMAIN_SURE_DRAWS,DOMAIN_SURE_SCALE}=RT.rules;
    e.units.slice().forEach(function(actor){
      if(!actor.alive||actor.shell)return;
      var f=actor.domainField;if(!f)return;
      var owner=f.att||actor,foeSide=f.side==='enemy'?'ally':'enemy';
      var open=!!(f.open||f.tier===4),R=f.art||{},avg=effMidOf(owner);
      if(R.selfHp)owner.hp=Math.max(1,owner.hp-owner.maxHp*R.selfHp*(f.tm||1)*dt/2);
      if(e.alive(foeSide).some(function(t){return t&&t.domainField&&e.domainSureClash(actor,t);}))return;
      var foes=e.alive(foeSide).filter(function(t){return t.alive&&!t.hidden&&!t.shell&&zone(t)===zone(owner)&&(!e.cfg.chapter?.locked||e.cfg.chapter.eligible(e,owner,t))&&(open||f.shell&&e.inner&&zone(owner)==='inner'||e.domainDistance(owner,t)<=DOMAIN_BARRIER_R);});
      foes.forEach(function(target){
        if(f.sureHit&&wardProtects(target))return;
        if(f.sureHit&&(R.court||R.kind==='judge')&&!target.mundane){
          if(target._rtWardPending)return;
          target.buff.courtSeal={left:2,field:f};
          if(target.isPlayer&&target._rtCourtField!==f){target._rtCourtField=f;target.buff.courtPending={role:'accused',judgeName:owner.name};}
          if(owner.isPlayer&&owner._rtCourtField!==f){owner._rtCourtField=f;owner.buff.courtPending={role:'judge'};}
        }
        if(f.flag==='inviolable'){
          if(target._summonHit){target._summonHit=false;target._rtLinkedCutLeft=2;}
          var cutTime=Math.min(dt,target._rtLinkedCutLeft||0);
          if(cutTime>0){
            target._rtLinkedCutLeft-=cutTime;
            var cut=Math.min(target.hp,target.maxHp*.04*(f.tm||1)*cutTime);target.hp-=cut;
            if(owner.side==='ally'&&target.side==='enemy'){target._dmgBy=target._dmgBy||{};target._dmgBy.ally=(target._dmgBy.ally||0)+cut;}
            if(target.hp<=0){e.kill(target,ev,owner);return;}
          }
        }
        function fieldPacket(key,dps,label,kind,pierce){
          rtPacket(f,target,key+':'+e.units.indexOf(target),dps,dt,function(amount){
            var old=e.sureHitOff, prev=e._rtContinuousHit;e.sureHitOff=!f.sureHit;e._rtContinuousHit={seconds:dt};
            try{
              var dealt=e.dealDamage(owner,target,amount,1,kind,ev,label,false,!!pierce,false);
              if(dealt>0&&R.punish&&target.alive){target.hp=Math.max(0,target.hp-dealt*R.punish*(f.tm||1));if(!target.hp)e.kill(target,ev,owner);}
            }finally{e.sureHitOff=old;e._rtContinuousHit=prev;}
          });
        }
        if(f.per>0&&!(R.kind==='copy'&&f.pick&&f.pickMode==='skill'&&f.pickSkill))fieldPacket('field',f.per*(f.hits||1)/2,'领域【'+f.name+'】·平滑DPS','domain',R.pierce||owner.buff&&owner.buff.ultPierce);
        if(f.sureHit&&R.kind==='copy'&&f.pick&&f.pickMode==='skill'&&f.pickSkill){
          var selected=(typeof skillTierOf==='function')?skillTierOf(f.pick,f.pickSkill):null;
          var mult=(selected&&selected.mult&&selected.mult[0])||1,kind=(selected&&selected.kind)||'tech';
          fieldPacket('copy-skill:'+f.pick+':'+f.pickSkill,avg*mult*COPY_SURE_HITS/2,'领域必中·'+f.pickSkill+'·平滑DPS',kind,true);
        }
        if(f.sureHit&&f.sure&&f.sure.mode==='moves'&&f.sure.moves&&f.sure.moves.length){
          var pool=f.sure.moves,total=pool.reduce(function(s,m){return s+Math.max(1,m.w);},0);
          var expected=pool.reduce(function(s,m){var sk=(typeof skillTierOf==='function')?skillTierOf(f.flag||owner.flag||actor.flag||'',m.name):null;return s+Math.max(1,m.w)*((sk&&sk.mult&&sk.mult[0])||m.mult||1);},0)/Math.max(1,total);
          var draws=f.sure.drafts||DOMAIN_SURE_DRAWS,dps=avg*expected*DOMAIN_SURE_SCALE*(f.tm||1)*draws/2;
          fieldPacket('sure-moves',dps,'领域必中·平滑DPS','domain',true);
        }
      });
    });
  }
  function rtHeal(e,source,target,ratio,dt,label,ev){
    if(!target||!target.alive||target.shell||target.hp<=0||target.buff&&target.buff.noHeal||target.hp>=target.maxHp)return 0;
    target._rtHealAcc=target._rtHealAcc||Object.create(null);
    target._rtHealAcc[label]=(target._rtHealAcc[label]||0)+target.maxHp*Math.max(0,ratio)*dt;
    var whole=Math.floor(target._rtHealAcc[label]+.000000001);if(whole<=0)return 0;
    target._rtHealAcc[label]-=whole;
    var h=Math.min(target.maxHp-target.hp,whole);if(h<=0)return 0;
    target.hp+=h;target._rtHealLog=(target._rtHealLog||0)+h;
    var threshold=Math.max(1,Math.round(target.maxHp*.01));
    if(target._rtHealLog>=threshold){var shown=target._rtHealLog;target._rtHealLog=0;ev.push({type:'heal',from:source&&source.name||target.name,to:target.name,label:label,text:'【'+label+'】'+target.name+' 平滑恢复 '+shown+' 点生命。',heal:shown});}
    return h;
  }
  function rtPay(actor,ratio,dt){
    if(!actor||RT.rules.cpIsFree(actor))return true;
    actor._rtPaidHealing=true;
    actor._rtCpAcc=(actor._rtCpAcc||0)+RT.rules.ceMaintenance(actor,(actor.maxCp||0)*Math.max(0,ratio))*dt;
    var cost=Math.floor(actor._rtCpAcc+.000000001);if(cost<=0)return true;
    if(actor.cp<cost){actor._rtCpAcc=0;return false;}
    actor._rtCpAcc-=cost;actor.cp-=cost;return true;
  }
  function rtContinuousHealing(dt,ev){
    var e=RT.eng;if(!e||!e.rtMode)return;
    var {REVERSE_HEAL_PER_ACT,REVERSE_COST_PER_ACT}=RT.rules;
    e.units.slice().forEach(function(actor){
      if(!actor.alive||actor.shell)return;
      var b=actor.buff||{},brain=e.reverseEfficiency(actor),fatigue=(e.effectNow||0)>240000?.25:1;
      if(!b.noHeal){
        var cr=e.curseHealingRate(actor);
        if(cr>0&&(actor.hp<actor.maxHp||e.hasLimbTrauma(actor))&&rtPay(actor,RT.rules.CURSE_HEAL_COST,dt)){
          rtHeal(e,actor,actor,cr,dt,'咒灵·咒力重构',ev);
          e.restoreLimbTrauma(actor,ev,dt*1000);
        }
        if(actor.skills&&actor.skills.regen){
          if(actor.skills.regenCap&&fatigue===1){actor._rtRegenCapAcc=(actor._rtRegenCapAcc||0)+actor.maxHp*actor.skills.regenCap/2*dt;var inc=Math.floor(actor._rtRegenCapAcc);if(inc>0){actor._rtRegenCapAcc-=inc;actor.maxHp+=inc;actor.hp+=inc;}}
          rtHeal(e,actor,actor,actor.skills.regen*fatigue/2,dt,'再生',ev);
        }
        if(e.hasFlag(actor,'idleTrans'))rtHeal(e,actor,actor,.05,dt,'无为转变',ev);
        if(e.hasFlag(actor,'sugar'))rtHeal(e,actor,actor,.025,dt,'糖分补给',ev);
        if(e.hasFlag(actor,'jackpot')&&actor.domainField&&actor.domainField.flag==='jackpot')rtHeal(e,actor,actor,.075,dt,'坐杀博徒',ev);
        if(e.hasFlag(actor,'grow'))rtHeal(e,actor,actor,.05,dt,'生长术式',ev);
        if(e.hasFlag(actor,'sage'))rtHeal(e,actor,actor,.15,dt,'仙人模式',ev);
        if(b.fateType==='heal')rtHeal(e,actor,actor,.05,dt,'治愈契约',ev);
        var selfRatio=actor.deerAura?(actor.reverseHealRatio==null?.10:actor.reverseHealRatio):actor.possess&&actor.possess.kind==='heal'?.10:0;
        if(selfRatio&&!(actor.deerSelfOnly&&actor._rtWheelHealRemaining>0)&&brain>0&&(actor.hp<actor.maxHp||e.hasLimbTrauma(actor))&&rtPay(actor,.02,dt)){
          rtHeal(e,actor,actor,selfRatio*brain,dt,'超高能反转·自愈',ev);e.restoreLimbTrauma(actor,ev,dt*1000*brain);
        }
      }
      if(!b.noHeal&&e.hasFlag(actor,'flowerField'))e.alive(actor.side).forEach(function(t){rtHeal(e,actor,t,.025,dt,'森林·养分回流',ev);});
      var aura=e.units.find(function(u){return u.alive&&u.side===actor.side&&((u.deerAura&&!u.deerSelfOnly)||(u.possess&&u.possess.kind==='heal'));});
      if(!b.noHeal&&actor===aura)e.alive(actor.side).filter(function(t){return t!==actor&&!t.shell&&e.reverseOutCanHeal(t)&&!t.buff.noHeal&&t.hp<t.maxHp;}).forEach(function(t){if(brain>0&&rtPay(actor,.02,dt))rtHeal(e,actor,t,.05*brain,dt,'超高能反转·外放',ev);});
      if(!b.noHeal&&!actor.innateReverse&&!actor.deerAura&&!(actor.possess&&actor.possess.kind==='heal')&&!e.cfg.versus&&actor.reverse&&RT.rules.combatSpecies(actor)!=='curse'){
        var hf=(e.effectNow||0)>240000?.25:1,gojo=actor.name==='五条悟'?2:1,rr=REVERSE_HEAL_PER_ACT*hf*gojo*brain;
        var allies=actor.isPlayer&&e.cfg.player&&e.cfg.player.adv&&e.cfg.player.adv.rctOut?e.alive(actor.side).filter(function(t){return t!==actor&&!t.shell&&e.reverseOutCanHeal(t)&&!t.buff.noHeal&&t.hp<t.maxHp;}):[];
        if(brain>0&&(actor.hp<actor.maxHp||e.hasLimbTrauma(actor)||allies.length)&&rtPay(actor,REVERSE_COST_PER_ACT,dt)){
          e.restoreLimbTrauma(actor,ev,dt*1000*brain);
          rtHeal(e,actor,actor,rr,dt,'反转术式',ev);
          allies.forEach(function(t){rtHeal(e,actor,t,rr*.6,dt,'反转术式·外放',ev);});
        }
      }
      if(actor._rtWheelHealRemaining>0){
        var activeMs=Math.min(dt*1000,Math.max(0,200-(actor._rtWheelHealElapsed||0)));
        if(activeMs>0){actor._rtWheelHealElapsed=(actor._rtWheelHealElapsed||0)+activeMs;rtHeal(e,actor,actor,.5,activeMs/1000,'适应法盘·自愈',ev);}
        if(actor._rtWheelHealElapsed>=200-.001){actor._rtWheelHealRemaining=0;actor._rtWheelHealElapsed=0;}
      }
    });
  }

  function effects(){
    var e=RT.eng,out=[];RT.effectPass=true;RT.roundEffects=true;
    try{out=out.concat(e.endRound());if(!e.ended)out=out.concat(e.beginRound());}
    finally{RT.roundEffects=false;RT.effectPass=false;e.phase='plan';e.awaitingPlayer=true;sync();}
    push(out.filter(function(ev){return !/第 \d+ 回合/.test(ev.text||'');}));
  }
  function inputVector(){var k=RT.keys,x=RT.stick.x+(k.d||k.arrowright?1:0)-(k.a||k.arrowleft?1:0),z=RT.stick.y+(k.s||k.arrowdown?1:0)-(k.w||k.arrowup?1:0),n=Math.hypot(x,z);if(n>1){x/=n;z/=n;}return {x:x,z:z};}
  function tick(dt,force){
    if(!RT.on||RT.finished)return;var e=RT.eng,p=player();sync();if(e.ended){finish();return;}
    if(p.buff.courtPending&&p.buff.courtPending.role==='accused'&&!panelOpen()){clearInput();privatePanel('openCourt','accused');}
    var v=inputVector(),wants=!!(v.x||v.z),paused=RT.manualPause||document.hidden||panelOpen()||RT.ui._introDone===false;
    const chapter=e.cfg.chapter?.actionTime?e.cfg.chapter:null;
    const waiting=!!RT.keys[' ']||RT.waiting;
    faceTarget();
    if(chapter&&!paused){
      RT.moving=false;
      if(chapter.travel){
        if(wants||waiting||RT.casting||stopped(p)||blocked(p)||impactActive(p))stopChapterTravel(chapter,'寻路已中断');
        else {v=chapterTravelVector(chapter,e,p);wants=!!v.limit;}
      }
      if(wants&&!stopped(p)&&!blocked(p)&&!impactActive(p)){
        RT.dir=Math.atan2(v.z,v.x);
        const sprint=zone(p)==='outer'&&!chapter.active&&!RT.casting&&!e.alive('enemy').some(n=>chapter.visible(e,n))?2.4:1;
        const step=(1.8+speed(p)*.075)*dt*clockRate(p)*voidMobility(p)*sprint;
        const travelStep=Math.min(step,v.limit??Infinity),ox=p.fx,oz=p.fz;
        RT.moving=move(p,v.x*travelStep,v.z*travelStep);
        if(chapter.travel&&v.limit){const progress=(p.fx-ox)*v.x+(p.fz-oz)*v.z;chapter.travel.blocked=progress<travelStep*.4?chapter.travel.blocked+1:0;}
      }
      p.dir=RT.dir;
    }
    RT.active=!paused&&(chapter?(RT.moving||!!RT.casting||!!p._rtWardPending&&!p._rtWardPending.automatic||RT.chapterActionMs>0||waiting||!!force):
      !!force||wants||!!RT.casting||!!p._rtWardPending||hasPendingAutoWard(p)||[...RT.states.values()].some(s=>s.impact)||waiting||RT.ui.auto);
    if(!RT.active)return;
    if(chapter){RT.chapterActionMs=Math.max(0,RT.chapterActionMs-dt*1000);chapter.advanceClock(dt*1000);}
    var enemy=e.alive('enemy').filter(u=>!e.cfg.chapter?.locked||e.cfg.chapter.visible(e,u)),avg=enemy.reduce(function(n,u){return n+speed(u);},0)/(enemy.length||1);
    RT.relSpeed=clamp(speed(p)/Math.max(1,avg),.5,2.5);RT.worldScale=1/RT.relSpeed;
    if(!stopped(p))RT.now+=dt*1000*clockRate(p);RT.time=RT.now/1000;e.now=RT.now;
    var worldElapsed=timeStopper()?0:dt*1000,timed=[];
    RT.effectNow+=worldElapsed;e.effectNow=RT.effectNow;
    if(worldElapsed){e.updateDomainClashes(RT.effectNow,timed);updateWards(worldElapsed/1000,timed);e.advanceUnlimitedVoid(worldElapsed,timed);}
    e.units.forEach(function(u){if(!u._rtVacant&&!stopped(u)){state(u).clock+=dt*1000*clockRate(u);if(u.alive)timedEffects(u);}});
    advanceImpacts(dt);
    if(!chapter){if(!stopped(p)&&!blocked(p)&&!impactActive(p)&&wants){RT.dir=Math.atan2(v.z,v.x);var step=(1.8+speed(p)*.075)*dt*clockRate(p)*voidMobility(p);RT.moving=move(p,v.x*step,v.z*step);}else RT.moving=false;p.dir=RT.dir;}
    if(!chapter&&RT.ui.auto&&!RT.casting&&!blocked(p)&&!stopped(p)&&!impactActive(p))autoPlayer(dt*clockRate(p));
    faceTarget();
    if(e.cfg.chapter?.locked)e.cfg.chapter.update(e,timed,worldElapsed/1000);
    if(RT.casting&&!stopped(p)){if(blocked(p)){tip('受到控制，蓄力被打断');RT.casting=null;}else if(RT.now+.001>=RT.casting.t0+RT.casting.dur)release();}
    e.units.slice().forEach(function(u){if(!u.isPlayer&&!u._rtVacant&&!e.ended&&!stopped(u))ai(u,dt*clockRate(u));});
    if(worldElapsed){
      sync();
      e.units.slice().forEach(function(u){
        if(!u.alive)return;
        if(u.makora)e.makoraWheel(u,timed);
        e.timedHealing(u,RT.effectNow,timed,worldElapsed);
      });
      var elapsedSec=worldElapsed/1000;
      rtContinuousDamage(elapsedSec,timed);
      rtContinuousDomain(elapsedSec,timed);
      rtShellPressure(elapsedSec,timed);
      e.units.forEach(function(u){u._rtPaidHealing=false;});
      rtContinuousHealing(elapsedSec,timed);
      e.units.forEach(function(u){
        if(!u.alive||u.shell||!RT.rules.infinityReady(u,e)){u._rtInfinityDebt=0;return;}
        var rate=RT.rules.infinityUpkeep(u,e)/2;
        var due=(u._rtInfinityDebt||0)+rate*elapsedSec,cost=Math.floor(due+.000001);
        if(u.cp<cost||rate>0&&u.cp<=0){u.buff.infinityOff=true;u._rtInfinityDebt=0;return;}
        u.cp-=cost;u._rtInfinityDebt=due-cost;u.buff.infinityOff=false;
      });
      e.units.forEach(function(u){
        if(!u.alive||u.shell||u.cp>=u.maxCp||u._rtPaidHealing)return;
        u._rtCpRegen=(u._rtCpRegen||0)+u.maxCp*RT.rules.RT_ECONOMY.cpRegen*elapsedSec;
        var gain=Math.floor(u._rtCpRegen+.000001);
        u._rtCpRegen-=gain;u.cp=Math.min(u.maxCp,u.cp+gain);
      });
    }
    push(timed);flushBattleLog(false);
    // Shared effect periods use the battle clock. A domain's own speed buff must
    // never extend its lifespan; relative slowdown applies to NPC action clocks.
    if(!timeStopper())RT.effectClock+=dt*1000;while(RT.effectClock+.001>=CFG.effectMs&&!e.ended){RT.effectClock=Math.max(0,RT.effectClock-CFG.effectMs);effects();}
    if(e.cfg.chapter)e.cfg.chapter.stash(e);
    var ev=[];e.checkEnd(ev);if(ev.length)push(ev);if(e.ended)finish();
  }
  function autoPlayer(dt){
    var p=player(),t=lockedTarget()||foes(p).sort(function(a,b){return dist(p,a)-dist(p,b);})[0];if(!t)return;
    RT.dir=Math.atan2(t.fz-p.fz,t.fx-p.fx);p.dir=RT.dir;
    var st=state(p);if(st.clock<(st.autoAt||0)){pursue(p,t,dt,st.autoRange);return;}st.autoAt=st.clock+160;
    var options=(p.skillBar||[]).filter(function(s){return (!s.special||s.special==='rctOut')&&s.scope!=='self'&&!preflight(s,'normal')&&targets(s,p).length;});
    var sk=RT.eng.rtRankMove(p,options.map(s=>({m:s.name,cfg:s})),t)?.cfg;
    if(sk)startCast(sk,'normal',{});else{st.autoRange=.72;pursue(p,t,dt,st.autoRange);}
  }
  function frame(ts){
    if(!RT.on)return;var dt=Math.min(.1,Math.max(0,(ts-(RT.last||ts))/1000));RT.last=ts;RT.accumulator+=dt*clamp(RT.ui.speed||1,1,5);
    try{while(RT.accumulator>=CFG.step&&RT.on){tick(CFG.step);RT.accumulator-=CFG.step;}}catch(e){error(e);RT.manualPause=true;clearInput();}
    if(RT.on){paint();RT.raf=requestAnimationFrame(frame);}
  }
  function clearInput(){RT.keys={};RT.stick={x:0,y:0};RT.waiting=false;RT.moving=false;if(RT.dom)RT.dom.knob.style.transform='';}
  function stopChapterTravel(ch,message){
    ch.travel=null;ch.notice=message||'';
    if(ch.travelButton){ch.travelButton.textContent='前往';ch.travelButton.setAttribute('aria-pressed','false');}
  }
  function travelThreat(ch,e,p){
    return !!ch.active||zone(p)!=='outer'||e.units.some(u=>u!==p&&u.alive&&!u.hidden&&!u.shell&&u.side!==p.side&&zone(u)===zone(p)&&dist(p,u)<=11);
  }
  function setupChapterTravel(ch,e,select){
    const b=document.createElement('button');b.type='button';b.className='btn mini ghost';b.id='chapterGo';b.textContent='前往';b.title='自动寻路至所选地点附近';b.setAttribute('aria-pressed','false');select.after(b);ch.travelButton=b;
    b.onclick=()=>{
      if(ch.travel){stopChapterTravel(ch,'寻路已取消');return;}
      const goal=ch.points.find(q=>q.id===select.value)||ch.scenes?.byId.get(select.value);
      if(!goal){ch.notice='请先选定地点';return;}
      if(RT.manualPause||panelOpen()||document.hidden||RT.casting||travelThreat(ch,e,e.player)){ch.notice='当前不能开始寻路';return;}
      ch.travel={target:goal,path:null,index:0,blocked:0,retries:0};ch.notice='正在前往 · '+goal.label;
      b.textContent='停止寻路';b.setAttribute('aria-pressed','true');
    };
  }
  function chapterTravelVector(ch,e,p){
    const idle={x:0,z:0},r=ch.travel,pt=point(p),distTo=q=>Math.hypot(pt.x-q.x,pt.z-q.z);
    const stop=msg=>{stopChapterTravel(ch,msg);return idle;};
    if(travelThreat(ch,e,p))return stop('接敌 · 寻路中断');
    let next=r.target,transfer=false;
    if(ch.scene){next=ch.scene.exit;transfer=true;}
    else if(ch.terrain.isStation&&ch.terrain.isStation(pt.x,pt.z)!==ch.terrain.isStation(next.x,next.z)){
      next=ch.points.find(q=>q.id===(ch.terrain.isStation(pt.x,pt.z)?'loc:up':'loc:down'));transfer=true;
    }
    if(!next)return stop('没有可用的出入口');
    if(distTo(next)<=2.05){
      if(!transfer)return stop('已抵达 · '+r.target.label);
      const ev=[];if(!ch.engage(e,ev,next))return stop(ch.notice&& !ch.notice.startsWith('正在前往')?ch.notice:'出入口暂不可通行');
      push(ev);chapterAction(280);r.path=null;r.retries=r.blocked=0;return idle;
    }
    if(r.blocked>=4){if(++r.retries>2)return stop('通道被占用 · 寻路停止');r.path=null;r.blocked=0;}
    if(!r.path||r.leg!==next.id){
      // A forbidden destination cannot be reached by approaching from the other side.
      const gate=ch.crossing?.(p,pt.x,pt.z,next.x,next.z),mid=ch.terrain.origin;
      if(gate?.r&&!ch.scene&&!ch.terrain.isStation?.(pt.x,pt.z)&&
        (Math.hypot(pt.x-mid,pt.z-mid)<=gate.r)!==(Math.hypot(next.x-mid,next.z-mid)<=gate.r))return stop(gate.id+' 帐 · '+gate.rule);
      const nearby=e.units.filter(u=>u!==p&&u.alive&&!u.hidden&&zone(u)===zone(p)&&dist(p,u)<18).map(point);
      r.path=ch.planRoute(p,pt,next,{avoid:(x,z)=>nearby.some(q=>Math.abs(q.x-x)<.7&&Math.abs(q.z-z)<.7&&Math.hypot(q.x-x,q.z-z)<.66)});
      r.index=0;r.leg=next.id;
      if(!r.path)return stop('没有可通行的路线');
    }
    while(r.index<r.path.length&&distTo(r.path[r.index])<.075)r.index++;
    const q=r.path[r.index];if(!q)return stop(distTo(next)<2.15?'已抵达 · '+r.target.label:'通道受阻 · 寻路停止');
    const d=distTo(q);return {x:(q.x-pt.x)/d,z:(q.z-pt.z)/d,limit:d};
  }
  function paint(){
    if(RT.eng?.cfg.chapter)paintChapter(RT.eng);
    if(!RT.dom)return;paintWards();paintDomainControl();var c=RT.casting,d=RT.dom;d.cast.style.display=c?'block':'none';
    if(c){var q=clamp((RT.now-c.t0)/c.dur,0,1),wi=Math.min((c.words||[]).length-1,Math.floor(q*(c.words||[]).length));d.fill.style.width=q*100+'%';d.castText.textContent=c.name+' · '+(c.words&&c.words[wi]||(c.seal?'结印':'蓄力'))+' · '+Math.max(0,(c.dur-RT.now+c.t0)/1000).toFixed(1)+'秒';}
    var stop=timeStopper();d.status.textContent=(RT.manualPause?'已暂停':stop?(stop.isPlayer?'你的':'敌方')+'时间暂停':RT.active?'时间流动':'时停思考')+' · '+RT.time.toFixed(1)+'秒 · 世界 ×'+RT.worldScale.toFixed(2);
    d.pause.textContent=RT.manualPause?'继续':'暂停';d.arrow.style.transform='rotate('+(RT.dir*180/Math.PI+90)+'deg)';if(RT.tipUntil<=RT.now)d.tip.textContent='';
    if(RT.dirty||RT.now-(RT.lastRender||0)>250){RT.lastRender=RT.now;RT.dirty=false;try{RT.ui.render();RT.ui.renderSkillBar();}catch(e){error(e);}}
    document.querySelectorAll('#modalBox .rt-skill').forEach(function(card){
      var id=card.dataset.rt||card.dataset.sx||card.dataset.bx||card.dataset.cpx,sk=skill(id);if(!sk)return;
      if(sk.special==='bfmove'||sk.special==='filler'){card.style.display='none';return;}
      var left=cooldownLeft(cooldownKey(sk)),t=timing(sk,player(),'normal'),g=geometry(sk),meta=card.querySelector('.meta');
      if(meta)meta.textContent='冷却 '+(left?cooldownText(left):(t.cooldown/1000).toFixed(1))+'秒 · 蓄力 '+(t.cast/1000).toFixed(2)+'秒 · 咒力 '+RT.eng.skillCpCost(sk,player(),0)+' · '+({cone:'前方锥形',circle:'圆形范围',line:'前方直线',self:'自身'}[g.shape])+' '+(g.max>=99?'∞':g.max);
      card.classList.toggle('is-na',!!preflight(sk,'normal'));card.disabled=false;card.style.opacity=left?'.48':'';var billing=RT.eng.skillCpCost(sk,player(),0),raw=RT.rules.ceQuote(player(),RT.eng.cardGain(sk,0));
      card.title=preflight(sk,'normal')||(billing&&raw.base?'咒力 '+billing+'（基础 '+raw.base+'，含转换损耗）':'按当前朝向施放');card.setAttribute('role','button');card.tabIndex=0;
    });
    document.querySelectorAll('#modalBox .rt-borrow-head,#modalBox .rt-shadow-head').forEach(function(el){el.textContent=describe(el.textContent);});
  }
  function chapterAction(ms){if(RT.eng.cfg.chapter?.actionTime)RT.chapterActionMs=Math.max(RT.chapterActionMs,ms);}
  function chapterControls(e){
    var ch=e.cfg.chapter,interact=document.getElementById('chapterInteract'),select=document.getElementById('chapterPoints');
    for(var p of ch.points){
      var opt=document.createElement('option');opt.value=p.id;opt.textContent=p.label;select.append(opt);
    }
    if(ch.scenes?.sites?.length){
      const group=document.createElement('optgroup');group.label='建筑场景';
      for(const p of ch.scenes.sites)group.append(new Option(p.label,p.id));
      select.append(group);
    }
    select.selectedIndex=-1;
    setupChapterTravel(ch,e,select);
    interact.onclick=function(){if(RT.manualPause||panelOpen()||RT.casting)return;var ev=[];if(!document.hidden&&ch.engage(e,ev,ch.nearest(e,select.value))){chapterAction(280);push(ev);sync();}};
    listen(window,'keydown',function(ev){if(ev.key.toLowerCase()==='e'&&!ev.repeat&&!/INPUT|TEXTAREA|SELECT/.test(ev.target.tagName))interact.click();});
    if(ch.scope==='bridge')document.getElementById('chapterSkip').hidden=true;
    document.getElementById('chapterSkip').onclick=function(){if(!RT.manualPause&&!document.hidden&&!panelOpen()&&!RT.casting&&ch.skipClock(30))ch.checkpoint(e);};
    var advance=document.getElementById('chapterExit');
    advance.textContent=ch.scope==='bridge'?'结束调查':ch.scope==='shibuya'?'结束涩谷事变':'推进至次日';
    if(ch.scope==='shibuya')advance.title='午夜后可在脱离交战和领域时收束本章';
    advance.onclick=async function(){
      if(RT.manualPause||document.hidden||panelOpen()||RT.casting||ch.advancing||!ch.canAdvance(e))return;
      ch.advancing=true;
      try{
        if(await ch.advanceInPlace(e))return;
        if(!RT.on||RT.eng!==e)return;
        ch.exitReason='advance';e.result='flee';e.ended=true;finish();
      }catch(err){error(err);}finally{ch.advancing=false;}
    };
    const makeMap=(id,width,label)=>{
      const canvas=document.createElement('canvas');
      const ratio=ch.terrain.roads?(id==='chapterAtlasCanvas'?.875:1):ch.terrain.rows/ch.terrain.cols;
      canvas.id=id;canvas.width=width;canvas.height=Math.round(width*ratio);
      canvas.setAttribute('role','img');canvas.setAttribute('aria-label',label);
      return canvas;
    };
    const host=document.getElementById('bfMap'),radar=makeMap('chapterRadar',192,'邻近单位与章节地形');
    radar.style.cssText='position:absolute;left:10px;top:110px;width:min(24%,124px);height:auto;z-index:29;pointer-events:none;border:1px solid #829ba4;background:#111b22;visibility:visible';
    host.append(radar);
    const toggle=document.getElementById('chapterOverview'),atlas=document.createElement('section');
    atlas.id='chapterAtlas';atlas.hidden=true;atlas.setAttribute('aria-label','章节全图');
    atlas.style.cssText='position:absolute;inset:4px;z-index:46;background:#10171bf5;padding:8px;overflow:auto;border:1px solid #829ba4;border-radius:5px;text-align:center;overscroll-behavior:contain;container-type:size';
    const close=document.createElement('button');
    close.type='button';close.className='btn mini ghost';close.textContent='关闭地图';
    const big=makeMap('chapterAtlasCanvas',768,'章节总览');
    big.style.cssText='display:block;margin:6px auto 0;width:min(100%,calc((100cqh - 40px) * '+(ch.terrain.cols/ch.terrain.rows)+'));height:auto;border:1px solid #687674;cursor:crosshair;visibility:visible';
    atlas.append(close,big);host.append(atlas);
    if(ch.terrain.roads){
      atlas.classList.add('shibuya-atlas');
      close.classList.add('shibuya-atlas-close');
      const bar=document.createElement('header');bar.className='shibuya-atlas-bar';
      const title=document.createElement('div');title.className='shibuya-atlas-title';title.textContent='涩谷 · 实地战图';
      const tabs=document.createElement('div');tabs.className='shibuya-atlas-tabs';tabs.setAttribute('role','group');tabs.setAttribute('aria-label','地图范围');
      const site=document.createElement('select');site.id='shibuyaAtlasSite';site.setAttribute('aria-label','标记建筑地标');
      site.append(new Option('建筑地标',''),...(ch.scenes?.sites||[]).map(q=>new Option(q.label,q.id)));
      site.hidden=!ch.scenes?.sites?.length;
      const mapOptions={mode:'all',focus:null,tabs,site};
      ch.atlasOptions=mapOptions;
      const choose=(mode,focus=null)=>{
        mapOptions.mode=mode;mapOptions.focus=focus;
        if(!focus)site.value='';
        for(const b of tabs.children){const selected=b.dataset.mode===mode;b.setAttribute('aria-pressed',String(selected));}
        paintChapter(e);
      };
      mapOptions.choose=choose;
      for(const [mode,name] of [['all','全区'],['core','帐内'],['station','车站地下'],['room','当前室内']]){
        const b=document.createElement('button');b.type='button';b.className='btn mini ghost';b.textContent=name;
        b.dataset.mode=mode;b.hidden=mode==='room';b.setAttribute('aria-pressed',String(mode==='all'));b.onclick=()=>choose(mode);tabs.append(b);
      }
      site.onchange=()=>{
        const q=(ch.scenes?.sites||[]).find(p=>p.id===site.value);
        if(q){select.value=q.id;choose('focus',q);return;}
        const selected=ch.scenes?.sites?.some(p=>p.id===select.value);if(selected)select.selectedIndex=-1;
        choose('all');
      };
      bar.append(title,close,tabs,site);atlas.prepend(bar);
      const caption=document.createElement('div');caption.id='shibuyaAtlasCaption';caption.className='shibuya-atlas-caption';
      atlas.append(caption);
      const key=document.createElement('div');key.id='curtainLegend';key.style.cssText='display:flex;justify-content:center;gap:3px 12px;flex-wrap:wrap;font:12px/1.5 sans-serif';
      const credit=document.createElement('a');credit.href='https://www.openstreetmap.org/copyright';credit.target='_blank';credit.rel='noopener';credit.textContent='街网 © OpenStreetMap contributors · ODbL';credit.style.cssText='font-size:11px;color:#c4d3cd';
      atlas.append(key,credit);
      big.style.width='min(100%,max(180px,calc((100cqh - 126px) * '+(big.width/big.height)+')))';
      big.classList.add('shibuya-atlas-map');
    }
    const show=open=>{
      atlas.hidden=!open;toggle.setAttribute('aria-expanded',String(open));
      clearInput();
      if(open){
        if(ch.scene)ch.atlasOptions?.choose('room');
        else if(ch.terrain.isStation?.(e.player.fx,e.player.fz))ch.atlasOptions?.choose('station');
        close.focus();
      }else toggle.focus();
    };
    toggle.onclick=()=>show(atlas.hidden);
    close.onclick=()=>show(false);
    listen(window,'keydown',ev=>{if(ev.key==='Escape'&&!atlas.hidden){ev.preventDefault();show(false);}});
    big.onclick=ev=>{
      const rec=big.getBoundingClientRect(),V=ch.atlasOptions?.view;
      const px=(ev.clientX-rec.left)*big.width/rec.width,py=(ev.clientY-rec.top)*big.height/rec.height;
      if(V?.mode==='room')return;
      const x=V?V.x+(px-V.left)/V.scale:px*ch.terrain.cols/big.width;
      const z=V?V.z+(py-V.top)/V.scale:py*ch.terrain.rows/big.height;
      const list=ch.atlasOptions?[...ch.points,...(ch.scenes?.sites||[])]:ch.points;
      const p=list.reduce((a,b)=>!a||Math.hypot(b.x-x,b.z-z)<Math.hypot(a.x-x,a.z-z)?b:a,null);
      if(p&&Math.hypot(p.x-x,p.z-z)<(V?Math.max(6,13/V.scale):12)){select.value=p.id;RT.dirty=true;show(false);}
    };
    select.onchange=function(){if(ch.travel&&ch.travel.target.id!==select.value)stopChapterTravel(ch,'目标已更改');RT.dirty=true;};
    var save=document.createElement('button');save.type='button';save.className='btn mini ghost';
    save.id='chapterSave';save.textContent='保存进度';advance.before(save);
    save.onclick=function(){tip(ch.checkpoint(e)===false?'无法保存地图进度':'地图进度已保存');};
    if(ch.scope==='cg'){
      const travel=document.createElement('select');travel.id='chapterTravel';travel.setAttribute('aria-label','前往其他结界');
      advance.before(travel);
      travel.onchange=function(){
        const value=travel.value;travel.value='';
        if(!value||RT.manualPause||document.hidden||panelOpen()||RT.casting||ch.advancing)return;
        if(!ch.transfer(e,Number(value))){tip('今天已没有可用的通行行动');return;}
        e.result='flee';e.ended=true;finish();
      };
    }
    listen(window,'beforeunload',function(){ch.checkpoint(e);});
  }
  function shibuyaMap(e,canvas,isAtlas,selected){
    const ch=e.cfg.chapter,T=ch.terrain,opts=ch.atlasOptions,pos=point(e.player);
    const stationRooms=ch.atlasStationRooms??=T.ground.filter(q=>q.kind==='metro');
    const station=T.stationBounds||stationRooms.reduce((b,r)=>b?{x:Math.min(b.x,r.x),z:Math.min(b.z,r.z),x2:Math.max(b.x2,r.x2),z2:Math.max(b.z2,r.z2)}:r,null);
    const playerUnderground=T.isStation?.(pos.x,pos.z);
    const inside=ch.scene,
      mode=isAtlas?opts.mode:inside?'room':playerUnderground?'station':'local',
      room=mode==='room'&&inside,
      isSurface=mode!=='station'&&mode!=='room';
    const O=Number(T.origin),M=T.meters||T.metersPerUnit||2;
    const fx=opts.focus?.x??pos.x,fz=opts.focus?.z??pos.z;
    let [x,z,w,h]=mode==='core'?[O-219,O-219,438,438]:
      mode==='focus'?[fx-92,fz-74,184,148]:
      room?[room.terrain.offsetX,room.terrain.offsetZ,room.terrain.cols,room.terrain.rows]:
      mode==='station'&&station?[station.x-10,station.z-10,station.x2-station.x+20,station.z2-station.z+20]:
      mode==='local'?[Math.floor(pos.x/24)*24-48,Math.floor(pos.z/24)*24-48,120,120]:
      [O-T.limit-5,O-T.limit-5,2*T.limit+10,2*T.limit+10];
    const scale=Math.min(canvas.width/w,canvas.height/h),left=(canvas.width-w*scale)/2,top=(canvas.height-h*scale)/2;
    const V={x,z,w,h,scale,left,top,mode},px=a=>left+(a-x)*scale,pz=a=>top+(a-z)*scale;
    if(isAtlas)opts.view=V;
    const ctx=canvas.getContext('2d'),key=[canvas.id,mode,x,z,w,h,room?.id].join(':');
    ch.shibuyaMapBases??=new Map();
    if(!ch.shibuyaMapBases.has(key)){
      const base=document.createElement('canvas');base.width=canvas.width;base.height=canvas.height;
      const g=base.getContext('2d'),S=room?.terrain||T;
      const visible=b=>b.x2>=x&&b.x<=x+w&&b.z2>=z&&b.z<=z+h;
      const box=b=>g.fillRect(px(b.x),pz(b.z),(b.x2-b.x)*scale,(b.z2-b.z)*scale);
      g.fillStyle='#0d181b';g.fillRect(0,0,base.width,base.height);
      g.save();g.beginPath();g.rect(left,top,w*scale,h*scale);g.clip();
      if(isSurface){
        g.beginPath();g.arc(px(O),pz(O),T.limit*scale,0,Math.PI*2);g.fillStyle='#293a3c';g.fill();
        g.save();g.clip();
        const local=r=>r?.(x+w/2,z+h/2,Math.max(w,h)/2);
        const outline=(pts)=>{
          g.beginPath();pts.forEach(([a,b],i)=>i?g.lineTo(px(a),pz(b)):g.moveTo(px(a),pz(b)));
        };
        for(const b of (local(T.landscapeQuery)||T.landscape||[])){
          if(!visible(b)||!b.pts)continue;
          g.fillStyle=b.kind==='water'?'#254a58':'#304c3e';outline(b.pts);g.closePath();g.fill();
        }
        g.lineJoin='round';g.lineCap='round';
        for(const r of (mode==='all'?T.roads:local(T.roadQuery)||T.roads)){
          if(!visible(r))continue;
          g.strokeStyle=r.width>=5?'#a6a599':r.width>=3?'#6e8280':'#4f6463';g.lineWidth=Math.max(r.width>=5?.8:.3,r.width*scale);
          g.beginPath();r.pts.forEach(([a,b],i)=>i?g.lineTo(px(a),pz(b)):g.moveTo(px(a),pz(b)));g.stroke();
        }
        for(const b of (mode==='all'?S.objects:local(T.objectQuery)||S.objects)){
          if(!visible(b)||!b.pts)continue;
          g.fillStyle=b.sceneKind?'#49665e':'#18272b';
          outline(b.pts);g.closePath();g.fill();
        }
        g.restore();
      }else{
        const colors={park:'#526747',floor:'#42504c',plaza:'#667370',metro:'#515762',carpet:'#62505a',tile:'#5c6e6c',rug:'#685563',road:'#5f6d68',water:'#263e52'};
        if(room){g.fillStyle=room.terrain.palette?.[0]||'#293637';g.fillRect(left,top,w*scale,h*scale);}
        for(const b of (room?S.ground:stationRooms)){
          if(!visible(b))continue;
          g.fillStyle=b.color||colors[b.kind]||'#566467';box(b);
          if(b.label&&isAtlas){
            g.fillStyle='#dbe4d8';g.font='bold 11px sans-serif';g.fillText(b.label,px(b.x)+8,pz(b.z)+15);
          }
        }
        if(room)for(const b of S.objects){
          if(!visible(b))continue;
          g.fillStyle=b.color||(['wall','partition'].includes(b.kind)?'#a1b4a7':'#243b37');
          box(b);
        }
      }
      g.restore();
      ch.shibuyaMapBases.set(key,base);
      if(ch.shibuyaMapBases.size>14)ch.shibuyaMapBases.delete(ch.shibuyaMapBases.keys().next().value);
    }
    ctx.drawImage(ch.shibuyaMapBases.get(key),0,0);
    const layers=T.layers();
    ctx.save();ctx.beginPath();ctx.rect(left,top,w*scale,h*scale);ctx.clip();
    for(const l of layers){
      if(!l.active||room)continue;
      ctx.lineWidth=isAtlas?1.75:1;ctx.strokeStyle=l.color;ctx.setLineDash(l.id==='A'?[]:isAtlas?[6,4]:[3,2]);ctx.beginPath();
      if(l.r&&isSurface)ctx.arc(px(O),pz(O),l.r*scale,0,Math.PI*2);
      else if(!l.r&&mode==='station'&&station)ctx.rect(px(station.x-2),pz(station.z-2),(station.x2-station.x+4)*scale,(station.z2-station.z+4)*scale);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    const inFrame=q=>q.x>=x&&q.x<=x+w&&q.z>=z&&q.z<=z+h;
    function mark(q,color,r,label,diamond){
      if(!inFrame(q))return;
      const a=px(q.x),b=pz(q.z);
      ctx.fillStyle=color;ctx.strokeStyle='#102121';ctx.lineWidth=1.4;ctx.beginPath();
      if(diamond){ctx.moveTo(a,b-r);ctx.lineTo(a+r,b);ctx.lineTo(a,b+r);ctx.lineTo(a-r,b);ctx.closePath();}
      else ctx.arc(a,b,r,0,Math.PI*2);
      ctx.fill();ctx.stroke();
      if(label){
        ctx.font='bold 12px sans-serif';ctx.textAlign='center';ctx.lineWidth=4;
        const lx=clamp(a,55,canvas.width-55),lz=b<top+24?b+17:b-9;
        ctx.strokeText(label,lx,lz,174);ctx.fillText(label,lx,lz,174);
      }
    }
    const playerHere=zone(e.player)==='outer'&&(room||!inside&&!!playerUnderground===(mode==='station'));
    if(room){
      if(room.exit)mark(room.exit,'#a5eed4',5,isAtlas?'出口':null,true);
      if(room.inspect)mark(room.inspect,'#e7bd76',4,isAtlas?'场景调查':null,true);
    }
    else{
      const sites=isAtlas||selected?.id?.startsWith('door:')?ch.scenes?.sites||[]:[];
      for(const q of sites)if(isSurface&&inFrame(q))mark(q,selected===q?'#f8df92':'#7ddccb',isAtlas?3.7:2.4,selected===q||isAtlas&&mode==='focus'&&opts.focus===q?q.label:null,true);
      for(const q of ch.points){
        if(!!T.isStation?.(q.x,q.z)!==(mode==='station')||!isAtlas&&q.kind==='place'&&q!==selected)continue;
        const tint=q===selected?'#f8df92':q.kind==='rest'?'#8be9a8':q.kind==='fight'?(ch.isDone(q)?'#86ad8f':'#f7a27b'):'#c9ddde';
        const label=isAtlas&&(q===selected||mode==='station'&&q.kind!=='fight'&&ch.portals?.[q.node])?q.label:null;
        mark(q,tint,isAtlas?3:2.15,label,q.kind!=='fight');
      }
      if(!isAtlas&&isSurface&&ch.scenes?.near){
        const door=ch.scenes.near(pos.x,pos.z);
        if(door)mark(door,'#8fe5cf',3,null,true);
      }
    }
    if(playerHere&&inFrame(pos)){
      ctx.strokeStyle='#a9ddea';ctx.lineWidth=.75;ctx.beginPath();ctx.arc(px(pos.x),pz(pos.z),ch.sight*scale,0,Math.PI*2);ctx.stroke();
      for(const u of e.units)if(u!==e.player&&ch.visible(e,u))mark(point(u),u.side==='enemy'?'#ff6776':'#6df1b5',2.4,null);
      mark(pos,'#f2f4ef',isAtlas?4.5:3.2,null);
    }
    ctx.restore();
    if(!isAtlas)return;
    ctx.fillStyle='#d9e9df';ctx.textAlign='left';ctx.font='bold 13px sans-serif';
    ctx.fillText(room?'室内平面':mode==='station'?'车站地下':'↑ 北',10,17);
    if(isSurface){
      const dist=mode==='all'?500:mode==='core'?200:100,l=dist/M*scale,z=canvas.height-13;
      ctx.fillRect(10,z,l,1.5);ctx.fillRect(10,z-3,1.5,6);ctx.fillRect(10+l,z-3,1.5,6);
      ctx.font='11px sans-serif';ctx.fillText(dist+' 米',10,z-6);
    }
    const caption=document.getElementById('shibuyaAtlasCaption');
    const name=room?room.label:mode==='station'?'涩谷站地下街 · B3 · B4 · B5':mode==='focus'?opts.focus?.label||'建筑地标':mode==='core'?'最外层帐 · 半径约 400 米':'涩谷开放街区 · 直径约 '+((T.limit*2*M)/1000).toFixed(1)+' 公里';
    if(caption.textContent!==name)caption.textContent=name;
    const legend=document.getElementById('curtainLegend'),sig=layers.map(l=>+l.active).join('')+'|'+!!ch.state.curtainCReleased;
    if(legend&&legend.dataset.sig!==sig){
      legend.dataset.sig=sig;legend.replaceChildren(...layers.map(l=>{const s=document.createElement('span');s.textContent=l.id+' '+l.rule+' · '+(l.active?'展开':l.id==='C'&&(ch.state.curtainCReleased||ch.state.worldTimeMs>=Date.UTC(2018,9,31,22,4))?'已解除':'未展开');s.style.color=l.active?l.color:'#acb4b2';return s;}));
    }
  }
  function paintChapter(e){
    var ch=e.cfg.chapter,select=document.getElementById('chapterPoints'),n=ch.nearest(e,select?.value),time=document.getElementById('chapterTime'),b=document.getElementById('chapterInteract');
    if(!b||!time)return;
    var d=new Date(ch.state.worldTimeMs);time.textContent=ch.scope==='bridge'?'支援 '+ch.points.filter(p=>ch.isDone(p)).length+' / '+ch.points.filter(p=>p.kind==='fight').length:Number.isFinite(+d)?d.toISOString().slice(0,16).replace('T',' ')+' JST':'';
    const suspended=RT.manualPause||panelOpen()||document.hidden;
    const nightEnded=ch.scope==='shibuya'&&ch.nightAtEnd();
    if(nightEnded)time.textContent+=' · 游戏收束点';
    b.disabled=suspended||!!ch.active||!n;
    b.textContent=ch.active?'交战 · '+ch.active.point.label:n?n.kind==='door'?'进入 · '+n.label:n.kind==='doorExit'?n.label:'互动 · '+n.label:'互动';
    document.getElementById('chapterSkip').disabled=suspended||nightEnded||!!ch.active||!!RT.casting;
    document.getElementById('chapterExit').disabled=suspended||!!ch.advancing||!ch.canAdvance(e)||!!RT.casting;
    const travel=document.getElementById('chapterTravel');
    if(travel){
      const cols=ch.colonies(),key=cols.map(c=>c.i).join(',');
      if(travel.dataset.key!==key){travel.replaceChildren(new Option('跨结界',''),...cols.map(c=>new Option(c.label,c.i)));travel.dataset.key=key;}
      travel.hidden=!cols.length;travel.disabled=suspended||!ch.canAdvance(e)||!!RT.casting||!!ch.advancing;
    }
    var p=ch.points.find(function(q){return q.id===select.value;})||ch.scenes?.sites?.find(q=>q.id===select.value);

    const radar=document.getElementById('chapterRadar'),atlas=document.getElementById('chapterAtlas');
    if(radar)radar.hidden=zone(e.player)!=='outer';
    const pos=point(e.player);
    if(ch.atlasOptions){
      const opts=ch.atlasOptions,room=opts.tabs.querySelector('[data-mode="room"]');
      if(room.hidden!==!ch.scene)room.hidden=!ch.scene;
      if(opts.mode==='room'&&!ch.scene){opts.mode='all';opts.tabs.firstElementChild.setAttribute('aria-pressed','true');room.setAttribute('aria-pressed','false');}
      if(radar&&!radar.hidden)shibuyaMap(e,radar,false,p);
      if(atlas&&!atlas.hidden){
        opts.site.hidden=!!ch.scene||!ch.scenes?.sites?.length;
        shibuyaMap(e,document.getElementById('chapterAtlasCanvas'),true,p);
      }
      if(ch.scene)time.textContent+=' · '+ch.scene.label;
      if(ch.notice)time.textContent+=' · '+ch.notice;
      if(ch.scene||!p)return;
      const inStation=ch.terrain.isStation;
      if(inStation&&inStation(p.x,p.z)!==inStation(pos.x,pos.z)){time.textContent+=inStation(p.x,p.z)?' · 经车站入口下行':' · 经地下街出口上行';return;}
      const dx=p.x-pos.x,dz=p.z-pos.z,dir=(Math.abs(dz)>1?(dz<0?'北':'南'):'')+(Math.abs(dx)>1?(dx<0?'西':'东'):'');
      time.textContent+=' · '+(dir||'附近')+' '+Math.round(Math.hypot(dx,dz)*(ch.terrain.meters||ch.terrain.metersPerUnit||2))+' 米';
      return;
    }
    const paintMap=(canvas,labels)=>{
      const ctx=canvas.getContext('2d'),T=ch.terrain,k=canvas.width/T.cols,y=canvas.height/T.rows;
      if(!ch.mapBases)ch.mapBases=new Map();
      if(!ch.mapBases.has(canvas)){
        const layer=document.createElement('canvas');
        layer.width=canvas.width;layer.height=canvas.height;
        const base=layer.getContext('2d'),[land,road,plaza,water,trim]=T.palette;
        const colors={road,bridge:'#b6a485',park:'#526747',plaza,metro:'#595b72',water,bank:trim};
        base.fillStyle=land;base.fillRect(0,0,layer.width,layer.height);
        for(const g of T.ground){base.fillStyle=colors[g.kind];base.fillRect(g.x*k,g.z*y,(g.x2-g.x)*k,(g.z2-g.z)*y);}
        for(const g of T.objects){
          base.fillStyle=g.kind==='tree'?'#263b2e':'#242a30';
          if(g.pts){base.beginPath();g.pts.forEach(([x,z],i)=>i?base.lineTo(x*k,z*y):base.moveTo(x*k,z*y));base.closePath();base.fill();}
          else base.fillRect(g.x*k,g.z*y,(g.x2-g.x)*k,(g.z2-g.z)*y);
        }
        if(labels){
          base.font='13px sans-serif';base.textAlign='center';
          for(const g of T.districts){
            if(T.biome!=='night')continue;
            const x=(g.x+g.x2)*k/2,z=g.z*y+14;
            base.lineWidth=3;base.strokeStyle='#1b2226';base.strokeText(g.label,x,z);
            base.fillStyle='#c1d0cd';base.fillText(g.label,x,z);
          }
        }
        ch.mapBases.set(canvas,layer);
      }
      ctx.drawImage(ch.mapBases.get(canvas),0,0);
      for(const q of ch.points){
        if(!labels&&q.kind==='place'&&q!==p)continue;
        const x=q.x*k,z=q.z*y,size=labels?3.2:1.85;
        ctx.fillStyle=q===p?'#fff0a1':q.kind==='rest'?'#9aefc4':q.kind==='fight'?(ch.isDone(q)?'#86ad8f':'#f7ab7f'):'#c8dce0';
        ctx.fillRect(x-size,z-size,size*2,size*2);
        if(labels&&(q===p||q.kind!=='fight'&&!ch.points.some(c=>c.kind==='fight'&&Math.hypot(c.x-q.x,c.z-q.z)<9))){
          ctx.font='12px sans-serif';ctx.textAlign='center';ctx.lineWidth=3;ctx.strokeStyle='#161d24';
          ctx.strokeText(q.label,x,z-6);ctx.fillText(q.label,x,z-6);
        }
      }
      if(zone(e.player)==='inner')return;
      ctx.strokeStyle='#a9ddea';ctx.beginPath();ctx.ellipse(pos.x*k,pos.z*y,ch.sight*k,ch.sight*y,0,0,Math.PI*2);ctx.stroke();
      for(const u of e.units){
        if(u===e.player||!ch.visible(e,u))continue;
        const q=point(u);ctx.fillStyle=u.side==='enemy'?'#ff6776':'#6df1b5';ctx.fillRect(q.x*k-2,q.z*y-2,4,4);
      }
      ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(pos.x*k,pos.z*y,labels?4:2.75,0,Math.PI*2);ctx.fill();
    };
    if(radar&&!radar.hidden)paintMap(radar,false);
    if(atlas&&!atlas.hidden)paintMap(document.getElementById('chapterAtlasCanvas'),true);

    if(ch.notice)time.textContent+=' · '+ch.notice;
    if(p){var dx=p.x-e.player.fx,dz=p.z-e.player.fz;var dir=(Math.abs(dz)>1?(dz<0?'北':'南'):'')+(Math.abs(dx)>1?(dx<0?'西':'东'):'');
      time.textContent+=' · '+(dir||'附近')+' '+Math.round(Math.hypot(dx,dz));}
  }
  function buildDOM(){
    if(!document.getElementById('rtCSS')){
      var st=document.createElement('style');st.id='rtCSS';st.textContent=`
      .rt-on .seq-wrap,.rt-on .rt-head,.rt-on .battle-actions,.rt-on .bf-map-tip,.rt-on .bf-col-hint,.rt-on #bfTip,.rt-on #bfSigActions,.rt-on .rt-stages{display:none!important}
      .rt-on .battle-log{max-height:110px;min-height:60px}.rt-on .bf-map-frame{min-height:360px}.rt-on .rt-skill{cursor:pointer}.rt-on .rt-skill:focus-visible{outline:2px solid #ffd166}.rt-on #bfZoneSw{top:50px!important;right:10px!important;z-index:32!important}
      #rtPad{position:absolute;right:10px;bottom:12px;width:208px;height:202px;z-index:30;touch-action:none;user-select:none}
      #rtStick{position:absolute;bottom:0;left:0;width:116px;height:116px;border-radius:50%;border:1px solid #c9a24a99;background:#0d0925aa}
      #rtKnob{position:absolute;left:38px;top:38px;width:40px;height:40px;border-radius:50%;background:#d8b76a;box-shadow:0 0 12px #ffd16666}
      #rtComp{position:absolute;top:0;right:0;width:96px;height:96px;border:1px solid #a594d9aa;border-radius:50%;background:#100b24cc}
      #rtArrow{position:absolute;left:38px;top:34px;color:#ffd166;pointer-events:none}.rc-d{position:absolute;width:28px;height:28px;background:transparent;border:0;color:#ddd;font-size:12px;padding:0;cursor:pointer}
      #rtTools{position:absolute;left:0;right:0;top:8px;z-index:31;display:flex;gap:7px;align-items:center;padding:0 10px;pointer-events:none}
      #rtTools button,#rtPad>button{pointer-events:auto;border:1px solid #d4b36a88;border-radius:8px;background:#141025e6;color:#f3dfa8;padding:6px 9px;cursor:pointer}
      #rtTools #rtFriendlyFire{white-space:nowrap}
      #rtTools #rtFriendlyFire[aria-pressed="true"]{color:#ffd2b7;border-color:#f79b6d;background:#502b27}
      #rtAimTools{position:absolute;bottom:122px;left:0;display:flex;flex-direction:column;gap:5px;white-space:nowrap}
      #rtAimTools button{min-height:35px;padding:5px 8px;border:1px solid #d4b36a88;border-radius:8px;background:#141025f0;color:#f3dfa8;cursor:pointer;font-size:13px}
      #rtAimTools #rtRange[aria-pressed="true"]{color:#a6f7ee;border-color:#7cf5ef99}
      #rtWardTools{position:absolute;left:10px;top:103px;z-index:32;display:flex;gap:5px;flex-wrap:wrap;max-width:calc(100% - 20px);pointer-events:none}
      #rtWardTools button{min-height:34px;min-width:96px;border:1px solid #91bbb388;background:#102a2af3;color:#c9f9ec;padding:5px 8px;border-radius:7px;pointer-events:auto;cursor:pointer}
      #rtWardTools button[aria-pressed="true"]{border-color:#9af5cf;background:#184337}
      #rtStatus{margin-right:auto;background:#0c0922cc;color:#ddcfa9;padding:5px 8px;border-radius:6px;font-size:11px}
      #chapterAtlas.shibuya-atlas{background:#142025;border-color:#63817d}
      .shibuya-atlas-bar{display:flex;align-items:center;flex-wrap:wrap;justify-content:center;gap:6px;color:#e7f0eb}
      .shibuya-atlas-title{font-weight:700;font-size:14px;text-align:left;margin-right:auto}
      .shibuya-atlas-close{order:3}
      .shibuya-atlas-tabs{display:flex;justify-content:center;gap:2px;border:1px solid #5d7874;border-radius:6px;padding:2px}
      .shibuya-atlas-tabs button{padding:5px 7px;border:0;border-radius:4px;color:#d9e8dd}
      .shibuya-atlas-tabs button[aria-pressed="true"]{color:#10272b;background:#abdfcb}
      #shibuyaAtlasSite{min-width:0;max-width:170px;font:inherit;padding:4px 6px;color:#e3ece7;border:1px solid #5d7874;border-radius:5px;background:#243637}
      .shibuya-atlas-caption{margin:5px 0;font:600 12px/1.35 sans-serif;color:#e8f0e8;overflow-wrap:anywhere}
      @container (max-width:430px){.shibuya-atlas-close{order:0}.shibuya-atlas-tabs{order:1}.shibuya-atlas-bar{justify-content:space-between}#shibuyaAtlasSite{order:2;max-width:100%;flex:1 1 72px}}
      #rtCast{position:absolute;bottom:14px;left:12px;width:calc(100% - 238px);min-width:110px;z-index:31;pointer-events:none}
      #rtcTrack{height:7px;background:#171025;border:1px solid #b4955e;border-radius:6px;overflow:hidden}#rtcFill{height:100%;background:linear-gradient(90deg,#8e61dc,#ffdd8b)}
      #rtcTxt,#rtTip{font-size:11px;color:#ffe2a3;text-shadow:0 1px 3px #000;line-height:1.6}#rtTip{position:absolute;top:47px;left:12px;z-index:31;pointer-events:none}
      #rtStage{position:fixed;inset:0;background:#060310ba;z-index:80;display:none;align-items:center;justify-content:center}.rts-box{width:min(480px,92%);background:#171123;border:1px solid #b99554;padding:20px;border-radius:14px}.rts-title{color:#ffdd91;font-size:17px}.rts-words{color:#c6bbdd;margin:12px 0}.rts-row{display:flex;flex-wrap:wrap;gap:8px}.rts-row button{background:#30223e;color:#f2e7fe;border:1px solid #8d7397;border-radius:7px;padding:10px;cursor:pointer}.rts-row button:disabled{opacity:.35;cursor:default}
      @media(max-width:650px){#rtPad{transform:scale(.82);transform-origin:right bottom}#rtCast{width:calc(100% - 190px)}#rtTools{flex-wrap:wrap}#rtStatus{font-size:10px}.rt-on #bfZoneSw{top:88px!important}}`;
      document.head.appendChild(st);
    }
    var host=document.getElementById('bfMap');if(!host)throw new Error('缺少战场容器');document.getElementById('modalBox').classList.add('rt-on');host.style.position='relative';
    var pad=document.createElement('div');pad.id='rtPad';pad.innerHTML='<div id="rtStick" aria-label="移动摇杆"><div id="rtKnob"></div></div><div id="rtComp"><span id="rtArrow">▲</span></div><button id="rtSummon" style="position:absolute;bottom:0;right:0">召唤</button>';
    var compass=pad.querySelector('#rtComp');
    [['↑',-Math.PI/2,34,0],['↗',-Math.PI/4,62,7],['→',0,68,34],['↘',Math.PI/4,62,62],['↓',Math.PI/2,34,68],['↙',3*Math.PI/4,7,62],['←',Math.PI,0,34],['↖',-3*Math.PI/4,7,7]].forEach(function(d){var b=document.createElement('button');b.className='rc-d';b.textContent=d[0];b.style.cssText='left:'+d[2]+'px;top:'+d[3]+'px';b.title='手动转向，保留右栏选中的敌人';b.onclick=function(){RT.target=null;RT.dirty=true;RT.dir=d[1];player().dir=RT.dir;paint();};compass.appendChild(b);});
    var tools=document.createElement('div');tools.id='rtTools';tools.innerHTML='<span id="rtStatus"></span><button id="rtWait">推进时间 [空格]</button><button id="rtPause">暂停</button><button id="rtAmp" style="display:none">展延</button>';
    var cast=document.createElement('div');cast.id='rtCast';cast.innerHTML='<div id="rtcTrack"><div id="rtcFill"></div></div><div id="rtcTxt"></div>';
    var tipEl=document.createElement('div');tipEl.id='rtTip';var stage=document.createElement('div');stage.id='rtStage';stage.innerHTML='<div class="rts-box"><div class="rts-title"></div><div class="rts-words"></div><div class="rts-row"></div><p style="color:#aaa;font-size:12px">结印 300% · 咏唱＋结印 500% · 结印期间可以移动与转向</p></div>';
    [pad,tools,cast,tipEl].forEach(function(e){host.appendChild(e);});document.getElementById('modalBox').appendChild(stage);
    RT.dom={pad:pad,tools:tools,cast:cast,tip:tipEl,stage:stage,knob:pad.querySelector('#rtKnob'),fill:cast.querySelector('#rtcFill'),castText:cast.querySelector('#rtcTxt'),status:tools.querySelector('#rtStatus'),pause:tools.querySelector('#rtPause'),arrow:pad.querySelector('#rtArrow')};
    RT.dom.wardTools=installWardControls(tools);
    installDomainControl(tools);
    installBattleLogToggle(tools);
    RT.dom.pause.onclick=function(){RT.manualPause=!RT.manualPause;clearInput();};
    pad.querySelector('#rtSummon').onclick=function(){if(RT.casting)return tip('施放中无法召唤');clearInput();RT.ui.openSummon();};
    var wait=tools.querySelector('#rtWait');listen(wait,'pointerdown',function(e){RT.waiting=true;wait.setPointerCapture(e.pointerId);e.preventDefault();});
    ['pointerup','pointercancel','lostpointercapture'].forEach(function(n){listen(wait,n,function(){RT.waiting=false;});});
    var stick=pad.querySelector('#rtStick'),pointer=null;
    function drag(e){var r=stick.getBoundingClientRect(),dx=e.clientX-r.left-r.width/2,dz=e.clientY-r.top-r.height/2,len=Math.hypot(dx,dz),mag=clamp(len/(r.width*.34),0,1);RT.stick=len&&mag>.18?{x:dx/len*mag,y:dz/len*mag}:{x:0,y:0};RT.dom.knob.style.transform='translate('+(RT.stick.x*36)+'px,'+(RT.stick.y*36)+'px)';}
    listen(stick,'pointerdown',function(e){if(pointer!==null)return;pointer=e.pointerId;stick.setPointerCapture(pointer);drag(e);e.preventDefault();});listen(stick,'pointermove',function(e){if(pointer===e.pointerId)drag(e);});
    ['pointerup','pointercancel','lostpointercapture'].forEach(function(n){listen(stick,n,function(e){if(pointer===e.pointerId){pointer=null;RT.stick={x:0,y:0};RT.dom.knob.style.transform='';}});});
    listen(window,'keydown',function(e){if(/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)||e.isComposing)return;var k=e.key.toLowerCase();if(k==='escape'){RT.dom.stage.style.display='none';RT.modeCard=null;clearInput();return;}if(['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright',' '].indexOf(k)>=0){if(!panelOpen())RT.keys[k]=true;e.preventDefault();}if(k==='p'&&!e.repeat){RT.manualPause=!RT.manualPause;clearInput();}});
    listen(window,'keyup',function(e){delete RT.keys[e.key.toLowerCase()];});listen(window,'blur',clearInput);listen(document,'visibilitychange',function(){clearInput();RT.last=0;});
    var modal=document.getElementById('modalBox');
    installAimControls(modal,pad,tools);
    function cardID(card){return card.dataset.rt||card.dataset.sx||card.dataset.bx||card.dataset.cpx;}
    listen(modal,'click',function(e){var card=e.target.closest('.rt-skill');if(!card||!cardID(card))return;e.preventDefault();e.stopImmediatePropagation();request(cardID(card));},true);
    listen(modal,'keydown',function(e){if((e.key==='Enter'||e.key===' ')&&e.target.matches('.rt-skill')){e.preventDefault();e.stopImmediatePropagation();request(cardID(e.target));}},true);
    if(RT.eng.cfg.player.adv&&RT.eng.cfg.player.adv.domainAmp){var amp=tools.querySelector('#rtAmp');amp.style.display='';amp.onclick=function(){if(RT.casting)return tip('施放中无法切换展延');if(RT.eng.cfg.chapter?.actionTime&&(RT.manualPause||document.hidden||panelOpen()))return;var on=RT.eng.toggleDomainAmp();chapterAction(180);push([{type:'skill',text:on?'【领域展延】展开':'【领域展延】解除'}]);};}
  }
  function domainEndReason(u){
    if(!RT.on||RT.eng.ended||!u?.alive||!u.domainField)return '没有可收回的自身领域';
    if(RT.manualPause||document.hidden||panelOpen())return '关闭面板或解除暂停后操作';
    if(RT.casting||stopped(u)||blocked(u))return '当前无法结束领域';
    return '';
  }
  function installDomainControl(tools){
    const b=document.createElement('button');b.id='rtEndDomain';b.type='button';b.textContent='结束领域';b.hidden=true;
    b.onclick=()=>{
      const p=player(),why=domainEndReason(p);
      if(why){tip(why);return;}
      const out=[];
      if(!RT.eng.endDomainOf(p,out,'主动结束'))return;
      chapterAction(180);
      push(out);sync();RT.dirty=true;paint();
    };
    tools.appendChild(b);RT.dom.endDomain=b;
  }
  function paintDomainControl(){
    const b=RT.dom.endDomain,p=player();if(!b)return;
    b.hidden=!p?.domainField;
    if(b.hidden)return;
    const why=domainEndReason(p);b.disabled=!!why;b.title=why||('主动结束「'+p.domainField.name+'」');
  }
  function installAmbientLifecycle(e,ui){
    const vacant=new Set();
    const bound=()=>RT.on&&RT.eng===e;
    function forgetVisual(index){
      const map=window.BattleMap,render=window.BattleMap3D?._M;
      if(render?.eng===e)delete render.lastPos[index];
      if(map?.eng!==e)return;
      if(map.selectedTargetIdx===index)map.selectedTargetIdx=-1;
      const token=map.tokens?.[index];
      if(token){token.c.destroy({children:true});delete map.tokens[index];}
      if(map.tweening)delete map.tweening[index];
    }
    e.retireAmbient=function(units){
      if(!bound())return;
      const gone=new Set(units.filter(u=>u?._worldPopulation&&!u.isPlayer&&!u._worldCamp&&e.units.includes(u)));
      if(!gone.size)return;
      for(const u of gone){
        const index=e.units.indexOf(u);
        // Keep other unit indices stable; the empty slot is invisible and has no save key.
        e.units[index]={_rtVacant:true,name:'',alive:false,hidden:true,gx:null,gy:null};
        vacant.add(index);u.alive=false;u.hidden=true;RT.states.delete(u);
        for(const key of ['selectedTargetIdx','focusIdx','actingIdx'])if(ui[key]===index)ui[key]=null;
        forgetVisual(index);
      }
      if(gone.has(RT.target))RT.target=null;
      if(gone.has(e.lastActor))e.lastActor=null;
      RT.wards=RT.wards.filter(u=>!gone.has(u));
      for(const u of e.units){
        if(gone.has(u._lockedTarget))u._lockedTarget=null;
        if(gone.has(u._focusTarget))u._focusTarget=null;
      }
      for(const s of RT.states.values()){
        if(gone.has(s.target))s.target=null;
        if(gone.has(s.cast?.target))s.cast=null;
        if(gone.has(s.pathTarget)){s.pathTarget=null;s.path=null;}
        if(s.civilianFear&&gone.has(s.civilianFear.actor))s.civilianFear.actor=null;
      }
      RT.dirty=true;
    };
    e.insertAmbient=function(u){
      if(!bound()||!u?._worldPopulation||e.units.includes(u))return;
      // A pending panel action (e.g. starTouch) may still hold a numerical target.
      const queueBusy=e.queue&&e.qIdx<e.queue.length;
      let index=e.units.length;
      if(!RT.casting&&!queueBusy&&!ui._resolveBusy){
        for(const slot of vacant){
          if(e.units.some(o=>o.planned?.some(a=>a.targetIdx===slot)))continue;
          index=slot;vacant.delete(slot);forgetVisual(slot);break;
        }
      }
      e.units[index]=u;RT.dirty=true;return index;
    };
    RT.restore.push(function(){delete e.retireAmbient;delete e.insertAmbient;});
  }
  function begin(e,ui){
    abort();RT.eng=e;RT.ui=ui;RT.on=true;RT.finished=false;RT.time=0;RT.now=0;RT.last=0;RT.effectClock=0;RT.effectNow=0;RT.accumulator=0;RT.cd={};RT.states=new Map();RT.casting=null;RT.errors=[];RT.manualPause=false;RT.dir=0;RT.lastRender=0;RT.chapterActionMs=0;RT.active=false;RT.worldScale=1;RT.relSpeed=1;RT.panelSkill=null;RT.showRange=true;RT.previewCard=null;RT.focusCard=null;RT.modeCard=null;clearInput();sync();
    if(window.City3D){e.rtCityOffset=e.cfg.chapter?{x:0,z:0}:{x:53-e.player.fx,z:51-e.player.fz};
      var old=e.field;if(!old.cellAt)e.field=Object.assign({},old,{cells:old.cells.map(function(c,i){var x=i%old.cols,z=Math.floor(i/old.cols),block=e.cfg.chapter?.blocked?e.cfg.chapter.blocked(x,z,CFG.radius):City3D.blocked(x+e.rtCityOffset.x,z+e.rtCityOffset.z,CFG.radius);return Object.assign({},c,{block:block,cover:block});})});
    }
    installEngine(e);if(e.cfg.chapter?.scope==='shibuya')installAmbientLifecycle(e,ui);e.effectNow=0;e.domainClashes=new Map();RT.target=null;RT.friendlyFire=false;RT.wards=[];e.player.handSealBonus=e.cfg.player.handSealBonus||1;e.phase='plan';e.awaitingPlayer=true;e.round=1;ui.selectedTargetIdx=null;if(window.BattleMap)BattleMap.selectedTargetIdx=-1;sync();e.units.filter(function(u){return u.alive&&!u.shell&&!u.hidden;}).forEach(relocate);
    RT.battleLog={detail:false,raw:[],compact:[],heals:new Map(),repeats:new Map(),flushAt:0};buildDOM();if(e.cfg.chapter)chapterControls(e);RT.dirty=true;paint();push([{type:'info',text:'【实时战斗】摇杆 / WASD 移动，右栏选敌后持续朝向目标；用罗盘手动转向后，可点「矫正方向」重新对准。停止操作即停时，按住空格推进时间。结印期间可以移动、转向；暂停时冷却和敌人同时冻结。'}]);RT.raf=requestAnimationFrame(frame);
  }
  function abort(){
    if(RT.on&&RT.eng)RT.eng.clearBattleDomains();
    RT.on=false;if(RT.raf)cancelAnimationFrame(RT.raf);RT.raf=0;RT.listeners.splice(0).forEach(function(fn){fn();});if(RT.restore)RT.restore.splice(0).forEach(function(fn){fn();});if(RT.eng)RT.eng.rtMode=false;RT.commitPass=false;
    clearInput();RT.casting=null;RT.attack=null;RT.panelSkill=null;RT.target=null;
    if(RT.dom){['pad','tools','cast','tip','stage','wardTools'].forEach(function(k){RT.dom[k].remove();});RT.dom=null;}var m=document.getElementById('modalBox');if(m)m.classList.remove('rt-on');
  }
  function finish(){if(RT.finished)return;const out=[];RT.eng.clearBattleDomains(out);push(out);flushBattleLog(true);RT.finished=true;var ui=RT.ui,win=RT.eng.result==='win';abort();ui.finish(win);}
  function input(action,opts){
    if(action==='domain'||action==='domain2'){var idx=opts&&opts.domainIdx!=null?opts.domainIdx:action==='domain2'?1:0;
      var sk=player().skillBar.find(function(s){return s.special==='domain'&&(s.domainIdx||0)===idx;});return sk?request(sk.id,'normal',opts||{}):false;}
    var s=player().skillBar.find(function(sk){return action==='melee'?sk.id==='basic':sk.special===action;});return s?request(s.id):false;
  }
  window.BattleRT={enabled:true,begin:begin,abort:abort,isOn:function(){return RT.on;},request:request,input:input,describe:describe,consume:function(events){push(events);sync();},_RT:RT,config:CFG,
    defer:defer,selectTarget:selectTarget,canSelectTarget:aimTarget,attackPreview:attackPreview,launchImpact:launchImpact,wardProtects:wardProtects,wardVisuals:wardVisuals,wardBoost:u=>u?._rtWard?.kind==='simple'&&wardContains(u._rtWard,u)?1.05:1,attackTargets:function(u){return RT.attack?.actor===u?RT.attack.targets:null;},committing:function(){return !!RT.commitPass;},
    noticeCivilianDeath,
    step:function(seconds,force){for(var t=0;t<seconds-1e-8&&RT.on;t+=CFG.step)tick(Math.min(CFG.step,seconds-t),force);paint();},
    targets:function(id,u){return targets(skill(id),u||player());},geometry:geometry,canStand:canStand,move:move,lineOfSight:lineOfSight,timing:timing,
    snapshot:function(){return {on:RT.on,time:RT.time,active:RT.active,worldScale:RT.worldScale,casting:RT.casting&&RT.casting.id,cd:Object.assign({},RT.cd),errors:RT.errors.slice(),units:RT.eng&&RT.eng.units.filter(u=>!u._rtVacant).map(function(u){return {name:u.name,side:u.side,alive:u.alive,x:u.fx,z:u.fz,zone:zone(u),hp:u.hp,cast:state(u).cast&&state(u).cast.name};})};}};

})();
