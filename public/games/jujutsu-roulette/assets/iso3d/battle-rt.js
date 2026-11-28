/** BattleRT v2. Fixed-step simulation; gameplay deadlines only use battle time.
 * BattleEngine keeps the existing technique, damage and story rules.
 * This adapter owns scheduling, continuous geometry and input. */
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
    if(t&&(!t.alive||t.hidden||t.side===p.side||zone(t)!==zone(p)||!RT.eng.units.includes(t))){
      RT.target=null;RT.ui.selectedTargetIdx=null;RT.dirty=true;t=null;
    }
    return t;
  }
  function faceTarget(){
    var t=lockedTarget(),p=player();
    if(t&&!stopped(p)&&!blocked(p)){var a=point(p),b=point(t);RT.dir=Math.atan2(b.z-a.z,b.x-a.x);p.dir=RT.dir;}
  }
  function selectTarget(index){
    if(!RT.on)return false;
    var t=RT.eng.units[index],p=player();
    if(!t||!t.alive||t.hidden||t.side===p.side||zone(t)!==zone(p))return false;
    RT.target=RT.target===t?null:t;RT.ui.selectedTargetIdx=RT.target?index:null;
    RT.dirty=true;faceTarget();paint();return true;
  }
  function timedEffects(u){
    var s=state(u),b=u.buff||{};s.effects=s.effects||{};
    if(b.bind>0){s.bindUntil=Math.max(s.bindUntil||0,RT.effectNow+b.bind*1000);b.bind=0;}
    ['shadowDive','defend','rabbit','copyLink','crowVision','mindLock','possess'].forEach(function(key){
      var value=key==='possess'?u.possess:b[key],active=s.effects[key];
      if(key==='possess'&&(!u.isPlayer||!value||!(value.left>0)||value.left>=90))return;
      if(!value){delete s.effects[key];return;}
      if(!active||typeof value==='object'&&active.value!==value){
        active=s.effects[key]={value:value,until:RT.effectNow+(typeof value==='object'?value.left:1)*CFG.effectMs};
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
  function timing(sk,u,mode){
    var m=MODES[mode]||MODES.normal,ap=sk.ap&&sk.ap[0]||24,words=(mode==='chant'||mode==='both')?wordsOf(sk.name):[];
    var extra=(words.length*CFG.chantWord+(m.seal?CFG.sealMs:0))/Math.max(1,u.handSealBonus||1);
    return {cast:Math.round((Math.max(CFG.minCast,ap*CFG.castPerAP)+extra)*pace(u)),
      cooldown:Math.round((CFG.cooldownBase+ap*CFG.cooldownPerAP+extra*.5)*pace(u)),words:words,stage:m.stage,seal:!!m.seal};
  }
  function foes(u){return RT.eng.alive(u.side==='ally'?'enemy':'ally').filter(function(t){return !t.hidden&&zone(t)===zone(u);});}
  function geometry(sk){
    var r=RT.eng.bfRangeOf(sk),shape=sk.shape;
    if(!shape)shape=sk.scope==='self'||['defend','shadowDive','copyLink'].includes(sk.special)?'self':(sk.scope==='all'||sk.scope==='near')?'circle':RT.eng.bfStraight(null,sk.kind,sk.name)?'line':'cone';
    return {shape:shape,min:r.min||0,max:r.max>=99?150:r.max,angle:sk.angle||CFG.cone,width:sk.width||CFG.lineWidth};
  }
  function targets(sk,u){
    var g=geometry(sk),a=point(u),dir=u.isPlayer?RT.dir:u.dir||0;if(g.shape==='self')return [];
    return foes(u).filter(function(t){var b=point(t),dx=b.x-a.x,dz=b.z-a.z,d=dist(u,t);
      if(d<g.min||d>g.max+.001)return false;
      if(g.shape==='cone'&&Math.abs(diff(Math.atan2(dz,dx),dir))>g.angle/2)return false;
      if(g.shape==='line'&&(dx*Math.cos(dir)+dz*Math.sin(dir)<0||Math.abs(dx*Math.sin(dir)-dz*Math.cos(dir))>g.width))return false;
      return !RT.eng.bfStraight(null,sk.kind,sk.name)||lineOfSight(u,t);
    }).sort(function(a2,b2){return u.isPlayer&&RT.target&&(a2===RT.target||b2===RT.target)?(a2===RT.target?-1:1):dist(u,a2)-dist(u,b2);});
  }
  function terrainBlocked(u,x,z,r){
    r=r==null?CFG.radius:r;var eng=RT.eng,f=eng.bfGrid(zone(u));
    if(!f||x<-.5+r||z<-.5+r||x>f.cols-.5-r||z>f.rows-.5-r)return true;
    if(zone(u)==='outer'&&eng.rtCityOffset&&window.City3D){if(City3D.blocked(x+eng.rtCityOffset.x,z+eng.rtCityOffset.z,r))return true;}
    else for(var j=Math.floor(z-r+.5);j<=Math.floor(z+r+.5);j++)for(var i=Math.floor(x-r+.5);i<=Math.floor(x+r+.5);i++){
      var c=eng.bfCell(i,j,zone(u));if(c&&c.block&&Math.hypot(clamp(x,i-.5,i+.5)-x,clamp(z,j-.5,j+.5)-z)<r)return true;
    }
    var sh=eng.shell;return !!(sh&&zone(u)==='outer'&&Math.hypot(x-sh.x,z-sh.y)<(sh.ballR||1.4)+r);
  }
  function canStand(u,x,z){return !terrainBlocked(u,x,z)&&!RT.eng.units.some(function(o){if(o===u||!o.alive||o.hidden||o.shell||zone(o)!==zone(u))return false;var p=point(o);return Math.hypot(p.x-x,p.z-z)<CFG.radius*2;});}
  function lineOfSight(a,b){
    if(zone(a)!==zone(b))return false;var p=point(a),q=point(b),d=Math.hypot(q.x-p.x,q.z-p.z);
    if(b.shell&&d){var r=RT.eng.shell&&RT.eng.shell.ballR||1.4;q={x:p.x+(q.x-p.x)*Math.max(0,d-r)/d,z:p.z+(q.z-p.z)*Math.max(0,d-r)/d};}
    var n=Math.ceil(Math.hypot(q.x-p.x,q.z-p.z)/.2);
    for(var k=1;k<n;k++)if(terrainBlocked(a,p.x+(q.x-p.x)*k/n,p.z+(q.z-p.z)*k/n,.04))return false;return true;
  }
  function sync(){
    var e=RT.eng;if(e.units.some(function(u){return u.alive&&u.gx==null;}))e.bfInit();
    e.units.forEach(function(u){if(u.gx==null)return;
      // Legacy teleports, knockback and domain transitions are authoritative.
      if(!Number.isFinite(u.fx)||u._rtGX!==u.gx||u._rtGZ!==u.gy||u._rtZone!==zone(u)){u.fx=u.gx;u.fz=u.gy;}
      u._rtGX=u.gx;u._rtGZ=u.gy;u._rtZone=zone(u);if(!Number.isFinite(u.dir))u.dir=u.side==='enemy'?Math.PI:0;
      if(u.alive){u.ap=1000000;u.doneRound=false;timedEffects(u);}
    });
  }
  function move(u,dx,dz){
    var steps=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.15)),moved=false;
    for(var i=0;i<steps;i++){if(canStand(u,u.fx+dx/steps,u.fz)){u.fx+=dx/steps;moved=true;}if(canStand(u,u.fx,u.fz+dz/steps)){u.fz+=dz/steps;moved=true;}}
    u.gx=Math.round(u.fx);u.gy=Math.round(u.fz);u._rtGX=u.gx;u._rtGZ=u.gy;return moved;
  }
  function relocate(u){
    if(canStand(u,u.fx,u.fz))return;
    for(var r=.5;r<40;r+=.5)for(var a=0;a<16;a++){
      var x=u.fx+Math.cos(a*Math.PI/8)*r,z=u.fz+Math.sin(a*Math.PI/8)*r;
      if(canStand(u,x,z)){u.fx=x;u.fz=z;u.gx=Math.round(x);u.gy=Math.round(z);u._rtGX=u.gx;u._rtGZ=u.gy;return;}
    }
  }
  function push(events){
    (events||[]).forEach(function(e){if(e.text)RT.ui.appendLog(Object.assign({},e,{text:String(e.text).replace(/(\d+) 个?回合/g,function(_,n){return (+n*2)+' 秒';}).replace(/本回合/g,'当前时段')}));});
    var log=document.getElementById('bfLog');if(log)while(log.children.length>160)log.firstChild.remove();RT.dirty=true;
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
  function blocked(u){var b=u.buff||{},s=state(u);if(b.stun>0){s.stunUntil=Math.max(s.stunUntil,s.clock+b.stun*3000);b.stun=0;}return s.clock<s.stunUntil||RT.effectNow<(s.bindUntil||0)||!!(b.mindLock&&b.mindLock.left>0);}
  function withAttack(u,sk,fn){
    var old=RT.attack,hit=targets(sk,u);if(sk.scope==='one'&&geometry(sk).shape!=='line')hit=hit.slice(0,1);
    RT.attack={actor:u,targets:hit,skill:sk};try{return fn(hit);}finally{RT.attack=old;sync();}
  }
  function accepts(a,t){return !RT.attack||RT.attack.actor!==a||t.side===a.side||RT.attack.targets.indexOf(t)>=0;}
  function timeStopper(){return RT.eng.units.find(function(u){return u.alive&&!u.hidden&&u.buff&&u.buff.zaWorld>0;});}
  function stopped(u){var owner=timeStopper();return !!(owner&&owner!==u);}
  function clockRate(u){var marked=RT.eng.starMarkedEnemies?RT.eng.starMarkedEnemies():[];return (u.isPlayer?1:RT.worldScale)*(marked.indexOf(u)>=0?.5:1);}
  function defer(id,name,ap,resolve,options){
    var p=player(),o=options||{};
    if(!RT.on||!p||!p.alive||RT.eng.ended)return {ok:false,why:'战斗已经结束'};
    if(RT.casting||blocked(p)||stopped(p))return {ok:false,why:'当前无法开始另一个动作'};
    if((RT.cd[id]||0)>RT.now)return {ok:false,why:'该动作正在冷却'};
    if(o.validate){var why=o.validate();if(why)return {ok:false,why:why};}
    var sk=Object.assign({id:id,name:name,ap:[ap],kind:'tech',scope:'self'},o.skill),t=timing(sk,p,'normal');
    RT.casting={id:id,name:name,t0:RT.now,dur:t.cast,words:[],resolve:function(){
      if(o.validate){var why=o.validate();if(why)return {ok:false,why:why};}
      RT.commitPass=true;try{var r=o.attack?withAttack(p,sk,resolve):resolve();if(r&&r.ok!==false)RT.cd[id]=RT.now+t.cooldown;return r;}finally{RT.commitPass=false;sync();}
    }};
    RT.panelSkill=null;RT.dirty=true;return {ok:true,events:[{type:'info',text:'【'+name+'】开始准备……'}]};
  }
  function installEngine(e){
    RT.restore=[];e.rtMode=true;
    function wrap(name,maker){var original=e[name];if(!original)return;e[name]=maker(original.bind(e));RT.restore.push(function(){e[name]=original;});}
    wrap('bfDist',function(){return dist;});wrap('bfLos',function(){return lineOfSight;});
    ['pickEnemyTarget','pickAllyTarget'].forEach(function(name){wrap(name,function(orig){return function(){
      if(RT.attack&&RT.attack.targets.length)return RT.attack.targets[0];return orig.apply(null,arguments);
    };});});
    wrap('playerCastShadowSkill',function(orig){return function(){
      var attack=RT.attack,sk=attack&&attack.skill;
      if(sk&&sk.special==='shadowCast'&&!attack.targets.length&&!['heal','rabbit'].includes(sk.possessKey))return {ok:true,events:[{type:'info',text:'【'+sk.name+'】朝向内没有目标，攻击落空。'}]};
      return orig.apply(null,arguments);
    };});
    wrap('fixStuckUnits',function(){return function(){sync();e.units.filter(function(u){return u.alive&&!u.shell&&!u.hidden;}).forEach(relocate);return 0;};});
    ['performStrike','dealDamage'].forEach(function(name){wrap(name,function(orig){return function(a,t){if(!accepts(a,t))return 0;return orig.apply(null,arguments);};});});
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
        var args=Array.from(arguments),vortex=def[0]==='playerVortexDeclare';
        return defer('__panel:'+def[0],def[1],def[2],function(){return orig.apply(null,args);},
          {attack:vortex,skill:{special:vortex?'ult':undefined,scope:vortex?'all':'self'},validate:def[0]==='starTouch'?function(){var t=e.units[args[0]];return !t||!t.alive||dist(player(),t)>1?'需要在同一战场贴近目标后触碰':'';}:null});
      };});
    });
    wrap('npcSummonAI',function(orig){return function(u,ev){
      if(RT.summonPass)return orig(u,ev);var s=state(u);
      if(s.clock<(s.summonReady||0)||!e.hasFlag(u,'shadows')&&!e.hasFlag(u,'spiritControl'))return 0;
      s.summonReady=s.clock+4000;s.pendingSummon=function(){RT.summonPass=true;try{var out=[];orig(u,out);push(out);}finally{RT.summonPass=false;sync();}};return 0;
    };});
  }
  function panelOpen(){return ['bfSummonMask','bfPickMask','rtStage'].some(function(id){var e=document.getElementById(id);return e&&!e.classList.contains('hidden')&&getComputedStyle(e).display!=='none';});}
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
    if(RT.casting)return '正在施放 '+RT.casting.name;if(blocked(p))return '受到控制，暂时无法出手';
    if(stopped(p))return '对方的时间暂停尚未结束';
    if(sk.special==='shadowDive'&&p.buff.shadowDive)return '已经处于影潜中';
    if(sk.special==='court'&&!(p.buff.courtPending&&p.buff.courtPending.role==='accused')&&!(p.domainField&&p.domainField.flag==='judge'))return '需要先展开诛伏赐死领域';
    if((sk.special==='starmove'||sk.special==='startouch')&&!RT.eng.starChainActive())return '星链尚未展开或正在熔断';
    if(sk.special==='starmove'&&RT.eng.round>1)return '重排仅在开场时段可用，之后请用触碰';
    if(sk.special==='domain'){var d=(p.techDomains||[])[sk.domainIdx||0];if(d&&d.used)return '该领域已经展开或尚未恢复';}
    if(m.seal&&profOf(sk)<(mode==='both'?500:300))return '术式熟练度不足';
    if((mode==='chant'||mode==='both')&&!wordsOf(sk.name).length)return '这门招式没有咒词';
    if((RT.cd[sk.id]||0)>RT.now)return '冷却中 '+((RT.cd[sk.id]-RT.now)/1000).toFixed(1)+' 秒';
    if(RT.eng.ampActive(p)&&RT.eng.ampBlocks(sk))return '领域展延期间无法使用生得术式';
    var f=sk.flag||String(sk.id).split(':')[0];if(f!=='output'&&RT.eng.burned(p,f))return '这门术式正在熔断';
    if(sk.once&&p['_used_'+sk.id])return '本场已经使用过';
    if(sk.special==='ult'&&RT.eng.ultLeft(p,sk.flag)<=0)return '本场次数已经用尽';
    var cost=RT.eng.skillCpCost(sk,p,Math.min(m.stage,(sk.ap||[0]).length-1));if(p.cp<cost)return '咒力不足（需要 '+cost+'）';return '';
  }
  function request(id,mode,opts){
    if(!RT.on)return false;var sk=skill(id);if(!sk||sk.special==='bfmove'||sk.special==='filler')return false;mode=mode||'normal';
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
    clearInput();var el=RT.dom.stage;el.style.display='flex';el.querySelector('.rts-title').textContent=sk.name;
    el.querySelector('.rts-words').textContent=wordsOf(sk.name).map(function(w){return '『'+w+'』';}).join(' ')||'选择施放方式';
    var row=el.querySelector('.rts-row');row.replaceChildren();
    Object.keys(MODES).forEach(function(mode){var m=MODES[mode],t=timing(sk,player(),mode),b=document.createElement('button');b.dataset.mode=mode;b.textContent=m.label+' · '+(t.cast/1000).toFixed(2)+'秒';b.disabled=!!preflight(sk,mode);b.title=preflight(sk,mode)||('咒力 '+RT.eng.skillCpCost(sk,player(),Math.min(m.stage,(sk.ap||[0]).length-1)));b.onclick=function(){el.style.display='none';startCast(sk,mode,{});};row.appendChild(b);});
    var cancel=document.createElement('button');cancel.textContent='取消';cancel.onclick=function(){el.style.display='none';};row.appendChild(cancel);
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
      routeResult(r);if(!r||r.ok!==false){RT.cd[c.id]=RT.now+c.cooldown;emitFX(player(),sk,targets(sk,player()));}
    }catch(e){error(e);}sync();RT.dirty=true;
  }
  function summon(keys){
    if(!RT.on||!player().alive)return {ok:false,why:'战斗已经结束'};if(RT.casting||blocked(player())||stopped(player()))return {ok:false,why:'当前无法念名召唤'};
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
  function npcSkill(a,u){var name=typeof a.move==='string'?a.move:a.move&&a.move.name||a.name||'咒力打击',base=a.move?RT.eng.npcMoveCard(u,name):{};
    return Object.assign({},base,{id:a.skillId||a.special||a.name,name:name,kind:a.kind||base.kind||'melee',scope:a.special==='domain'||a.special==='ult'?'all':base.scope||'one',ap:[a.ap==null?15:a.ap],spd:[a.spd||10],special:a.special||base.special});}
  function approachRange(u){
    var e=RT.eng,r=.85;
    e.unitMoves(u).forEach(function(name){var sk=e.npcMoveCard(u,name);if(sk.scope==='self'||e.skillCpCost(sk,u,0)>u.cp||e.burned(u,sk.flag)||e.ampActive(u)&&e.ampBlocks(sk))return;
      r=Math.max(r,Math.min(3,e.bfRangeOf(sk).max*.85));});
    return r;
  }
  function pathTo(u,target,range){
    var f=RT.eng.bfGrid(zone(u)),start=[Math.round(u.fx),Math.round(u.fz)],goal=point(target),open=[{x:start[0],z:start[1],g:0,h:dist(u,target),prev:null}],seen=new Map(),dirs=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]],count=0;
    seen.set(start.join(','),0);
    while(open.length&&count++<f.cols*f.rows*4){
      open.sort(function(a,b){return a.g+a.h-b.g-b.h;});var cur=open.shift();
      var at={fx:cur.x,fz:cur.z,zone:u.zone};
      if(dist(at,target)<=Math.max(1.05,range)&&lineOfSight(at,target)){var out=[];while(cur.prev){out.unshift([cur.x,cur.z]);cur=cur.prev;}return out;}
      dirs.forEach(function(d){var x=cur.x+d[0],z=cur.z+d[1],g=cur.g+Math.hypot(d[0],d[1]),k=x+','+z;
        if(seen.has(k)&&seen.get(k)<=g||!canStand(u,x,z))return;
        if(d[0]&&d[1]&&(!canStand(u,cur.x+d[0],cur.z)||!canStand(u,cur.x,cur.z+d[1])))return;
        seen.set(k,g);open.push({x:x,z:z,g:g,h:Math.hypot(x-goal.x,z-goal.z),prev:cur});
      });
    }return [];
  }
  function pursue(u,target,dt,range){
    if(!target)return;range=range==null?approachRange(u):range;
    if(dist(u,target)<=range&&lineOfSight(u,target))return;
    var a=point(u),b=point(target),s=state(u),step=(1.8+speed(u)*.075)*dt;
    if(!s.goal||Math.hypot(s.goal.x-b.x,s.goal.z-b.z)>.75||s.pathRange!==range){s.path=null;s.pathAt=0;}
    while(s.path&&s.path.length&&Math.hypot(s.path[0][0]-u.fx,s.path[0][1]-u.fz)<.08)s.path.shift();
    if(s.path&&s.path.length&&!canStand(u,s.path[0][0],s.path[0][1])){s.path=null;s.pathAt=0;}
    var next=s.path&&s.path[0],dx=(next?next[0]:b.x)-a.x,dz=(next?next[1]:b.z)-a.z;
    var len=Math.hypot(dx,dz),angle=Math.atan2(dz,dx);u.dir=angle;
    var travel=Math.min(step,len);move(u,Math.cos(angle)*travel,Math.sin(angle)*travel);
    var moved=Math.hypot(u.fx-a.x,u.fz-a.z);
    if(moved<travel*.75&&s.clock>=(s.pathAt||0)){
      s.path=pathTo(u,target,range);s.goal={x:b.x,z:b.z};s.pathRange=range;s.pathAt=s.clock+350;
    }
  }
  function ai(u,dt){
    var s=state(u);if(!u.alive||u.hidden||u.mundane||u.shell||u.judgePet||blocked(u)||u.buff.shadowDive){s.cast=null;return;}
    var enemies=foes(u),target=enemies.sort(function(a,b){return dist(u,a)-dist(u,b);})[0];if(!target)return;
    if(RT.eng.cfg.hunt&&u.side==='enemy'&&dist(u,target)>20)return;
    if(s.cast){
      if(s.clock<s.cast.until)return;var c=s.cast;s.cast=null;
      if(c.resolve)c.resolve();else{u._lockedTarget=c.target&&c.target.alive?c.target:target;withAttack(u,c.sk,function(hit){push(RT.eng.execOne(u,c.action));emitFX(u,c.sk,hit);});}
      s.ready=s.clock+(c.cooldown||1200);return;
    }
    var desired=approachRange(u);
    if(s.clock<s.ready||s.clock<s.decide){pursue(u,target,dt,desired);return;}
    s.decide=s.clock+180;var ev=[],a;u._actCount=0;u.ap=1000000;
    try{a=RT.eng.npcPickAction(u,ev);}catch(e){error(e);}push(ev);sync();
    if(s.pendingSummon){s.cast={name:'念名召唤',until:s.clock+900*pace(u),resolve:s.pendingSummon};s.pendingSummon=null;return;}
    if(!a||a.special==='bfmove'){pursue(u,target,dt);return;}
    var sk=npcSkill(a,u),range=RT.eng.bfRangeOf(sk);target=u._lockedTarget&&u._lockedTarget.alive&&zone(u._lockedTarget)===zone(u)?u._lockedTarget:target;
    u.dir=Math.atan2(target.fz-u.fz,target.fx-u.fx);
    if(geometry(sk).shape!=='self'&&!['domain','ult','charge'].includes(a.special)&&!targets(sk,u).length){pursue(u,target,dt,Math.max(.6,range.max*.85));return;}
    var t=timing(sk,u,'normal');s.cast={name:sk.name,sk:sk,action:a,target:target,until:s.clock+t.cast,cooldown:t.cooldown};
  }
  function effects(){
    var e=RT.eng,out=[];RT.effectPass=true;
    try{e.units.slice().forEach(function(u){if(u.alive)e.domainSureVolley(u,out);});out=out.concat(e.endRound());if(!e.ended)out=out.concat(e.beginRound());}
    finally{RT.effectPass=false;e.phase='plan';e.awaitingPlayer=true;sync();}
    push(out.filter(function(ev){return !/第 \d+ 回合/.test(ev.text||'');}));
  }
  function inputVector(){var k=RT.keys,x=RT.stick.x+(k.d||k.arrowright?1:0)-(k.a||k.arrowleft?1:0),z=RT.stick.y+(k.s||k.arrowdown?1:0)-(k.w||k.arrowup?1:0),n=Math.hypot(x,z);if(n>1){x/=n;z/=n;}return {x:x,z:z};}
  function tick(dt,force){
    if(!RT.on||RT.finished)return;var e=RT.eng,p=player();sync();if(e.ended){finish();return;}
    if(p.buff.courtPending&&p.buff.courtPending.role==='accused'&&!panelOpen()){clearInput();privatePanel('openCourt','accused');}
    var v=inputVector(),wants=!!(v.x||v.z),paused=RT.manualPause||document.hidden||panelOpen()||RT.ui._introDone===false;
    faceTarget();RT.active=!paused&&(!!force||wants||!!RT.casting||!!RT.keys[' ']||RT.waiting||RT.ui.auto);if(!RT.active)return;
    var enemy=e.alive('enemy'),avg=enemy.reduce(function(n,u){return n+speed(u);},0)/(enemy.length||1);
    RT.relSpeed=clamp(speed(p)/Math.max(1,avg),.5,2.5);RT.worldScale=1/RT.relSpeed;
    if(!stopped(p))RT.now+=dt*1000*clockRate(p);RT.time=RT.now/1000;e.now=RT.now;
    if(!timeStopper())RT.effectNow+=dt*1000;e.effectNow=RT.effectNow;
    e.units.forEach(function(u){if(!stopped(u)){state(u).clock+=dt*1000*clockRate(u);if(u.alive)timedEffects(u);}});
    if(!stopped(p)&&!blocked(p)&&wants){RT.dir=Math.atan2(v.z,v.x);var step=(1.8+speed(p)*.075)*dt*clockRate(p);RT.moving=move(p,v.x*step,v.z*step);}else RT.moving=false;p.dir=RT.dir;
    if(RT.ui.auto&&!RT.casting&&!blocked(p)&&!stopped(p))autoPlayer(dt*clockRate(p));
    faceTarget();
    if(RT.casting&&!stopped(p)){if(blocked(p)){tip('受到控制，蓄力被打断');RT.casting=null;}else if(RT.now+.001>=RT.casting.t0+RT.casting.dur)release();}
    e.units.slice().forEach(function(u){if(!u.isPlayer&&!e.ended&&!stopped(u))ai(u,dt*clockRate(u));});
    if(!timeStopper()){
      var timed=[];
      e.updateDomainClashes(RT.effectNow,timed);sync();
      e.units.slice().forEach(function(u){
        var s=state(u);
        if(!u.alive)return;
        if(u.makora)e.makoraWheel(u,timed);
        e.timedHealing(u,RT.effectNow,timed);
        while(RT.effectNow+.001>=s.recoveryAt){s.recoveryAt+=1000;e.healingSecond(u,timed);}
      });
      push(timed);
    }
    // Shared effect periods use the battle clock. A domain's own speed buff must
    // never extend its lifespan; relative slowdown applies to NPC action clocks.
    if(!timeStopper())RT.effectClock+=dt*1000;while(RT.effectClock+.001>=CFG.effectMs&&!e.ended){RT.effectClock=Math.max(0,RT.effectClock-CFG.effectMs);effects();}
    var ev=[];e.checkEnd(ev);if(ev.length)push(ev);if(e.ended)finish();
  }
  function autoPlayer(dt){
    var p=player(),t=lockedTarget()||foes(p).sort(function(a,b){return dist(p,a)-dist(p,b);})[0];if(!t)return;
    RT.dir=Math.atan2(t.fz-p.fz,t.fx-p.fx);p.dir=RT.dir;
    var options=(p.skillBar||[]).filter(function(s){return !s.special&&!preflight(s,'normal');}).sort(function(a,b){return (b.mult||[1])[0]-(a.mult||[1])[0];});
    var sk=options.find(function(s){return targets(s,p).length;});if(sk)startCast(sk,'normal',{});else pursue(p,t,dt);
  }
  function frame(ts){
    if(!RT.on)return;var dt=Math.min(.1,Math.max(0,(ts-(RT.last||ts))/1000));RT.last=ts;RT.accumulator+=dt*clamp(RT.ui.speed||1,1,5);
    try{while(RT.accumulator>=CFG.step&&RT.on){tick(CFG.step);RT.accumulator-=CFG.step;}}catch(e){error(e);RT.manualPause=true;clearInput();}
    if(RT.on){paint();RT.raf=requestAnimationFrame(frame);}
  }
  function clearInput(){RT.keys={};RT.stick={x:0,y:0};RT.waiting=false;RT.moving=false;if(RT.dom)RT.dom.knob.style.transform='';}
  function paint(){
    if(!RT.dom)return;var c=RT.casting,d=RT.dom;d.cast.style.display=c?'block':'none';
    if(c){var q=clamp((RT.now-c.t0)/c.dur,0,1),wi=Math.min((c.words||[]).length-1,Math.floor(q*(c.words||[]).length));d.fill.style.width=q*100+'%';d.castText.textContent=c.name+' · '+(c.words&&c.words[wi]||(c.seal?'结印':'蓄力'))+' · '+Math.max(0,(c.dur-RT.now+c.t0)/1000).toFixed(1)+'秒';}
    var stop=timeStopper();d.status.textContent=(RT.manualPause?'已暂停':stop?(stop.isPlayer?'你的':'敌方')+'时间暂停':RT.active?'时间流动':'时停思考')+' · '+RT.time.toFixed(1)+'秒 · 世界 ×'+RT.worldScale.toFixed(2);
    d.pause.textContent=RT.manualPause?'继续':'暂停';d.arrow.style.transform='rotate('+(RT.dir*180/Math.PI+90)+'deg)';if(RT.tipUntil<=RT.now)d.tip.textContent='';
    if(RT.dirty||RT.now-(RT.lastRender||0)>250){RT.lastRender=RT.now;RT.dirty=false;try{RT.ui.render();RT.ui.renderSkillBar();}catch(e){error(e);}}
    document.querySelectorAll('#modalBox .rt-skill').forEach(function(card){
      var id=card.dataset.rt||card.dataset.sx||card.dataset.bx||card.dataset.cpx,sk=skill(id);if(!sk)return;
      if(sk.special==='bfmove'||sk.special==='filler'){card.style.display='none';return;}
      var left=Math.max(0,(RT.cd[id]||0)-RT.now),t=timing(sk,player(),'normal'),g=geometry(sk),meta=card.querySelector('.meta');
      if(meta)meta.textContent='冷却 '+((left||t.cooldown)/1000).toFixed(1)+'秒 · 蓄力 '+(t.cast/1000).toFixed(2)+'秒 · 咒力 '+RT.eng.skillCpCost(sk,player(),0)+' · '+({cone:'前方锥形',circle:'圆形范围',line:'前方直线',self:'自身'}[g.shape])+' '+(g.max>=99?'∞':g.max);
      card.classList.toggle('is-na',!!preflight(sk,'normal'));card.disabled=false;card.style.opacity=left?'.48':'';card.title=preflight(sk,'normal')||'按当前朝向施放';card.setAttribute('role','button');card.tabIndex=0;
    });
    document.querySelectorAll('#modalBox .rt-borrow-head,#modalBox .rt-shadow-head').forEach(function(el){el.textContent=describe(el.textContent);});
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
      #rtStatus{margin-right:auto;background:#0c0922cc;color:#ddcfa9;padding:5px 8px;border-radius:6px;font-size:11px}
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
    [['↑',-Math.PI/2,34,0],['↗',-Math.PI/4,62,7],['→',0,68,34],['↘',Math.PI/4,62,62],['↓',Math.PI/2,34,68],['↙',3*Math.PI/4,7,62],['←',Math.PI,0,34],['↖',-3*Math.PI/4,7,7]].forEach(function(d){var b=document.createElement('button');b.className='rc-d';b.textContent=d[0];b.style.cssText='left:'+d[2]+'px;top:'+d[3]+'px';b.title='原地转向并解除目标锁定（不计时）';b.onclick=function(){RT.target=null;RT.ui.selectedTargetIdx=null;RT.dirty=true;RT.dir=d[1];player().dir=RT.dir;paint();};compass.appendChild(b);});
    var tools=document.createElement('div');tools.id='rtTools';tools.innerHTML='<span id="rtStatus"></span><button id="rtWait">推进时间 [空格]</button><button id="rtPause">暂停</button><button id="rtAmp" style="display:none">展延</button>';
    var cast=document.createElement('div');cast.id='rtCast';cast.innerHTML='<div id="rtcTrack"><div id="rtcFill"></div></div><div id="rtcTxt"></div>';
    var tipEl=document.createElement('div');tipEl.id='rtTip';var stage=document.createElement('div');stage.id='rtStage';stage.innerHTML='<div class="rts-box"><div class="rts-title"></div><div class="rts-words"></div><div class="rts-row"></div><p style="color:#aaa;font-size:12px">结印 300% · 咏唱＋结印 500% · 结印期间可以移动与转向</p></div>';
    [pad,tools,cast,tipEl].forEach(function(e){host.appendChild(e);});document.getElementById('modalBox').appendChild(stage);
    RT.dom={pad:pad,tools:tools,cast:cast,tip:tipEl,stage:stage,knob:pad.querySelector('#rtKnob'),fill:cast.querySelector('#rtcFill'),castText:cast.querySelector('#rtcTxt'),status:tools.querySelector('#rtStatus'),pause:tools.querySelector('#rtPause'),arrow:pad.querySelector('#rtArrow')};
    RT.dom.pause.onclick=function(){RT.manualPause=!RT.manualPause;clearInput();};
    pad.querySelector('#rtSummon').onclick=function(){if(RT.casting)return tip('施放中无法召唤');clearInput();RT.ui.openSummon();};
    var wait=tools.querySelector('#rtWait');listen(wait,'pointerdown',function(e){RT.waiting=true;wait.setPointerCapture(e.pointerId);e.preventDefault();});
    ['pointerup','pointercancel','lostpointercapture'].forEach(function(n){listen(wait,n,function(){RT.waiting=false;});});
    var stick=pad.querySelector('#rtStick'),pointer=null;
    function drag(e){var r=stick.getBoundingClientRect(),dx=e.clientX-r.left-r.width/2,dz=e.clientY-r.top-r.height/2,len=Math.hypot(dx,dz),mag=clamp(len/(r.width*.34),0,1);RT.stick=len&&mag>.18?{x:dx/len*mag,y:dz/len*mag}:{x:0,y:0};RT.dom.knob.style.transform='translate('+(RT.stick.x*36)+'px,'+(RT.stick.y*36)+'px)';}
    listen(stick,'pointerdown',function(e){if(pointer!==null)return;pointer=e.pointerId;stick.setPointerCapture(pointer);drag(e);e.preventDefault();});listen(stick,'pointermove',function(e){if(pointer===e.pointerId)drag(e);});
    ['pointerup','pointercancel','lostpointercapture'].forEach(function(n){listen(stick,n,function(e){if(pointer===e.pointerId){pointer=null;RT.stick={x:0,y:0};RT.dom.knob.style.transform='';}});});
    listen(window,'keydown',function(e){if(/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)||e.isComposing)return;var k=e.key.toLowerCase();if(k==='escape'){RT.dom.stage.style.display='none';clearInput();return;}if(['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright',' '].indexOf(k)>=0){if(!panelOpen())RT.keys[k]=true;e.preventDefault();}if(k==='p'&&!e.repeat){RT.manualPause=!RT.manualPause;clearInput();}});
    listen(window,'keyup',function(e){delete RT.keys[e.key.toLowerCase()];});listen(window,'blur',clearInput);listen(document,'visibilitychange',function(){clearInput();RT.last=0;});
    var modal=document.getElementById('modalBox');
    function cardID(card){return card.dataset.rt||card.dataset.sx||card.dataset.bx||card.dataset.cpx;}
    listen(modal,'click',function(e){var card=e.target.closest('.rt-skill');if(!card||!cardID(card))return;e.preventDefault();e.stopImmediatePropagation();request(cardID(card));},true);
    listen(modal,'keydown',function(e){if((e.key==='Enter'||e.key===' ')&&e.target.matches('.rt-skill')){e.preventDefault();e.stopImmediatePropagation();request(cardID(e.target));}},true);
    if(RT.eng.cfg.player.adv&&RT.eng.cfg.player.adv.domainAmp){var amp=tools.querySelector('#rtAmp');amp.style.display='';amp.onclick=function(){if(RT.casting)return tip('施放中无法切换展延');var on=RT.eng.toggleDomainAmp();push([{type:'skill',text:on?'【领域展延】展开':'【领域展延】解除'}]);};}
  }
  function begin(e,ui){
    abort();RT.eng=e;RT.ui=ui;RT.on=true;RT.finished=false;RT.time=0;RT.now=0;RT.last=0;RT.effectClock=0;RT.effectNow=0;RT.accumulator=0;RT.cd={};RT.states=new Map();RT.casting=null;RT.errors=[];RT.manualPause=false;RT.dir=0;RT.lastRender=0;RT.active=false;RT.worldScale=1;RT.relSpeed=1;RT.panelSkill=null;clearInput();sync();
    if(window.City3D){e.rtCityOffset={x:53-e.player.fx,z:51-e.player.fz};
      var old=e.field;e.field=Object.assign({},old,{cells:old.cells.map(function(c,i){var x=i%old.cols,z=Math.floor(i/old.cols),block=City3D.blocked(x+e.rtCityOffset.x,z+e.rtCityOffset.z,CFG.radius);return Object.assign({},c,{block:block,cover:block});})});
    }
    installEngine(e);e.effectNow=0;e.domainClashes=new Map();RT.target=null;e.player.handSealBonus=e.cfg.player.handSealBonus||1;e.phase='plan';e.awaitingPlayer=true;e.round=1;ui.selectedTargetIdx=null;if(window.BattleMap)BattleMap.selectedTargetIdx=-1;sync();e.units.filter(function(u){return u.alive&&!u.shell&&!u.hidden;}).forEach(relocate);
    buildDOM();RT.dirty=true;paint();push([{type:'info',text:'【实时战斗】摇杆 / WASD 移动，右栏选敌后持续朝向目标，再点目标或点击罗盘解除锁定。停止操作即停时，按住空格推进时间。结印期间可以移动、转向；暂停时冷却和敌人同时冻结。'}]);RT.raf=requestAnimationFrame(frame);
  }
  function abort(){
    RT.on=false;if(RT.raf)cancelAnimationFrame(RT.raf);RT.raf=0;RT.listeners.splice(0).forEach(function(fn){fn();});if(RT.restore)RT.restore.splice(0).forEach(function(fn){fn();});if(RT.eng)RT.eng.rtMode=false;RT.commitPass=false;
    clearInput();RT.casting=null;RT.attack=null;RT.panelSkill=null;RT.target=null;
    if(RT.dom){['pad','tools','cast','tip','stage'].forEach(function(k){RT.dom[k].remove();});RT.dom=null;}var m=document.getElementById('modalBox');if(m)m.classList.remove('rt-on');
  }
  function finish(){if(RT.finished)return;RT.finished=true;var ui=RT.ui,win=RT.eng.result==='win';abort();ui.finish(win);}
  function input(action,opts){
    if(action==='domain'||action==='domain2'){var idx=opts&&opts.domainIdx!=null?opts.domainIdx:action==='domain2'?1:0;
      var sk=player().skillBar.find(function(s){return s.special==='domain'&&(s.domainIdx||0)===idx;});return sk?request(sk.id,'normal',opts||{}):false;}
    var s=player().skillBar.find(function(sk){return action==='melee'?sk.id==='basic':sk.special===action;});return s?request(s.id):false;
  }
  window.BattleRT={enabled:true,begin:begin,abort:abort,isOn:function(){return RT.on;},request:request,input:input,describe:describe,consume:function(events){push(events);sync();},_RT:RT,config:CFG,
    defer:defer,selectTarget:selectTarget,committing:function(){return !!RT.commitPass;},
    step:function(seconds,force){for(var t=0;t<seconds-1e-8&&RT.on;t+=CFG.step)tick(Math.min(CFG.step,seconds-t),force);paint();},
    targets:function(id,u){return targets(skill(id),u||player());},geometry:geometry,canStand:canStand,move:move,lineOfSight:lineOfSight,timing:timing,
    snapshot:function(){return {on:RT.on,time:RT.time,active:RT.active,worldScale:RT.worldScale,casting:RT.casting&&RT.casting.id,cd:Object.assign({},RT.cd),errors:RT.errors.slice(),units:RT.eng&&RT.eng.units.map(function(u){return {name:u.name,side:u.side,alive:u.alive,x:u.fx,z:u.fz,zone:zone(u),hp:u.hp,cast:state(u).cast&&state(u).cast.name};})};}};
})();
