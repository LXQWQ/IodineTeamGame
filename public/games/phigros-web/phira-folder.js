/* Offline import of unpacked Phira chart directories. */
(function(root) {
  'use strict';
  const music = /\.(ogg|opus|mp3|wav|m4a|flac)$/i;
  const chartName = /\.(pec|txt|json)$/i;
  const leaf = p => p.slice(p.lastIndexOf('/')+1);
  const parent = p => p.substring(0,p.lastIndexOf('/'));
  function manifest(raw) {
    const data = Object.create(null);
    for (const line of raw.replace(/^\uFEFF/,'').split(/\r?\n/)) {
      const match = /^(chart|music|name|composer|charter|level|offset)\s*:\s*(.*?)\s*$/.exec(line);
      if (!match) continue;
      let v = match[2].replace(/\s+#.*$/,'').trim();
      if (/^".*"$/.test(v)) { try {v=JSON.parse(v);} catch (_) {throw Error('info.yml 引号无效');} }
      else if (/^'.*'$/.test(v)) v=v.slice(1,-1).replace(/''/g,"'");
      data[match[1]]=v;
    }
    return data;
  }
  const safe = p => typeof p==='string' && !p.startsWith('/') && !/[\u0000-\u001f:]/.test(p) &&
    p.split('/').every(s => s && s!=='.' && s!=='..');
  async function scan(files, parsers, onProgress) {
    if (files.length>40000) throw Error('本次文件数超过 40000，请分目录导入');
    const map=new Map(), owners=new Set(), groups=new Map(), tracks=[], skipped=[];
    for (const f of files) {
      const p=f.webkitRelativePath;
      if (!safe(p) || !p.includes('/') || /(?:^|\/)(?:\.[^/]+|__MACOSX)(?:\/|$)/.test(p)) continue;
      map.set(p,f);
      if (/^info\.ya?ml$/i.test(leaf(p))) owners.add(parent(p));
    }
    for(const [p] of map){
      let d=parent(p), owner=d;
      while(d){if(owners.has(d)){owner=d;break;}d=parent(d);}
      if(!groups.has(owner)) groups.set(owner,[]);
      groups.get(owner).push(p);
    }
    for (const [folder,paths] of groups) {
      const info=paths.find(p=>/^info\.ya?ml$/i.test(leaf(p)));
      const charts=paths.filter(p=>chartName.test(p) && !/^(info|metadata|readme|settings|config|tips|license)\./i.test(leaf(p)));
      const tunes=paths.filter(p=>music.test(p));
      if (!info && (!charts.length || !tunes.length)) continue;
      try {
        if(info && map.get(info).size>65536) throw Error('info.yml 超过 64 KiB');
        const data=info?manifest(await map.get(info).text()):{};
        if (data.offset && Number(data.offset)!==0) throw Error('暂不支持谱包额外音频偏移');
        const resolve=(key,fallback)=>{
          if (!data[key]) {
            if(fallback.length!==1) throw Error(key+' 文件缺失或有多个候选');
            return fallback[0];
          }
          const rel=data[key].replace(/\\/g,'/').replace(/^\.\//,'');
          if(!safe(rel) || !paths.includes(folder+'/'+rel)) throw Error('找不到 '+key+' 指定的文件：'+data[key]);
          return folder+'/'+rel;
        };
        const cp=resolve('chart',charts), ap=resolve('music',tunes);
        const chartFile=map.get(cp),audioFile=map.get(ap);
        if(chartFile.size>8*1024*1024 || !chartFile.size) throw Error('谱面为空或超过 8 MiB');
        if(!audioFile.size || audioFile.size>64*1024*1024) throw Error('音频为空或超过 64 MiB');
        const source=(await chartFile.text()).trimStart();
        const fmt=source.startsWith('{')?'json':'pec';
        if(fmt==='json'){
          const native=JSON.parse(source);
          if(native.META?.RPEVersion || native.judgeLineList?.some(l=>l && Array.isArray(l.eventLayers))) throw Error('暂不支持 RPE 谱面');
          if(native.formatVersion!==3) throw Error('仅支持 Phigros JSON v3 或 PEC');
        } else if(!/^bp\s/m.test(source)) throw Error('无法识别为 PEC 或 JSON v3');
        const meta={title:data.name||leaf(folder),artist:data.composer||'本地曲目',diff:data.level || fmt.toUpperCase(),
          level:'—',color:'#e2c788'};
        const parsed=parsers[fmt].parse(source,meta), notes=parsed.lines.reduce((n,line)=>n+line.notes.length,0);
        if(!notes) throw Error('谱面没有可演奏音符');
        meta.bpm=parsed.meta.bpm;meta.desc=notes+' 个音符'+(data.charter?' · 谱师：'+data.charter:'');
        const stamp=f=>f.size+':'+f.lastModified;
        tracks.push({id:'phira-folder:'+cp+':'+stamp(chartFile)+':'+ap+':'+stamp(audioFile),meta,chartFile,audioFile,format:fmt});
      } catch(err){skipped.push({folder,reason:err.message});}
      if(onProgress) onProgress(tracks.length,skipped.length);
    }
    return {tracks,skipped};
  }
  if(typeof module==='object' && module.exports) module.exports={scan};else root.PhiFolder={scan};
})(typeof window!=='undefined'?window:globalThis);
