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
