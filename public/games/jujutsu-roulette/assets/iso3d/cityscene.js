// IsoCity projection is shared by the floor, scene furniture and fighters.
window.ShibuyaInteriorArt=(()=>{
  function path(c,P,points,fill,stroke){
    c.beginPath();points.forEach(([x,h,z],i)=>{const p=P.project(x,h,z,{});if(i)c.lineTo(p.x,p.y);else c.moveTo(p.x,p.y);});
    if(fill){c.closePath();c.fillStyle=fill;c.fill();}if(stroke){c.strokeStyle=stroke;c.lineWidth=1.1;c.stroke();}
  }
  const quad=(c,P,x,z,x2,z2,h,color)=>path(c,P,[[x,h,z],[x2,h,z],[x2,h,z2],[x,h,z2]],color);
  function block(c,P,x,z,x2,z2,h,color,base=0){
    path(c,P,[[x2,base,z],[x2,base,z2],[x2,h,z2],[x2,h,z]],'#444c50');
    path(c,P,[[x,base,z2],[x2,base,z2],[x2,h,z2],[x,h,z2]],'#656563');
    quad(c,P,x,z,x2,z2,h,color);
  }
  function textAt(c,P,x,h,z,s,color){
    const p=P.project(x,h,z,{});c.save();c.textAlign='center';c.font='bold 16px sans-serif';
    c.lineWidth=4;c.strokeStyle='#202529';c.strokeText(s,p.x,p.y);c.fillStyle=color;c.fillText(s,p.x,p.y);c.restore();
  }
  function ground(c,P,T){
    c.fillStyle='#161e22';c.fillRect(0,0,P.width,P.height);
    const x=T.offsetX,z=T.offsetZ,w=T.cols,h=T.rows;
    for(const b of T.ground)quad(c,P,b.x,b.z,b.x2,b.z2,0,b.color);
    for(let i=2;i<w-1;i+=2)path(c,P,[[x+i,.01,z+1],[x+i,.01,z+h-1]],null,'#ffffff13');
    for(let i=2;i<h-1;i+=2)path(c,P,[[x+1,.01,z+i],[x+w-1,.01,z+i]],null,'#ffffff16');
    block(c,P,x+1,z+1,x+w-1,z+1.24,3,'#839395');block(c,P,x+1,z+1.25,x+1.23,z+h-1,2.6,'#728383');
    for(let i=3;i<w-2;i+=5){
      path(c,P,[[x+i,1.25,z+1.27],[x+i+3,1.25,z+1.27],[x+i+3,2.3,z+1.27],[x+i,2.3,z+1.27]],'#273a43',T.accent);
    }
    const a=T.exit;quad(c,P,a.x-1.5,a.z-.7,a.x+1.5,a.z+.7,.02,'#46786c');
    textAt(c,P,a.x,.1,a.z,'↓ 出口','#ceffe8');textAt(c,P,T.inspect.x,1.8,T.inspect.z,T.room,T.accent);
  }
  function prop(c,P,b){
    const {x,z,x2,z2,h,color,furniture:f}=b,w=x2-x,d=z2-z;
    block(c,P,x,z,x2,z2,h,color);
    if(/架|柜/.test(f)){
      for(let tier=0;tier<2;tier++)for(let i=0;i<7;i++){
        const a=x+.12+i*(w-.24)/7,t=(tier+.2)*h/2;
        path(c,P,[[a,t,z2+.015],[a+w*.09,t,z2+.015],[a+w*.09,t+h*.29,z2+.015],[a,t+h*.29,z2+.015]],['#d3ad7d','#7f9290','#d69282','#b4b4a6'][(tier+i)%4]);
      }
    }else if(/沙发|椅|座/.test(f)){
      block(c,P,x,z,x2,z+d*.22,h+.55,'#948c83',h);for(let i=x+.8;i<x2-.3;i+=1.35)path(c,P,[[i,h+.01,z+d*.24],[i,h+.01,z2-.1]],null,'#475355');
    }else if(/雕塑|展台/.test(f)){
      const a=(x+x2)/2,e=(z+z2)/2;path(c,P,[[a-1,h,e],[a,h,e+1],[a+.85,h,e],[a,h+1.9,e]],'#b7c2ba','#f3ddba');
    }else if(/隔墙/.test(f)){
      path(c,P,[[x,h*.7,z2],[x2,h*.7,z2]],null,'#e6c581');
    }else if(/音箱|试听/.test(f)){
      const p=P.project((x+x2)/2,h*.6,z2,{});c.fillStyle='#202c32';c.beginPath();c.arc(p.x,p.y,7,0,Math.PI*2);c.fill();
    }else{
      quad(c,P,x+w*.14,z+d*.2,x+w*.45,z+d*.59,h+.02,'#d6cfaf');
      block(c,P,x+w*.64,z+d*.22,x+w*.86,z+d*.38,h+.25,'#45666c',h);
    }
  }
  return {ground,prop};
})();
/**
 * IsoCity —— 用**真实的 100×100 新宿街区**当 2.5D 战场（来自 jsdh-scrape 的 src/core/projection.js）
 *
 *   与 arena3d / field3d 的区别：
 *     · arena3d ＝ 抄来的「结界竞技场」（紫地 + 橙色十字墙，用户已否决这套外观）
 *     · field3d ＝ 我们现役 ASCII 战场竖起来（20×14 小场地）
 *     · cityscene ＝ **真实楼房的街区**：街道、楼宇立面、霓虹、公园、碰撞格全用原件那套，
 *       战斗就发生在街头（正对死灭洄游「结界内」的感觉）
 *
 *   坐标：世界 1 单位＝1 格；单位画在 (x,z)，相机跟随；缩放用**整幅 canvas 变换**（这样建筑缓存
 *   与地面图集一起缩放；注意 city 的缓存精灵是按 zoom=1 烘焙的，所以 P 的宽高要用 css/zoom 折算）。
 *
 *   用法：
 *     const sc = IsoCity.create(canvas, {tod:'night', zoom:0.55});
 *     sc.resize(w,h); sc.setCamera(x,z);
 *     sc.draw({units:[{x,z,image,face,hp,maxHp,name,isPlayer,dead,walking,phase}], time});
 */
