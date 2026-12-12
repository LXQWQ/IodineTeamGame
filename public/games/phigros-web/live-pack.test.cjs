/* Run: node live-pack.test.cjs [path/to/real-Phira-package.zip] (Node 22.2+). */
'use strict';
const assert = require('node:assert/strict');
const { crc32, deflateRawSync } = require('node:zlib');
require('./pec.js');
require('./rpe.js');
globalThis.PhiJSON = require('./phi-json.js');
const { readResponse } = require('./live-pack.js');

// Create independent ZIP32 fixtures; expected CRCs and deflate bytes come from zlib.
function archive(entries) {
  const local = [], central = [];
  let size = 0;
  for (const [path, source, config = {}] of entries) {
    const name = Buffer.from(path), data = Buffer.from(source);
    const method = config.stored ? 0 : 8, packed = method ? deflateRawSync(data) : data;
    const crc = config.crc ?? crc32(data), length = config.length ?? data.length;
    const a = Buffer.alloc(30), b = Buffer.alloc(46);
    a.writeUInt32LE(0x04034b50); b.writeUInt32LE(0x02014b50);
    a.writeUInt16LE(20, 4); b.writeUInt16LE(20, 6);
    a.writeUInt16LE(method, 8); b.writeUInt16LE(method, 10);
    a.writeUInt32LE(crc, 14); b.writeUInt32LE(crc, 16);
    a.writeUInt32LE(packed.length, 18); b.writeUInt32LE(packed.length, 20);
    a.writeUInt32LE(length, 22); b.writeUInt32LE(length, 24);
    a.writeUInt16LE(name.length, 26); b.writeUInt16LE(name.length, 28);
    b.writeUInt32LE(size, 42); local.push(a, name, packed); central.push(b, name);
    size += a.length + name.length + packed.length;
  }
  const index = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(index.length, 12); end.writeUInt32LE(size, 16);
  return Buffer.concat([...local, index, end]);
}
const pec = '0\nbp 0 120\nn1 0 1 0 1 0', audio = ['folder/song.ogg', 'OggSfixture'];
const test = entries => readResponse(new Response(archive(entries)));
const noteCount = chart => chart.lines.reduce((n, line) => n + line.notes.length, 0);
async function main() {
  const chart = ['folder/a.pec', pec], manifest = ['folder/info.yml', 'name: Test\nchart: "a.pec"\nmusic: song.ogg'];
  const r = await test([manifest, chart, audio, ['folder/b.pec', pec, { stored: true }]]);
  assert.equal(r.format, 'pec'); assert.equal(noteCount(r.chart), 1);
  assert.equal(r.chart.meta.title, 'Test'); assert.equal(r.audio.type, 'audio/ogg');
  assert.equal(await r.audio.text(), audio[1]);
  const native = { formatVersion: 3, offset: 0, judgeLineList: [{
    bpm: 120, notesAbove: [{ type: 1, time: 16, positionX: 0, holdTime: 0, speed: 1 }],
    notesBelow: [], speedEvents: [], judgeLineMoveEvents: [], judgeLineRotateEvents: [], judgeLineDisappearEvents: []
  }] };
  const json = await test([['info.json','{"chart":"native.json"}'],['native.json', JSON.stringify(native), { stored: true }], audio]);
  assert.equal(json.format, 'json'); assert.equal(noteCount(json.chart), 1);
  const rpe = {META:{RPEVersion:160}, BPMList:[{startTime:[0,0,1],bpm:120}],
    judgeLineList:[{eventLayers:[], notes:[{type:1,positionX:0,startTime:[2,0,1]}]}]};
  for (const version of [130,150,160,170,171,'200',undefined]) {
    rpe.META.RPEVersion = version;
    const liveRpe = await test([['info.json','{"name":"metadata"}'],['song.json',JSON.stringify(rpe)],audio]);
    assert.equal(liveRpe.format,'rpe'); assert.equal(noteCount(liveRpe.chart),1);
    assert.equal(liveRpe.chart.meta.source,'RPE '+(version ?? 160));
    assert.equal(liveRpe.chart.lines[0].notes[0].time,1);
  }
  await assert.rejects(test([['c.json', '{"META":{"RPEVersion":140}}'], audio]), /RPE: BPMList/);
  const largeJSON = JSON.stringify(rpe).padEnd(8*1024*1024+1);
  const larger = await test([['info.yml','chart: main.json\nmusic: '+audio[0]],['main.json',largeJSON,{stored:true}],
    ['extra.json','{}',{crc:42}], audio]);
  assert.equal(noteCount(larger.chart),1);
  await assert.rejects(test([['main.json',largeJSON],audio]),/压缩比/);
  await assert.rejects(test([['old.json','{"formatVersion":1}'],audio]),/formatVersion=1/);
  await assert.rejects(test([['info.json','{"composer":"metadata"}'],audio]),/元数据/);
  await assert.rejects(test([chart, ['folder/b.pec', pec], audio]), /候选/);
  await assert.rejects(test([chart, chart, audio]), /重复/);
  await assert.rejects(test([chart, audio, ['../file', 'x']]), /路径/);
  await assert.rejects(test([['x.pec', pec, { crc: 0 }], audio]), /CRC/);
  await assert.rejects(test([['x.pec', pec, { length: 2 }], audio]), /大小/);
  await assert.rejects(test([['x.pec', pec, { length: 16 * 1024 * 1024 }], audio]), /过大/);
  await assert.rejects(test([chart, ['s.ogg', 'not audio']]), /音频/);
  for (const offset of [-0.125, 0, 0.25]) {
    const adjusted = await test([chart, audio, ['folder/info.yml', 'offset: ' + offset]]);
    assert.equal(adjusted.chart.lines[0].notes[0].time, r.chart.lines[0].notes[0].time + offset);
    assert.equal(adjusted.chart.meta.offset ?? 0, (r.chart.meta.offset ?? 0) + offset);
  }
  await assert.rejects(test([chart, audio, ['folder/info.yml', 'offset: nope']]), /偏移/);
  await assert.rejects(readResponse(new Response(archive([chart, audio]).subarray(0, -1))), /ZIP/);
  await assert.rejects(readResponse(new Response(null, { status: 503 })), /503/);
  await assert.rejects(readResponse(new Response('small', { headers: { 'Content-Length': '34000000' } })), /32 MiB/);
  let canceled = false;
  const ctrl = new AbortController(), promise = readResponse(new Response(new ReadableStream({
    cancel() { canceled = true; }
  })), ctrl.signal);
  ctrl.abort(); await assert.rejects(promise, { name: 'AbortError' }); assert(canceled);
  console.log('live-pack: PEC, JSON v3, ZIP integrity, bounded inflate, ambiguity, audio, RPE, HTTP and abort passed');
  if (process.argv[2]) {
    const data = require('node:fs').readFileSync(process.argv[2] === '-' ? 0 : process.argv[2]);
    const result = await readResponse(new Response(data));
    console.log(JSON.stringify({ packageBytes: data.length, format: result.format, notes: noteCount(result.chart),
      duration: result.chart.duration, audioBytes: result.audio.size, mime: result.audio.type }));
  }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
