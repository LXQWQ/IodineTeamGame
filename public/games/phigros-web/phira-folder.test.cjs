'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
require('./pec.js');
const {scan}=require('./phira-folder.js'), parsers={pec:globalThis.PhiPEC,json:require('./phi-json.js')};
const native=require('./tracks/glaciaxion/ez.json');
function file(p,txt){return {webkitRelativePath:'download/'+p,size:Buffer.byteLength(txt),lastModified:1,
  text:async()=>{assert(!p.endsWith('.ogg'),'audio must not be read while scanning');return txt;}};}
test('offline scan: grouped metadata paths, content sniff, duplicates, unsupported and unrelated files',async()=>{
  const files=[
    file('10/info.yml','name: "A"\nchart: data/chart.json\nmusic: audio/tune.ogg'),
    file('10/data/chart.json',JSON.stringify(native)),file('10/audio/tune.ogg','music'),
    file('11/t.pec','0\nbp 0 120\nn1 0 1 0 1 0'),file('11/s.ogg','music'),
    file('12/info.yml','chart: ../10/data/chart.json\nmusic: tune.ogg'),file('12/tune.ogg','n'),
    file('13/r.json','{"META":{"RPEVersion":150}}'),file('13/m.ogg','n'),
    file('14/info.yml','chart: missing.pec\nmusic: tune.ogg'),file('14/tune.ogg','n'),
    file('docs/readme.txt','n'),file('11/random.json','{"illustration":"image.png"}')];
  const a=await scan(files,parsers);
  assert.equal(a.tracks.length,2,JSON.stringify(a.skipped));
  assert.equal(a.tracks[0].meta.title,'A');assert.equal(a.tracks[0].audioFile,files[2]);
  assert(!('chart' in a.tracks[0]), 'scanning must not retain decoded charts');
  assert.deepEqual(a.tracks.map(x=>x.format),['json','pec']);
  assert.equal(a.skipped.length,3);assert(a.skipped.find(x=>x.reason.includes('RPE')));
  assert.deepEqual(a.tracks.map(t=>t.id),(await scan(files,parsers)).tracks.map(t=>t.id));
});
test('a selected >8 MiB folder chart skips unrelated members',async()=>{
  const large=file('p/c.json',JSON.stringify(native).padEnd(8*1024*1024+1));
  const skip=file('p/extra.json','{}');skip.text=()=>assert.fail('unselected file');
  const a=await scan([file('p/info.yml','chart: c.json\nmusic: m.ogg'),large,skip,file('p/m.ogg','x')],parsers);
  assert.deepEqual(a.skipped,[]);assert.equal(a.tracks[0].chartFile,large);
});

test('folder replay applies RPE milliseconds and package seconds exactly once',async()=>{
  const formats=require('./chart-format.js'), rpe=require('./rpe.js');
  const source=JSON.stringify({META:{RPEVersion:170,offset:133},BPMList:[{bpm:120,startTime:[0,0,1]}],
    judgeLineList:[{eventLayers:[],notes:[{type:2,startTime:[2,0,1],endTime:[4,0,1],positionX:0}]}]});
  for(const delta of [-.035,0,.25]){
    const files=[file('p/info.yml','chart: c.json\nmusic: m.ogg\noffset: '+delta),file('p/c.json',source),file('p/m.ogg','music')];
    const {tracks,skipped}=await scan(files,{rpe});
    assert.deepEqual(skipped,[]);assert.equal(tracks.length,1);
    const t=tracks[0],chart=formats.parse({format:t.format,source:await t.chartFile.text()},t.meta,{rpe});
    const n=chart.lines[0].notes[0], near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9);
    near(chart.meta.offset,.133+delta);near(n.time,1.133+delta);near(n.holdTime,1);
    near(chart.lines[0].moves[0].startTime,.133+delta);
  }
});