(function () {
  'use strict';

  var _t = { x: 0, y: 0, scale: 1 };
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function drawGroundWards(ctx, P, layer, zoom) {
    const box = layer.bounds, q = {};
    const vertex = (x, z, first) => {
      P.project(x, 0, z, q);
      if (first) ctx.moveTo(q.x, q.y); else ctx.lineTo(q.x, q.y);
    };
    const polar = (ward, radius, angle, first) =>
      vertex(ward.x + radius * Math.cos(angle), ward.z + radius * Math.sin(angle), first);
    const ring = (ward, radius) => {
      ctx.beginPath();
      for (let i = 0; i < 64; i++) polar(ward, radius, i * Math.PI / 32, i === 0);
      ctx.closePath();
    };
    ctx.save();
    ctx.beginPath();
    vertex(box.x, box.z, true);
    vertex(box.x + box.cols, box.z);
    vertex(box.x + box.cols, box.z + box.rows);
    vertex(box.x, box.z + box.rows);
    ctx.closePath();
    ctx.clip();
    for (const w of layer.rings) {
      const simple = w.kind === 'simple';
      ctx.strokeStyle = simple ? '#82e6bf' : '#ffdb9a';
      ctx.fillStyle = simple ? 'rgba(71,222,163,.13)' : 'rgba(247,185,94,.16)';
      ctx.lineWidth = 2 / zoom;
      ctx.setLineDash(w.hp < .5 ? [4 / zoom, 3 / zoom] : []);
      ring(w, w.radius);
      ctx.fill();
      ctx.stroke();
      if (!simple) continue;
      ctx.save();
      ctx.globalAlpha *= .48;
      ctx.setLineDash([]);
      ctx.lineWidth = 1 / zoom;
      ring(w, w.radius * .88);
      ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i < 12; i++) {
        const angle = i * Math.PI / 6;
        polar(w, w.radius * .88, angle, true);
        polar(w, w.radius * .97, angle);
      }
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  function polygon(ctx, points, fill) {
    ctx.beginPath();
    points.forEach(function(p,i){if(i)ctx.lineTo(p[0],p[1]);else ctx.moveTo(p[0],p[1]);});
    ctx.closePath();ctx.fillStyle=fill;ctx.fill();
  }

  const chapterBox=(ctx,P,x,z,x2,z2,color,y=0)=>{
    const ps=[[x,z],[x2,z],[x2,z2],[x,z2]].map(([a,b])=>P.project(a,y,b,{}));
    polygon(ctx,ps.map(p=>[p.x,p.y]),color);
  };
  const streetArtCache=new WeakMap();
  const streetHash=(a,b)=>((Math.imul(Math.floor(a*98.3),73856093)^Math.imul(Math.floor(b*81.9),19349663))>>>0);
  const streetPoint=(P,x,z,h=0)=>{const q=P.project(x,h,z,{});return [q.x,q.y];};
  const streetPoly=(ctx,P,pts,fill,h=0)=>polygon(ctx,pts.map(([x,z])=>streetPoint(P,x,z,h)),fill);
  function streetLine(ctx,P,pts,color,width=1,h=0){
    ctx.beginPath();
    for(let i=0;i<pts.length;i++){
      const q=streetPoint(P,pts[i][0],pts[i][1],h);
      if(i)ctx.lineTo(...q);else ctx.moveTo(...q);
    }
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
  }
  const streetStrip=(ctx,P,x,z,dx,dz,length,width,color,h=0)=>{
    const a=length/2,b=width/2;
    streetPoly(ctx,P,[[x-dx*a-dz*b,z-dz*a+dx*b],[x+dx*a-dz*b,z+dz*a+dx*b],
      [x+dx*a+dz*b,z+dz*a-dx*b],[x-dx*a+dz*b,z-dz*a-dx*b]],color,h);
  };
  function streetArt(T){
    if(streetArtCache.has(T))return streetArtCache.get(T);
    const scenes=(T.sceneSites||[]).filter(p=>Number.isFinite(p.x+p.z));
    const cross=scenes.find(p=>/cross|scramble/i.test(p.kind||'')||/交差点|八公.*路口/.test(p.label||''));
    const segments=[],decor=[],grid=new Map(),props=new Map(),BIN=24;
    const insert=(index,item,x,z,x2=x,z2=z)=>{
      for(let i=Math.floor(x/BIN);i<=Math.floor(x2/BIN);i++)
        for(let j=Math.floor(z/BIN);j<=Math.floor(z2/BIN);j++){
          const k=i+':'+j;if(!index.has(k))index.set(k,[]);index.get(k).push(item);
        }
    };
    // Split long OSM ways only for culling; each segment keeps its original compass angle.
    T.roads.forEach(r=>{
      for(let i=1;i<r.pts.length;i++){
        const [a,b]=r.pts[i-1],[c,d]=r.pts[i],length=Math.hypot(c-a,d-b);
        if(length<.02)continue;
        const dx=(c-a)/length,dz=(d-b)/length;
        const segment={a,b,c,d,dx,dz,length,width:r.width,kind:r.kind};
        segments.push(segment);
        if(r.width>=4.5&&length>4.2){
          const nx=-dz,nz=dx;
          for(let j=4;j<length-2;j+=12){
            const seed=streetHash(a+dx*j,b+dz*j),side=seed%2?1:-1,s=side*(r.width/2+.55);
            const x=a+dx*j+nx*s,z=b+dz*j+nz*s;
            decor.push({x,z,dx,dz,kind:seed%10<6?'lamp':seed%10<8?'bollards':'vending',seed});
          }
        }
      }
    });
    for(const s of segments){
      const pad=s.width*.5+2;
      insert(grid,s,Math.min(s.a,s.c)-pad,Math.min(s.b,s.d)-pad,Math.max(s.a,s.c)+pad,Math.max(s.b,s.d)+pad);
    }
    for(const b of T.objects)insert(props,{prop:b,d:b.x2+b.z2},b.x,b.z,b.x2,b.z2);
    for(const p of decor)insert(props,{street:p,d:p.x+p.z},p.x,p.z);
    for(const p of scenes)insert(props,{site:p,d:p.x+p.z+.025},p.x,p.z);
    const result={cross,grid,props,BIN};
    streetArtCache.set(T,result);
    return result;
  }
  function streetInView(art,index,{x0,x1,z0,z1}){
    const near=new Set();
    for(let x=Math.floor(x0/art.BIN);x<=Math.floor(x1/art.BIN);x++)
      for(let z=Math.floor(z0/art.BIN);z<=Math.floor(z1/art.BIN);z++)
        for(const s of index.get(x+':'+z)||[])near.add(s);
    return [...near];
  }
  const streetSkins=[
    ['#465565','#293645','#7e8d97','#adc5bd','#79cbe1'],
    ['#765768','#463348','#ac8992','#f1c690','#fb779c'],
    ['#576d68','#2c4548','#96a89e','#90c9c0','#83ded0'],
    ['#68616f','#403745','#a18d99','#d5bb9f','#b4a8f7'],
    ['#75685d','#473c40','#a99a85','#e9b87f','#ff9274']
  ];
  const streetLandmarks=[
    [/109/i,'109','fashion'],[/QFRONT|Q.?FRONT|大屏/i,'QFRONT','screen'],
    [/ヒカリエ|HIKARIE|光之城|高层综合/i,'HIKARIE','glass'],[/藍塔|蓝塔|CERULEAN/i,'CERULEAN','glass'],
    [/STREAM|溪流|川沿/i,'STREAM','glass'],[/MARK CITY|马克城|马克城市/i,'MARK CITY','station'],
    [/PARCO|帕尔科/i,'PARCO','fashion'],[/MEGA DON|唐吉诃德/i,'MEGA DONKI','market'],
    [/涩谷站|渋谷駅|车站|東横店|东横店|station|站前/i,'渋谷駅','station'],
    [/北谷|代代木|宫下|宮下|公园|park/i,'MIYASHITA','park'],[/八公|hachi/i,'ハチ公','hachi'],
    [/中心街|center gai|center street/i,'渋谷センター街','gate']
  ];
  function streetRole(site){
    const text=(site.sceneKind||site.kind||'')+' '+(site.sceneLabel||site.label||site.buildingLabel||'');
    const named=streetLandmarks.find(([tag])=>tag.test(text));
    return named?[site.sign||named[1],named[2]]:[site.sign||site.sceneLabel||site.label||site.buildingLabel||'',site.sceneKind||site.kind||''];
  }
  function drawShibuyaBuilding(ctx,P,b){
    const pts=b.pts,h=b.h||2;
    const v=P.project((b.x+b.x2)/2,h*.5,(b.z+b.z2)/2,{});
    const dX=(b.x2-b.x+b.z2-b.z)*P.tile*.25+6;
    const dY=(b.x2-b.x+b.z2-b.z)*P.tileH*.25+h*P.unit*.5+8;
    if(v.x+dX<0||v.x-dX>P.width||v.y+dY<0||v.y-dY>P.height)return;
    const seed=streetHash(b.x,b.z),[lit,dark,roof,windowLit,neon]=streetSkins[(b.style??seed)%streetSkins.length];
    const [sign,role]=streetRole(b),special=!!(sign&&b.landmark)||['station','screen','glass'].includes(role);
    const glass=role==='glass'||seed%5===4,commercial=role!=='flats'&&(seed%4!==0||special);
    const faces=[];let area=0;
    for(let i=0,j=pts.length-1;i<pts.length;j=i++){
      const [a,b]=pts[j],[c,d]=pts[i],dx=c-a,dz=d-b;
      area+=a*d-b*c;faces.push({a,b,c,d,dx,dz,len:Math.hypot(dx,dz)});
    }
    const visible=faces.filter(f=>(f.dz-f.dx)*(area<0?-1:1)>0.02);
    const signFace=special&&visible.reduce((a,b)=>!a||b.len>a.len?b:a,null);
    for(const f of visible){
      const {a,b,dx,dz,len}=f;
      const at=(u,y)=>streetPoint(P,a+dx*u,b+dz*u,y);
      const panel=(u,v,lo,hi,col)=>polygon(ctx,[at(u,lo),at(v,lo),at(v,hi),at(u,hi)],col);
      panel(0,1,0,h,Math.abs(dx)>Math.abs(dz)?lit:dark);
      if(len<.27||h<.8)continue;
      const bays=Math.min(9,Math.max(1,Math.floor(len/(glass?1.15:1.52))));
      const ground=Math.min(.95,h*.43);
      panel(0,1,0,.12,'#31323c');
      if(commercial&&len>1.15){
        panel(.035,.965,.11,ground,'#202930');panel(.025,.975,ground,ground+.105,neon);
        for(let i=0;i<bays;i++){
          const u=(i+.13)/bays,w=(i+.87)/bays;
          panel(u,w,.2,ground-.08,(seed+i)%3===1?'#50617a':windowLit);
          panel((u+w)/2-.016,(u+w)/2+.016,.16,ground-.055,dark);
        }
        if((seed%4===0||special)&&len>2){
          const fx=dx/len,fz=dz/len,side=area<0?-1:1,nx=fz*.44*side,nz=-fx*.44*side;
          streetPoly(ctx,P,[[a+dx*.06,b+dz*.06],[a+dx*.94,b+dz*.94],
            [a+dx*.94+nx,b+dz*.94+nz],[a+dx*.06+nx,b+dz*.06+nz]],neon,ground+.11);
        }
      }
      const floors=Math.min(12,Math.max(1,Math.floor((h-ground)/.68))),step=(h-ground)/floors;
      for(let y=0;y<floors;y++){
        const lo=ground+(y+.20)*step,hi=ground+(y+.81)*step;
        if(glass)panel(.02,.98,lo,hi,'#2f5263');
        for(let j=0;j<bays;j++){
          const on=(Math.imul(seed,17)+y*19+j*23>>>0)%8<3;
          if(glass&&!on)continue;
          panel((j+.15)/bays,(j+.82)/bays,lo,hi,on?windowLit:glass?'#527988':'#293d4e');
        }
      }
      if(f===signFace&&len>1.8){
        const y=Math.max(ground+.25,h*(role==='screen'?.57:.72));
        if(role==='screen') {
          panel(.13,.87,y*.57,y+.23,'#23304a');panel(.17,.83,y*.62,y+.16,'#497dc0');
          panel(.21,.44,y*.68,y+.12,'#6fd9d8');panel(.48,.78,y*.68,y*.89,'#f292b1');
        }else{
          panel(.12,.88,y-.17,y+.15,dark);panel(.12,.88,y+.12,y+.16,neon);
        }
        const center=at(.5,y),p=at(0,y),q=at(1,y);
        ctx.save();ctx.translate(...center);
        ctx.rotate(q[0]<p[0]?Math.atan2(p[1]-q[1],p[0]-q[0]):Math.atan2(q[1]-p[1],q[0]-p[0]));
        ctx.font='700 '+Math.min(19,Math.max(9,h*P.unit*.12))+'px sans-serif';
        ctx.fillStyle='#f6e9e7';ctx.textAlign='center';ctx.textBaseline='middle';
        ctx.fillText(sign,0,0,Math.max(10,Math.abs(q[0]-p[0])*.68));ctx.restore();
      }
    }
    streetPoly(ctx,P,pts,roof,h);
    streetLine(ctx,P,[...pts,pts[0]],lit,1.7,h+.02);
    if(pts.length>=3&&b.x2-b.x>1.18&&b.z2-b.z>1.18){
      // Blend toward an edge midpoint rather than assuming a concave footprint has a usable bbox center.
      const f=visible[0];
      if(!f)return;
      const x=f.a+f.dx*.47,z=f.b+f.dz*.47,k=Math.min(.55,f.len*.15),u=f.dx/f.len,v=f.dz/f.len,s=area<0?-1:1;
      if(k>.16)streetStrip(ctx,P,x-v*k*.65*s,z+u*k*.65*s,u,v,k*1.6,k*.6,dark,h+.05);
    }
  }
  function streetPillar(ctx,P,x,z,h,color,width=.085){
    chapterBox(ctx,P,x-width,z-width,x+width,z+width,'#242631',0);
    const a=streetPoint(P,x,z),b=streetPoint(P,x,z,h);
    polygon(ctx,[[a[0]-2.5,a[1]],[a[0]+2.5,a[1]],[b[0]+2.5,b[1]],[b[0]-2.5,b[1]]],color);
    return b;
  }
  function drawStreetDecor(ctx,P,p){
    const {x,z,dx=1,dz=0,kind}=p;
    if(kind==='lamp'){
      streetPillar(ctx,P,x,z,2.65,'#666472');
      streetLine(ctx,P,[[x,z],[x+dz*.58,z-dx*.58]],'#827988',3,2.66);
      streetStrip(ctx,P,x+dz*.55,z-dx*.55,dz,-dx,.43,.25,'#f6cb91',2.68);
      const q=P.project(x,0,z,{});
      ctx.fillStyle='#eabd8522';ctx.beginPath();ctx.ellipse(q.x,q.y,26,11,0,0,Math.PI*2);ctx.fill();
    }else if(kind==='bollards'){
      for(let i=-1;i<=1;i++)streetPillar(ctx,P,x+dx*i*.55,z+dz*i*.55,.42,'#aea9a4');
    }else{
      const pp=P.project(x,.92,z,{});
      ctx.fillStyle=p.seed%2?'#d65773':'#4f96af';ctx.fillRect(pp.x-8,pp.y,16,22);
      ctx.fillStyle='#c9e7ef';ctx.fillRect(pp.x-5,pp.y+3,10,9);ctx.fillStyle='#383546';ctx.fillRect(pp.x-4,pp.y+15,9,3);
    }
  }
  function drawStreetSite(ctx,P,p){
    const [sign,role]=streetRole(p),{x,z}=p;
    const q=P.project(x,.05,z,{});
    if(role==='cross'||/cross|scramble|交差点/i.test((p.kind||'')+' '+(p.label||'')))return;
    if(role==='hachi'){
      chapterBox(ctx,P,x-.66,z-.63,x+.66,z+.63,'#8d918f');
      chapterBox(ctx,P,x-.32,z-.32,x+.32,z+.32,'#52666a',.36);
      const v=P.project(x,.69,z,{});
      polygon(ctx,[[v.x-12,v.y+10],[v.x-9,v.y-3],[v.x-5,v.y-4],[v.x-4,v.y-14],[v.x+2,v.y-10],[v.x+8,v.y-14],[v.x+8,v.y-7],[v.x+15,v.y-3],[v.x+11,v.y+4],[v.x+5,v.y+2],[v.x+6,v.y+10]],'#ae926f');
    }else if(role==='park'){
      chapterBox(ctx,P,x-2.2,z-.8,x+2.2,z+.8,'#507066',.02);
      for(let i=-1;i<=1;i++){
        const a=streetPillar(ctx,P,x+i*1.5,z,.8,'#5e4d47');
        polygon(ctx,[[a[0]-11,a[1]+1],[a[0]-9,a[1]-12],[a[0]+1,a[1]-19],[a[0]+13,a[1]-9],[a[0]+9,a[1]+4]],i%2?'#598477':'#729182');
      }
    }else{
      const gate=role==='station'||role==='gate',i=gate?1.45:.47,high=gate?2.25:.95;
      streetPillar(ctx,P,x-i,z,high,'#8a8993');streetPillar(ctx,P,x+i,z,high,'#8a8993');
      const pos=P.project(x,high,z,{});
      const label=(sign||p.label||'').slice(0,16);
      if(!label)return;
      ctx.save();ctx.font='700 13px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
      const w=Math.min(132,Math.max(30,ctx.measureText(label).width+15));
      ctx.fillStyle=gate?'#253f4f':'#2c3444';ctx.fillRect(pos.x-w/2,pos.y-8,w,16);
      ctx.fillStyle=gate?'#83dabb':'#d5a58a';ctx.fillRect(pos.x-w/2,pos.y-9,w,2);
      ctx.fillStyle='#fff0e4';ctx.fillText(label,pos.x,pos.y,w-9);ctx.restore();
    }
    if(role==='hachi'||role==='park'){
      ctx.save();ctx.font='700 12px sans-serif';ctx.textAlign='center';ctx.lineWidth=3;
      ctx.strokeStyle='#292936';ctx.strokeText(sign,q.x,q.y+15);ctx.fillStyle='#e9ddd3';ctx.fillText(sign,q.x,q.y+15);ctx.restore();
    }
  }
  function drawStreetDoor(ctx,P,p){
    const q=P.project(p.x,0,p.z,{});
    if(q.x<-24||q.y<-24||q.x>P.width+24||q.y>P.height+24)return;
    const radius=.52;
    streetPoly(ctx,P,[[p.x-radius,p.z],[p.x,p.z-radius],[p.x+radius,p.z],[p.x,p.z+radius]],'#31554f',.025);
    ctx.save();
    ctx.translate(q.x,q.y-7);ctx.strokeStyle='#91deb8';ctx.fillStyle='#1d3543';ctx.lineWidth=1.8;
    ctx.beginPath();ctx.roundRect(-5.5,-9,11,17,2);ctx.fill();ctx.stroke();
    ctx.beginPath();ctx.arc(2.5,1,1.2,0,Math.PI*2);ctx.fillStyle='#c9e6cf';ctx.fill();ctx.restore();
  }
  function drawShibuyaRoads(ctx,P,T,C){
    const art=streetArt(T),rect=P.visibleTileRange(4),{x0,x1,z0,z1}=rect;
    const onscreen=streetInView(art,art.grid,rect).filter(s=>Math.max(s.a,s.c)+s.width>=x0&&Math.min(s.a,s.c)-s.width<=x1&&Math.max(s.b,s.d)+s.width>=z0&&Math.min(s.b,s.d)-s.width<=z1);
    for(const s of onscreen){
      const {a,b,c,d,dx,dz,length,width:w}=s,x=(a+c)/2,z=(b+d)/2;
      if(w>=3&&s.kind!=='rail'){
        streetStrip(ctx,P,x,z,dx,dz,length+.4,w+1.65,w>=5?'#69676b':'#514e55');
        for(const side of [-1,1])streetStrip(ctx,P,x-dz*(w/2+.33)*side,z+dx*(w/2+.33)*side,dx,dz,length+.03,.12,'#8b8381',.01);
      }
    }
    for(const s of onscreen){
      const {a,b,c,d,dx,dz,length,width:w}=s,x=(a+c)/2,z=(b+d)/2;
      if(s.kind==='rail'){
        streetStrip(ctx,P,x,z,dx,dz,length+.35,w,'#383640');
        for(let i=.15;i<=length;i+=.54)streetStrip(ctx,P,a+i*dx,b+i*dz,-dz,dx,1.42,.14,'#686069',.018);
        for(const side of [-1,1])streetStrip(ctx,P,x-dz*.42*side,z+dx*.42*side,dx,dz,length+.1,.09,'#aaa1a5',.031);
        continue;
      }
      streetStrip(ctx,P,x,z,dx,dz,length+.3,w,w>=5?'#414653':w>=3?'#3a3d49':'#53505a');
      if(w>=5.5&&length>2){
        for(const side of [-1,1])streetStrip(ctx,P,x-dz*(w/2-.4)*side,z+dx*(w/2-.4)*side,dx,dz,length,.08,'#989598',.012);
        if(!art.cross||Math.hypot(x-art.cross.x,z-art.cross.z)>9){
          ctx.setLineDash([11,12]);
          streetLine(ctx,P,[[a,b],[c,d]],w>=8?'#cba876':'#b1aba5',1.1,.018);
          ctx.setLineDash([]);
        }
      }
    }
    const p=art.cross;
    if(p&&Math.hypot(p.x-C.x,p.z-C.z)<29){
      const dirs=p.crossAngles||[-.60,.20,1.00,1.82,2.60];
      for(let n=0;n<dirs.length;n++){
        const dx=Math.cos(dirs[n]),dz=Math.sin(dirs[n]);
        const span=n===1||n===3?5.7:9;
        const off=n===1||n===3?5.3:0;
        for(let j=-span;j<=span;j+=.77){
          const x=p.x+dx*j-dz*off,z=p.z+dz*j+dx*off;
          streetStrip(ctx,P,x,z,dx,dz,.43,n===1||n===3?2.7:1.85,'#e0d8cc',.028);
        }
      }
    }
  }
  function drawChapterGround(ctx,P,T,C){
    if(T.biome==='venue'&&window.ShibuyaInteriorArt)return window.ShibuyaInteriorArt.ground(ctx,P,T,C);
    const [base,asphalt,plaza,water,trim]=T.palette,S=68;
    const left=Math.max(-.5,C.x-S),right=Math.min(T.cols-.5,C.x+S);
    const near=Math.max(-.5,C.z-S),far=Math.min(T.rows-.5,C.z+S);
    ctx.fillStyle=water;ctx.fillRect(0,P.height*.35,P.width,P.height*.65);
    chapterBox(ctx,P,left,near,right,far,T.roads?'#20272b':base);
    if(T.roads){
      if(!T.isStation?.(C.x,C.z)){
        const centerX=T.originX??T.origin,centerZ=T.originZ??T.origin;
        if(Number.isFinite(centerX+centerZ)&&T.limit>0){
          const edge=Array.from({length:160},(_,i)=>{const a=i*Math.PI/80,q=P.project(centerX+T.limit*Math.cos(a),0,centerZ+T.limit*Math.sin(a),{});return [q.x,q.y];});
          polygon(ctx,edge,'#56525c');
        }else chapterBox(ctx,P,left,near,right,far,'#56525c');
      }
      const trace=(pts,color,width,h=0)=>{
        ctx.beginPath();pts.forEach(([x,z],i)=>{const q=P.project(x,h,z,{});if(i)ctx.lineTo(q.x,q.y);else ctx.moveTo(q.x,q.y);});
        ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
      };
      ctx.save();
      for(const p of T.landscapeQuery?.(C.x,C.z,46)||[]){
        const water=p.kind==='water';
        streetPoly(ctx,P,p.pts,water?'#3a5f6b':'#415951',.008);
        streetLine(ctx,P,[...p.pts,p.pts[0]],water?'#68908f':'#637766',1.6,.025);
      }
      drawShibuyaRoads(ctx,P,T,C);
      for(const l of (T.layers?.()||[]).filter(l=>l.active&&l.r)){
        const ox=l.x??T.originX??T.origin,oz=l.z??T.originZ??T.origin;
        const rad=Math.hypot(C.x-ox,C.z-oz);if(!Number.isFinite(rad)||Math.abs(rad-l.r)>90)continue;
        const pts=Array.from({length:145},(_,i)=>[ox+Math.cos(i*Math.PI/72)*l.r,oz+Math.sin(i*Math.PI/72)*l.r]);
        trace(pts,l.color,2);ctx.globalAlpha=.28;trace(pts,l.color,3,1.5);ctx.globalAlpha=1;
      }
      ctx.restore();
    }
    for(const b of T.ground){
      const x=Math.max(b.x,left),z=Math.max(b.z,near),x2=Math.min(b.x2,right),z2=Math.min(b.z2,far);
      if(x>=x2||z>=z2)continue;
      const color={road:asphalt,park:base,plaza,metro:'#464851',bank:trim,water,bridge:'#77766f'}[b.kind];
      chapterBox(ctx,P,x,z,x2,z2,color);
      if(b.kind==='park'){
        for(let a=Math.ceil(x/5)*5;a<x2-1;a+=5)
          for(let d=Math.ceil(z/6)*6;d<z2-1;d+=6)chapterBox(ctx,P,a,d,a+1,d+.23,'#627552');
      }else if(b.kind==='metro'||b.kind==='plaza'){
        for(let a=Math.ceil(z/4)*4;a<z2-.1;a+=4)chapterBox(ctx,P,x,a,x2,a+.07,b.kind==='metro'?'#656474':trim);
      }else if(b.kind==='water'){
        for(let a=Math.ceil(x/7)*7;a<x2-3;a+=7)for(let d=Math.ceil(z/5)*5;d<z2-1;d+=5){
          const wave=d+(a%3)*.5;if(wave<z2-.12)chapterBox(ctx,P,a,wave,a+2.4,wave+.12,'#477483');
        }
      }else if(b.axis){
        const across=b.axis==='x',a=across?(b.z+b.z2)/2:(b.x+b.x2)/2;
        const from=across?x:z,to=across?x2:z2;
        const draw=(f,t,l,r,col,y)=>across?chapterBox(ctx,P,f,l,t,r,col,y):chapterBox(ctx,P,l,f,r,t,col,y);
        if(b.kind==='bridge'){
          draw(from,to,b.x+.12,b.x+.34,'#c4c7bb',.33);
          draw(from,to,b.x2-.34,b.x2-.12,'#c4c7bb',.33);
        }
        for(let i=Math.ceil(from/5)*5;i<to-.8;i+=5)draw(i,Math.min(i+1.8,to),a-.05,a+.05,'#c4ad77');
      }
    }
    if(T.roads&&T.isStation?.(C.x,C.z)&&T.layers?.().some(l=>l.id==='D'&&l.active)){
      const p=T.stationGate||(T.sceneSites||[]).find(q=>q.id==='up'||q.node==='up');
      if(p){
        chapterBox(ctx,P,p.x-2.4,p.z-.2,p.x+2.4,p.z+.1,'#8ddbb5',.1);
        chapterBox(ctx,P,p.x-2.4,p.z-.2,p.x+2.4,p.z+.1,'#8ddbb5',1.2);
      }
    }
  }
  function chapterProps(T,C,P){
    if(T.roads){
      const art=streetArt(T),rect=P.visibleTileRange(22);
      const list=streetInView(art,art.props,rect).filter(q=>{
        const p=q.prop||q.site||q.street;
        return (p.x2??p.x)>=rect.x0&&p.x<=rect.x1&&(p.z2??p.z)>=rect.z0&&p.z<=rect.z1;
      });
      for(const p of (T.nearDoors?.(C.x,C.z,8)||[]).slice(0,6))list.push({door:p,d:p.x+p.z+.08});
      return list;
    }
    return T.objects.filter(b=>b.x2>C.x-45&&b.x<C.x+45&&b.z2>C.z-45&&b.z<C.z+45)
      .map(b=>({prop:b,d:b.x2+b.z2}));
  }
  function drawChapterProp(ctx,P,b,pal){
    if(b.furniture&&window.ShibuyaInteriorArt)return window.ShibuyaInteriorArt.prop(ctx,P,b);
    const {x,z,x2,z2,h}=b;
    const project=(a,y,d)=>{const q=P.project(a,y,d,{});return [q.x,q.y];};
    const wall=(ax,az,bx,bz,lo,hi,c)=>polygon(ctx,[project(ax,lo,az),project(bx,lo,bz),project(bx,hi,bz),project(ax,hi,az)],c);
    if(b.pts){
      return drawShibuyaBuilding(ctx,P,b);
    }
    if(b.kind==='tree'){
      const a=(x+x2)/2,d=(z+z2)/2;
      wall(a-.19,d,a+.19,d,0,h*.64,'#594936');
      polygon(ctx,[project(a,h+1,d),project(x-.4,h*.54,d),project(a,h*.43,z2+.7),project(x2+.5,h*.56,d)],'#334b35');
      polygon(ctx,[project(a,h+.7,d),project(x-.36,h*.65,d),project(a,h*.52,z2+.7)],'#586a41');
      return;
    }
    const rock=b.kind==='rock',post=b.kind==='pillar';
    const skin=rock?['#392e31','#524649','#716161']:post?['#303341','#54535f','#706875']:
      [['#3f4954','#5e6570','#8a9295'],['#493d40','#6d5e59','#887974'],['#353f42','#59636b','#738386'],['#3f4949','#657366','#82907b']][b.style||0];
    wall(x2,z,x2,z2,0,h,skin[0]);wall(x,z2,x2,z2,0,h,skin[1]);
    chapterBox(ctx,P,x,z,x2,z2,skin[2],h);
    if(!rock&&!post){
      chapterBox(ctx,P,x+.65,z+.6,x2-.65,z2-.6,skin[1],h+.01);
      const faces=[[x,z2,x2,z2],[x2,z,x2,z2]];
      for(const [a,d,c,f] of faces){
        const dx=c-a,dz=f-d,n=Math.min(6,Math.floor(Math.hypot(dx,dz)/2));
        for(let floor=1;floor<h-1;floor+=2.1)for(let j=0;j<n;j++){
          const u=(j+.18)/n,v=(j+.65)/n;
          wall(a+dx*u,d+dz*u,a+dx*v,d+dz*v,floor,floor+.64,(j+Math.round(floor))%4===0?'#bda476':'#353b45');
        }
      }
    }
  }

  function shrine(ctx, x, y, scale) {
    ctx.save();ctx.translate(x,y);ctx.scale(scale,scale);
    polygon(ctx,[[-69,0],[-49,-21],[51,-21],[70,0]],'#332932');
    for(var step=0;step<3;step++)ctx.fillRect(-48-step*6,-12+step*4,96+step*12,3);
    ctx.fillStyle='#371a25';ctx.fillRect(-47,-68,94,54);
    ctx.fillStyle='#b75245';[-48,-29,29,46].forEach(function(col){ctx.fillRect(col,-65,4,49);});
    ctx.fillStyle='#130a15';ctx.beginPath();ctx.roundRect(-23,-57,46,45,[20,20,0,0]);ctx.fill();
    ctx.fillStyle='#edd1a1';for(var tooth=-18;tooth<=18;tooth+=6){
      polygon(ctx,[[tooth,-50],[tooth+4,-50],[tooth+2,-39]],'#e6c797');
      polygon(ctx,[[tooth,-17],[tooth+4,-17],[tooth+2,-24]],'#e6c797');
    }
    for(var roof=0;roof<2;roof++){
      var width=78-roof*23, top=-68-roof*22;
      ctx.beginPath();ctx.moveTo(-width,top+4);ctx.quadraticCurveTo(-width*.55,top+3,0,top-27);
      ctx.quadraticCurveTo(width*.55,top+3,width,top+4);ctx.quadraticCurveTo(0,top+17,-width,top+4);
      ctx.fillStyle=roof?'#622b35':'#822f3b';ctx.fill();ctx.strokeStyle='#de6e57';ctx.lineWidth=1.5;ctx.stroke();
    }
    for(var side=-1;side<=1;side+=2){
      ctx.save();ctx.translate(side*58,-25);ctx.rotate(side*.25);ctx.fillStyle='#c6ac91';ctx.beginPath();ctx.ellipse(0,0,8,10,0,0,Math.PI*2);ctx.fill();ctx.fillStyle='#251925';ctx.fillRect(-5,-2,3,4);ctx.fillRect(2,-2,3,4);ctx.restore();
    }
    ctx.restore();
  }

  function domainSky(ctx, motif, w, h, time) {
    ctx.save();
    if(motif==='limitless'){
      var x=w*.66,y=h*.25,r=Math.min(w,h)*.12;
      var halo=ctx.createRadialGradient(x,y,r*.25,x,y,r*3.4);
      halo.addColorStop(0,'#effcff');halo.addColorStop(.29,'#9ee7ff');halo.addColorStop(.44,'#517ab9');halo.addColorStop(1,'#111d4100');
      ctx.fillStyle=halo;ctx.fillRect(0,0,w,h);
      for(var i=0;i<145;i++){
        var angle=i*2.3999,dist=r*(1.22+i*.025), px=x+Math.cos(angle)*dist,py=y+Math.sin(angle)*dist*.64;
        ctx.strokeStyle=i%3?'#b9eaff':'#a69dec';ctx.globalAlpha=.16+(i%8)*.06;
        ctx.beginPath();ctx.moveTo(px,py);ctx.lineTo(px+Math.cos(angle)*(7+i%15),py+Math.sin(angle)*(7+i%15)*.65);ctx.stroke();
      }
      ctx.globalAlpha=1;ctx.fillStyle='#060818';ctx.beginPath();ctx.ellipse(x,y,r*.9,r*.58,-.16,0,Math.PI*2);ctx.fill();
      ctx.strokeStyle='#d9faff';ctx.lineWidth=2;ctx.stroke();
    }else if(motif==='ocean'||motif==='copy'||motif==='fire'){
      var sea=motif==='ocean',lava=motif==='fire',horizon=h*(sea?.47:.53);
      ctx.fillStyle=sea?'#fff2c2':lava?'#ec855d':'#eeb39c';
      ctx.beginPath();ctx.arc(w*.69,horizon-h*.18,Math.min(w,h)*.061,0,Math.PI*2);ctx.fill();
      for(var row=0;row<3;row++){
        var ridge=[[0,horizon+36+row*14]];
        for(var p=0;p<=34;p++)ridge.push([p*w/34,horizon+row*14-Math.abs(Math.sin(p*(.18+row*.043)+row))*h*(sea?.033:.17)*(lava&&p>19?1.3:1)]);
        ridge.push([w,horizon+54+row*14]);
        polygon(ctx,ridge,sea?['#387d9a','#2e708b','#256784'][row]:lava?['#552938','#412131','#2e1725'][row]:['#7e505d','#66414f','#4d3142'][row]);
      }
      if(lava)for(var ember=0;ember<42;ember++){
        ctx.globalAlpha=.25+ember%5*.12;ctx.fillStyle=ember%3?'#f58a53':'#ffdbaa';
        ctx.fillRect((ember*79.3)%w,(h+ember*53.6-time*(8+ember%6))%h,2,3);
      }
    }
    ctx.restore();
  }

  function create(canvas, opt) {
    opt = opt || {};
    var ctx = canvas.getContext('2d');
    var P = new City3D.Projector();
    var zoom = clamp(opt.zoom || 0.55, 0.25, 1.6);
    var tod = opt.tod || 'night';
    City3D.setTimeOfDay(tod);
    var cssW = opt.width || 800, cssH = opt.height || 500;
    var dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    var time = 0;

    function applyCanvas() {
      canvas.width = Math.max(2, Math.round(cssW * dpr));
      canvas.height = Math.max(2, Math.round(cssH * dpr));
      canvas.style.width = cssW + 'px';
      canvas.style.height = cssH + 'px';
      P.resize(cssW / zoom, cssH / zoom);   // 世界视口 = css/zoom（缓存精灵仍是 zoom=1 的尺度）
    }
    function resize(w, h) { cssW = w; cssH = h; applyCanvas(); }
    applyCanvas();

    var scene = {
      P: P,
      ctx: ctx,
      CITY: City3D,
      getZoom: function () { return zoom; },
      setZoom: function (z) { zoom = clamp(z || 1, 0.25, 1.6); applyCanvas(); },
      resize: resize,
      setCamera: function (x, z) { P.setCamera(x, z); },
      fx: [], texts: [], shakeT: 0, shakeMag: 0,
      addFx: function (type, x, z, color) { this.fx.push({ type: type, x: x, z: z, color: color || '#ffd166', t0: time * 1000, dur: (type === 'hit' ? 340 : type === 'fire' ? 620 : type === 'thunder' ? 420 : 520) }); },
      addText: function (v, x, z, color) { this.texts.push({ v: v, x: x, z: z, color: color || '#ffffff', t0: time * 1000 }); },
      shake: function (m) { this.shakeMag = m || 6; this.shakeT = time * 1000; },
      setTimeOfDay: function (name) { tod = name; City3D.setTimeOfDay(name); },
      /** 屏幕（CSS 像素）→ 地面世界坐标 */
      pick: function (sx, sy) { return P.unproject(sx / zoom, sy / zoom, 0); },
      blocked: function (x, z, r) { return City3D.blocked(x, z, r == null ? 0.45 : r); },
      areaAt: function (x, z) { try { return City3D.areaAt(x, z); } catch (e) { return ''; } },
      draw: function (world, dt) {
        time += dt || 0;
        var t = City3D.skyColors();
        var innerPal = world && world.inner && world.inner.palette;
        var vw = P.width, vh = P.height;   // 世界视口尺寸

        ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, 0, 0);
        if (this.shakeT && time * 1000 - this.shakeT < 240) {
          var _sh = this.shakeMag * (1 - (time * 1000 - this.shakeT) / 240);
          ctx.translate((Math.random() * 2 - 1) * _sh, (Math.random() * 2 - 1) * _sh);
        }

        /* 天空 */
        var sky = ctx.createLinearGradient(0, 0, 0, vh * 0.85);
        sky.addColorStop(0, innerPal ? innerPal.sky : t.sky0);
        sky.addColorStop(1, innerPal ? innerPal.alt : t.sky1);
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, vw, vh);
        if(world&&world.inner&&world.inner.motif!=='limitless')domainSky(ctx,world.inner.motif,vw,vh,time);

        /* 地面（烘焙图集） */
        City3D.beginFrame(ctx, P);
        if (world && world.inner) scene._drawInner(world.inner);
        else if(world?.terrain)drawChapterGround(ctx,P,world.terrain,world.camera);
        else City3D.drawGroundLayer(ctx, P);
        if(world&&world.inner&&world.inner.motif==='limitless')domainSky(ctx,'limitless',vw,vh,time);
        (world && world.domains || []).forEach(function (d) {
          if(d.projected&&d.motif==='shadows'){
            var shade=P.project(d.x,0,d.z,{});
            ctx.save();ctx.globalAlpha=.44;ctx.fillStyle='#080b18';ctx.beginPath();ctx.ellipse(shade.x,shade.y,205,76,0,0,Math.PI*2);ctx.fill();ctx.restore();
          }
          if(!world.inner)magicCircle(ctx, P, d.x, d.z, d.radius, time, d.color, 0.3);
        });

        if (world?.wardGround) drawGroundWards(ctx, P, world.wardGround, zoom);

        /* 深度排序：建筑/道具 + 角色 */
        var list = world?.terrain ? chapterProps(world.terrain,world.camera,P) : world?.inner ? [] : City3D.collectVisible(P, 460, []);
        (world&&world.domains||[]).filter(function(d){return d.projected&&d.motif==='cleave';}).forEach(function(d){list.push({d:d.x+d.z+.006,shrine:d});});
        var units = (world && world.units) || [];
        var playerUnit = null;
        for (var i = 0; i < units.length; i++) {
          var u = units[i];
          if (u.isPlayer) { playerUnit = u; continue; }   /* 主角最后画：不被楼房挡住 */
          list.push({ d: u.x + u.z + 0.01, u: u });
        }
        list.sort(function (a, b) { return a.d - b.d; });
        for (var k = 0; k < list.length; k++) {
          var it = list[k];
          if (it.u) scene._drawUnit(it.u, world);
          else if(it.shrine){var sp=P.project(it.shrine.x,0,it.shrine.z,{});shrine(ctx,sp.x,sp.y,1.05);}
          else if(it.prop)drawChapterProp(ctx,P,it.prop,world.terrain.palette);
          else if(it.street)drawStreetDecor(ctx,P,it.street);
          else if(it.site)drawStreetSite(ctx,P,it.site);
          else if(it.door)drawStreetDoor(ctx,P,it.door);
          else if (it.o) { try { City3D.drawObjCached(it.o, time); } catch (e) { } }
        }
        // Keep the barrier silhouette readable even behind street props.
        if (world && !world.inner && world.shell) scene._drawShell(world.shell, world.hideBars);
        if (playerUnit) scene._drawUnit(playerUnit, world);
        scene._drawLabels(units, world);
        scene._drawFx();
        scene._drawTexts();

        /* 雾 + 暗角（回到 CSS 像素空间画） */
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (t.fog && t.fog !== 'rgba(216,228,214,0)') {
          ctx.fillStyle = t.fog;
          ctx.fillRect(0, 0, cssW, cssH);
        }
        var vg = ctx.createRadialGradient(cssW * 0.5, cssH * 0.52, Math.min(cssW, cssH) * 0.34, cssW * 0.5, cssH * 0.52, Math.max(cssW, cssH) * 0.76);
        vg.addColorStop(0, 'rgba(0,0,0,0)');
        vg.addColorStop(1, 'rgba(0,0,0,0.42)');
        ctx.fillStyle = vg;
        ctx.fillRect(0, 0, cssW, cssH);
        ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, 0, 0);
      },
      _drawShell: function (shell, hideBars) {
        var base = P.project(shell.x, 0, shell.z, {});
        var r = P.groundR(shell.radius), x = base.x, y = base.y - r * .95;
        groundShadow(ctx, P, shell.x, shell.z, shell.radius * .84, .54);

        ctx.save();
        var gloss = ctx.createRadialGradient(x - r * .36, y - r * .45, r * .04, x, y, r);
        gloss.addColorStop(0, '#8997b3');
        gloss.addColorStop(.18, '#43506a');
        gloss.addColorStop(.47, '#151b29');
        gloss.addColorStop(.80, '#05070d');
        gloss.addColorStop(.96, '#020307');
        gloss.addColorStop(1, '#20293b');
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = gloss; ctx.fill();
        var rim = ctx.createLinearGradient(x - r, y - r, x + r * .65, y + r);
        rim.addColorStop(0, '#bbc8e3'); rim.addColorStop(.55, '#687792'); rim.addColorStop(1, '#2b364b');
        ctx.strokeStyle = rim; ctx.lineWidth = 1.7; ctx.stroke();

        if (!hideBars) {
          var top = Math.max(14, y - r - 17), bw = 78;
          var hp = clamp(shell.hp / shell.maxHp, 0, 1);
          ctx.font = '700 12px Microsoft YaHei, sans-serif';
          ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = '#060912';
          ctx.strokeText('结界外壳', x, top);
          ctx.fillStyle = '#e9edfc'; ctx.fillText('结界外壳', x, top);
          ctx.fillStyle = '#080b14'; ctx.fillRect(x - bw / 2 - 1, top + 4, bw + 2, 6);
          ctx.fillStyle = '#a992ec'; ctx.fillRect(x - bw / 2, top + 5, bw * hp, 4);
        }
        ctx.restore();
      },
      _drawFx: function () {
        if (!this.fx || !this.fx.length) return;
        var now = time * 1000;
        var keep = [];
        for (var i = 0; i < this.fx.length; i++) {
          var f = this.fx[i];
          var k = (now - f.t0) / f.dur;
          if (k >= 1) continue;
          keep.push(f);
          var sp = P.project(f.x, 0, f.z, { x: 0, y: 0, scale: 1 });
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          if (f.type === 'hit') {
            ctx.globalAlpha = 1 - k;
            ctx.strokeStyle = f.color; ctx.lineWidth = 2.4;
            ctx.beginPath(); ctx.ellipse(sp.x, sp.y, 6 + 26 * k, (6 + 26 * k) * 0.5, 0, 0, Math.PI * 2); ctx.stroke();
            ctx.fillStyle = '#fff';
            for (var s = 0; s < 5; s++) {
              var a = s * 1.256 + k * 2, r0 = 4 + 18 * k;
              ctx.globalAlpha = (1 - k) * 0.9;
              ctx.fillRect(sp.x + Math.cos(a) * r0, sp.y + Math.sin(a) * r0 * 0.5 - 10 - 22 * k, 2, 2);
            }
          } else if (f.type === 'slash') {
            ctx.globalAlpha = (1 - k) * 0.95;
            ctx.strokeStyle = f.color; ctx.lineWidth = 3.4 * (1 - k) + 1;
            var L = 34, ang = -0.9;
            ctx.beginPath();
            ctx.moveTo(sp.x - Math.cos(ang) * L, sp.y - 14 - Math.sin(ang) * L * 0.5);
            ctx.lineTo(sp.x + Math.cos(ang) * L, sp.y - 14 + Math.sin(ang) * L * 0.5);
            ctx.stroke();
          } else if (f.type === 'fire') {
            for (var q = 0; q < 3; q++) {
              ctx.globalAlpha = (1 - k) * (0.7 - q * 0.2);
              ctx.fillStyle = q === 0 ? '#ff3b1f' : (q === 1 ? '#ff9f43' : '#ffe08a');
              ctx.beginPath(); ctx.ellipse(sp.x, sp.y - 8 - 26 * k, 10 + 22 * k - q * 5, (12 + 20 * k - q * 4) * 0.8, 0, 0, Math.PI * 2); ctx.fill();
            }
          } else if (f.type === 'thunder') {
            ctx.globalAlpha = (1 - k) * 0.95;
            ctx.strokeStyle = '#bfe3ff'; ctx.lineWidth = 2.6;
            ctx.beginPath();
            var sx = sp.x, sy = sp.y - 26, ty = sp.y - 190;
            ctx.moveTo(sx, ty);
            for (var z = 1; z <= 4; z++) { ctx.lineTo(sx + (Math.random() * 2 - 1) * 16, ty + (sp.y - 26 - ty) * z / 4); }
            ctx.lineTo(sx, sy); ctx.stroke();
            ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.2; ctx.stroke();
          } else {
            ctx.globalAlpha = (1 - k) * 0.85;
            ctx.strokeStyle = f.color; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(sp.x, sp.y - 2, 8 + 30 * k, 0, Math.PI * 2); ctx.stroke();
          }
          ctx.restore();
        }
        this.fx = keep;
      },
      _drawTexts: function () {
        if (!this.texts || !this.texts.length) return;
        var now = time * 1000, keep = [];
        for (var i = 0; i < this.texts.length; i++) {
          var t = this.texts[i], age = now - t.t0;
          if (age > 760) continue;
          keep.push(t);
          var sp = P.project(t.x, 0, t.z, { x: 0, y: 0, scale: 1 });
          var rise = age * 0.045;
          ctx.save();
          ctx.globalAlpha = Math.max(0, 1 - age / 760);
          ctx.font = '700 15px PingFang SC, Microsoft YaHei, sans-serif';
          ctx.textAlign = 'center';
          ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.8)';
          ctx.strokeText(t.v, sp.x, sp.y - 26 - rise);
          ctx.fillStyle = t.color; ctx.fillText(t.v, sp.x, sp.y - 26 - rise);
          ctx.restore();
        }
        this.texts = keep;
      },
      _drawLabels: function (units, world) {
        if (world && world.hideBars) return;
        for (var i = 0; i < units.length; i++) {
          var u = units[i], box = u._box;
          if (!box) continue;
          var top = box.top - 7, alpha = (u._alpha == null ? 1 : u._alpha);
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.font = '600 10px PingFang SC, Microsoft YaHei, sans-serif';
          ctx.textAlign = 'center';
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(8,6,16,0.85)';
          ctx.strokeText(u.name || '', box.x, top);
          ctx.fillStyle = u.isPlayer ? '#e9d5ff' : u.side === 'enemy' ? '#fecaca' : '#bae6fd';
          ctx.fillText(u.name || '', box.x, top);
          if (u.maxHp > 0) {
            var bw = Math.max(24, Math.min(52, box.w * 0.9)), bh = 3.5;
            var bx = box.x - bw / 2, by = top + 3;
            ctx.fillStyle = 'rgba(0,0,0,0.55)';
            ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
            ctx.fillStyle = u.side === 'enemy' ? '#ef4444' : '#34d399';
            ctx.fillRect(bx, by, bw * clamp((u.hp || 0) / u.maxHp, 0, 1), bh);
          }
          ctx.restore();
        }
      },
      _drawInner: function (f) {
        var pal=f.palette||{ground:'#171724',alt:'#101018',block:'#292637',top:'#aaa0cc'};
        var corners = [[f.x,f.z],[f.x+f.cols,f.z],[f.x+f.cols,f.z+f.rows],[f.x,f.z+f.rows]];
        var screenCorners=corners.map(function(c){return P.project(c[0],0,c[1],{});});
        var floor=ctx.createLinearGradient(0,screenCorners[0].y,0,screenCorners[2].y);
        floor.addColorStop(0,pal.alt);floor.addColorStop(.50,pal.ground);floor.addColorStop(1,pal.alt);
        ctx.save();ctx.beginPath();screenCorners.forEach(function(p,i){if(i)ctx.lineTo(p.x,p.y);else ctx.moveTo(p.x,p.y);});
        ctx.closePath();ctx.fillStyle=floor;ctx.fill();ctx.strokeStyle=pal.top;ctx.globalAlpha=.36;ctx.lineWidth=1;ctx.stroke();ctx.clip();ctx.globalAlpha=1;
        for(var z=0;z<f.rows;z++)for(var x=0;x<f.cols;x++){
          var cell=f.cells&&f.cells[z*f.cols+x];if(!cell)continue;
          var border=x===0||z===0||x===f.cols-1||z===f.rows-1;
          if(cell.block&&!border){
            var cp=P.project(f.x+x+.5,0,f.z+z+.5,{}),size=7+(x*3+z*5)%8;
            polygon(ctx,[[cp.x-size,cp.y],[cp.x-4,cp.y-size],[cp.x+5,cp.y-size*.85],[cp.x+size,cp.y],[cp.x+4,cp.y+4]],pal.block);
          }
          for(var grain=0;grain<3;grain++){
            var hash=x*17+z*29+grain*23,mp=P.project(f.x+x+(hash*13%31)/32,0,f.z+z+(hash*7%23)/24,{});
            ctx.globalAlpha=.10+(hash%4)*.025;ctx.fillStyle=hash%3?pal.top:pal.alt;ctx.fillRect(mp.x,mp.y,hash%8+2,1);
          }
        }
        ctx.restore();
        var center=P.project(f.x+f.cols/2,0,f.z+f.rows/2,{}),cx=center.x,cy=center.y-100;
        ctx.save();ctx.strokeStyle=pal.top;ctx.fillStyle=pal.top;
        if(f.motif==='limitless'){
          for(var orbit=1;orbit<=5;orbit++){
            ctx.strokeStyle='#aedfff';ctx.globalAlpha=.20-orbit*.022;ctx.lineWidth=1;
            ctx.beginPath();ctx.ellipse(cx,center.y,orbit*45,orbit*17,0,0,Math.PI*2);ctx.stroke();
          }
        }else if(f.centerArt==='shrine'){
          shrine(ctx,cx,center.y,1.15);
        }else if(f.motif==='fire'){
          var volcano=P.project(f.x+2,0,f.z+3,{});
          var glow=ctx.createRadialGradient(volcano.x,volcano.y-73,5,volcano.x,volcano.y-73,104);
          glow.addColorStop(0,'#fa603ed0');glow.addColorStop(.38,'#d3433c68');glow.addColorStop(1,'#ba294500');
          ctx.fillStyle=glow;ctx.fillRect(volcano.x-104,volcano.y-177,208,208);
          polygon(ctx,[[volcano.x-105,volcano.y+6],[volcano.x-60,volcano.y-18],[volcano.x-23,volcano.y-71],[volcano.x-4,volcano.y-67],[volcano.x+27,volcano.y-75],[volcano.x+51,volcano.y-34],[volcano.x+95,volcano.y-2]],'#2e1c2b');
          polygon(ctx,[[volcano.x-23,volcano.y-71],[volcano.x-4,volcano.y-67],[volcano.x+27,volcano.y-75],[volcano.x+10,volcano.y-65],[volcano.x+4,volcano.y-59],[volcano.x-7,volcano.y-62]],'#ff8c57');
          for(var fault=0;fault<5;fault++){
            ctx.lineJoin='bevel';ctx.lineWidth=2;ctx.strokeStyle=fault%2?'#a63841':'#dd633f';ctx.globalAlpha=.73;
            ctx.beginPath();
            for(var notch=0;notch<8;notch++){
              var crack=P.project(f.x+1+notch*2.25,0,f.z+1+fault*2.6+Math.sin(notch*1.7+fault)*.6,{});
              if(notch)ctx.lineTo(crack.x,crack.y);else ctx.moveTo(crack.x,crack.y);
            }
            ctx.stroke();
          }
        }else if(f.motif==='ocean'||f.motif==='shadows'){
          var beach=f.motif==='ocean';
          for(var wave=0;wave<10;wave++){
            ctx.strokeStyle=beach?'#e2fff3':'#5b8698';ctx.globalAlpha=.24;ctx.lineWidth=beach?2:1;
            ctx.beginPath();
            for(var part=0;part<=22;part++){
              var xw=f.x+2+part*(f.cols-4)/22,zw=f.z+2+wave*(f.rows-4)/9+Math.sin(part*.5+wave+time)*.22;
              var wp=P.project(xw,0,zw,{});if(part)ctx.lineTo(wp.x,wp.y);else ctx.moveTo(wp.x,wp.y);
            }
            ctx.stroke();
          }
          if(beach){
            var bank=P.project(f.x+3,0,f.z+6,{});ctx.globalAlpha=.85;ctx.fillStyle='#e2c081';ctx.beginPath();ctx.ellipse(bank.x,bank.y,98,31,-.15,0,Math.PI*2);ctx.fill();
            [-42,6,42].forEach(function(dx){var bx=bank.x+dx,by=bank.y+dx*.12;
              ctx.strokeStyle='#5d4240';ctx.lineWidth=5;ctx.beginPath();ctx.moveTo(bx,by);ctx.quadraticCurveTo(bx+2,by-25,bx+13,by-54);ctx.stroke();
              for(var frond=-2;frond<=2;frond++)polygon(ctx,[[bx+13,by-54],[bx+13+frond*13,by-60-Math.abs(frond)*3],[bx+20+frond*16,by-41]],frond%2?'#1b644b':'#287b5a');
            });
          }else{
            var bone=P.project(f.x+6,0,f.z+3,{});ctx.globalAlpha=.75;
            ctx.strokeStyle='#617f84';ctx.lineWidth=5;ctx.beginPath();ctx.moveTo(bone.x-54,bone.y-16);ctx.bezierCurveTo(bone.x-41,bone.y-90,bone.x+32,bone.y-101,bone.x+60,bone.y-29);ctx.stroke();
            for(var rib=0;rib<8;rib++){
              var ribX=bone.x-45+rib*13,ribY=bone.y-30-Math.sin(rib*.43)*39;
              ctx.beginPath();ctx.moveTo(ribX,ribY);ctx.quadraticCurveTo(ribX-25,ribY+16,ribX-12,ribY+37);ctx.stroke();
            }
          }
        }else if(f.centerArt==='judge'){
          ctx.globalAlpha=.84;
          for(var seat=0;seat<12;seat++){
            var a=seat*Math.PI/6,sw=P.project(f.x+f.cols/2+Math.cos(a)*5,0,f.z+f.rows/2+Math.sin(a)*5,{});
            ctx.fillStyle='#433241';ctx.fillRect(sw.x-13,sw.y-9,26,9);ctx.fillStyle='#c79e66';ctx.fillRect(sw.x-14,sw.y-12,28,4);
          }
          var bench=P.project(f.x+6,0,f.z+4,{});ctx.fillStyle='#39273a';ctx.fillRect(bench.x-55,bench.y-28,110,29);ctx.fillStyle='#c49b65';ctx.fillRect(bench.x-58,bench.y-33,116,5);
          ctx.strokeStyle='#e5bc76';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(bench.x,bench.y-33);ctx.lineTo(bench.x,bench.y-90);ctx.moveTo(bench.x-34,bench.y-80);ctx.lineTo(bench.x+34,bench.y-80);ctx.stroke();
          [-29,29].forEach(function(s){polygon(ctx,[[bench.x+s,bench.y-80],[bench.x+s-12,bench.y-54],[bench.x+s+12,bench.y-54]],'#ccb07d');});
        }else if(f.motif==='copy'||f.motif==='projection'||f.motif==='jackpot'||f.motif==='idleTrans'||f.motif==='spiritControl'){
          for(var prop=0;prop<36;prop++){
            var px=f.x+1+(prop*11.37)%(f.cols-2),pz=f.z+1+(prop*7.21)%(f.rows-2);
            if((f.motif==='idleTrans'||f.motif==='spiritControl'||f.motif==='jackpot')&&Math.abs(px-f.x-f.cols/2)<5&&Math.abs(pz-f.z-f.rows/2)<4)continue;
            var sp=P.project(px,0,pz,{}),height=17+prop%7*5;
            ctx.save();ctx.translate(sp.x,sp.y);ctx.globalAlpha=.42+(prop%3)*.15;
            if(f.motif==='copy'){
              ctx.rotate((prop%7-3)*.115);polygon(ctx,[[0,0],[-2,-height],[2,-height],[2,-5]],'#dfe1e5');ctx.fillStyle='#c39f7d';ctx.fillRect(-5,-height,11,3);ctx.fillStyle='#38272e';ctx.fillRect(-1,-height-9,3,9);
            }else if(f.motif==='projection'){
              ctx.strokeStyle='#b8c7e9';ctx.lineWidth=2;ctx.strokeRect(-9,-height-12,18,12);ctx.strokeRect(-9,-height-27,18,11);
            }else if(f.motif==='jackpot'){
              ctx.fillStyle='#6b7b68';ctx.fillRect(-13,-23,26,23);ctx.fillStyle='#dfdcb0';ctx.fillRect(-12,-24,24,4);ctx.fillStyle='#2c3936';ctx.fillRect(-9,-17,18,9);
            }else{
              ctx.rotate((prop%5-2)*.2);ctx.strokeStyle=f.motif==='idleTrans'?'#bf8eab':'#9c6e74';ctx.lineCap='round';ctx.lineWidth=6;
              ctx.beginPath();ctx.moveTo(0,4);ctx.quadraticCurveTo(11,-height/2,1,-height);ctx.stroke();
              for(var finger=0;finger<5;finger++){ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(1,-height);ctx.lineTo((finger-2)*5,-height-11+Math.abs(finger-2)*2);ctx.stroke();}
            }
            ctx.restore();
          }
        }
        ctx.globalAlpha=.45;ctx.fillStyle=pal.top;
        for(var mote=0;mote<34;mote++){var mx=f.x+(mote*7.31)%f.cols,mz=f.z+(mote*3.73)%f.rows,sp=P.project(mx,1+Math.sin(mote+time*.5)*.3,mz,{});ctx.fillRect(sp.x,sp.y,2,2);}
        ctx.restore();
      },
      _drawUnit: function (u, world) {
        var x = u.x, z = u.z;
        var color = u.color || (u.isPlayer ? '#8b5cf6' : u.side === 'enemy' ? '#f87171' : '#38bdf8');
        var alpha = u.dead ? 0.3 : 1;

        /* ★ num415 同款四拍：仅两帧走路的角色用脚底为锚的压扁/拉伸 */
        var ph = u.walking ? (Math.floor(time / 0.095) % 4) : 0;
        var sy = u.twoStep ? [1, 1.045, 1, 0.968][ph] : 1;
        var yOff = (u.walking && ph === 3) ? 0.02 : 0;

        groundShadow(ctx, P, x, z, u.dead ? 0.4 : 0.55, u.dead ? 0.16 : 0.32);
        if (u.isPlayer || u.selected) magicCircle(ctx, P, x, z, u.isPlayer ? 0.66 : 0.55, time, color, u.selected ? 1 : 0.65);
        if (u.isPlayer && !u.dead) {
          var arrow = P.project(x + Math.cos(u.dir) * 1.1, 0, z + Math.sin(u.dir) * 1.1, {});
          var base = P.project(x, 0, z, {});
          ctx.save(); ctx.strokeStyle = '#ffe7a5'; ctx.lineWidth = 2.2; ctx.beginPath();ctx.moveTo(base.x,base.y);ctx.lineTo(arrow.x,arrow.y);ctx.stroke();
          var angle=Math.atan2(arrow.y-base.y,arrow.x-base.x);ctx.beginPath();ctx.moveTo(arrow.x,arrow.y);ctx.lineTo(arrow.x-Math.cos(angle-.55)*9,arrow.y-Math.sin(angle-.55)*9);ctx.moveTo(arrow.x,arrow.y);ctx.lineTo(arrow.x-Math.cos(angle+.55)*9,arrow.y-Math.sin(angle+.55)*9);ctx.stroke();ctx.restore();
        }
        if (u.casting) magicCircle(ctx, P, x, z, .9, time, u.side === 'enemy' ? '#ff7c79' : '#ffe5a1', .85);

        var box = null;
        if (u.image) {
          var aspect = (u.image.naturalWidth || u.image.width || 1) / (u.image.naturalHeight || u.image.height || 1);
          var hgt = (u.height || 1.75) * sy;
          ctx.imageSmoothingEnabled = false;
          box = drawBillboard(ctx, P, {
            x: x, z: z, y: yOff, width: hgt * aspect, height: hgt,
            image: u.image, face: u.face === -1 ? -1 : 1, alpha: alpha,
            fallback: 'rgba(139,92,246,0.85)'
          });
          ctx.imageSmoothingEnabled = true;
        } else {
          box = drawAvatarToken(ctx, P, {
            x: x, z: z, y: yOff, size: 0.95, image: null, face: 1, alpha: alpha,
            glowColor: color, glowStrength: 0.9, fallback: color, ringColor: '#ffffff'
          });
        }
        if (!box) return;
        u._box = box;
        u._alpha = alpha;
        if (u.casting) {
          ctx.save(); ctx.font='bold 10px Microsoft YaHei'; ctx.textAlign='center';ctx.fillStyle=u.side==='enemy'?'#ffaba8':'#ffe5a1';ctx.strokeStyle='#090511';ctx.lineWidth=3;var top=box.top-20;ctx.strokeText(u.casting,box.cx||P.project(x,0,z,{}).x,top);ctx.fillText(u.casting,box.cx||P.project(x,0,z,{}).x,top);ctx.restore();
        }
        if (u.makora && !u.dead) {
          var wheel=P.project(x,2.4,z,{});ctx.save();ctx.strokeStyle='#e4c363';ctx.fillStyle='#ffe39a';ctx.lineWidth=1.5;ctx.beginPath();ctx.ellipse(wheel.x,wheel.y,19,6,0,0,Math.PI*2);ctx.stroke();
          var spokes=[];for(var spoke=0;spoke<8;spoke++){var wa=spoke*Math.PI/4+(u.wheelPhase||0);spokes.push({x:Math.cos(wa),y:Math.sin(wa)});}spokes.sort(function(a,b){return a.y-b.y;});
          spokes.forEach(function(s){ctx.strokeStyle=s.y<0?'#9c813a':'#e4c363';ctx.fillStyle=s.y<0?'#b69745':'#ffe39a';ctx.beginPath();ctx.moveTo(wheel.x,wheel.y);ctx.lineTo(wheel.x+s.x*19,wheel.y+s.y*6);ctx.stroke();ctx.beginPath();ctx.arc(wheel.x+s.x*19,wheel.y+s.y*6,2+s.y*.4,0,Math.PI*2);ctx.fill();});ctx.restore();
        }
      }
    };
    return scene;
  }

  window.IsoCity = { create: create };
})();
