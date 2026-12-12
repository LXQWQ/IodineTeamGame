'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const { parse } = require('./rpe.js');
require('./engine.js');
const { Chart } = globalThis.PhiEngine;
const b = (i, n = 0, d = 1) => [i, n, d];
const ev = (start, end, a, z) => ({ startTime: b(start), endTime: b(end), start: a, end: z });
const note = (type, startTime, endTime, above = 1) => ({ type, startTime, endTime, positionX: 0, above });
function fixture() {
  return { META: { RPEVersion: 160, offset: 100, name: 'Timing' },
    BPMList: [{ startTime: b(0), bpm: 120 }, { startTime: b(4), bpm: 60 }],
    judgeLineList: [{ eventLayers: [
      { moveXEvents: [ev(0, 2, 0, 675), ev(3, 3, -675, -675)], rotateEvents: [ev(0, 2, 0, 90)],
        speedEvents: [ev(0, 1, 5, 5)], alphaEvents: [ev(0, 2, 255, 0)] },
      { moveYEvents: [ev(0, 2, 0, 450)], moveXEvents: [ev(0, 2, 0, -135)] }
    ], notes: [note(1, b(0, 1, 2), b(0, 1, 2)), note(2, b(3), b(5), 2), note(3, b(6), b(6), 0),
      note(4, b(7), b(7)), { ...note(1, b(9), b(9)), isFake: 1 }] }] };
}
const load = x => parse(JSON.stringify(x));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, a + ' != ' + b);
test('RPE 160: offset, BPM change inside hold, four types, fake notes, above/below', () => {
  const def = load(fixture()), chart = new Chart(def);
  assert.equal(chart.total, 4);
  assert.deepEqual(chart.notes.map(n => n.type), [1, 3, 4, 2]);
  assert.deepEqual(chart.notes.map(n => n.above), [true, false, false, true]);
  near(chart.notes[0].time, 0.35); near(chart.notes[1].time, 1.6); near(chart.notes[1].holdTime, 1.5);
  assert.ok(def.warnings.some(s => s.includes('假音符')));
});
test('simultaneous motion layers, alpha, rotation, step boundaries, and scroll after last event', () => {
  const chart = new Chart(load(fixture())), line = chart.lines[0];
  line.update(0.6);
  near(line.x, 0.4); near(line.y, -0.5); near(line.alpha, 0.5); near(line.rot, 45);
  line.update(1.59); near(line.x, 0.8);
  line.update(1.6); near(line.x, -1.2);
  assert.ok(line.floorAt(2) > line.floorAt(1));
});
test('compatible chart structure drives parsing, not an editor-version allowlist', () => {
  for (const v of [130, 140, 150, '160', 170, 171, 220, undefined]) {
    const x = fixture(); x.META.RPEVersion = v;
    const def = load(x);
    assert.equal(def.meta.source, 'RPE ' + (v ?? 160));
    assert.equal(new Chart(def).total, 4);
    delete x.judgeLineList[0].eventLayers;
    assert.throws(() => load(x), /judgeLineList\[0\]\.eventLayers/);
  }
});
test('reject malformed BPM, beats, holds, version values and non-scoring charts', () => {
  const invalid = edit => { const x = fixture(); edit(x); assert.throws(() => load(x), /RPE:/); };
  for (const v of [null, [], {}, -1, '1.2', 'abc']) invalid(x => x.META.RPEVersion = v);
  invalid(x => x.BPMList[0].bpm = 0);
  invalid(x => x.judgeLineList[0].notes[0].startTime = [1, 1, 0]);
  invalid(x => x.judgeLineList[0].notes[1].endTime = b(1));
  invalid(x => x.judgeLineList[0].notes.forEach(n => n.isFake = 1));
  invalid(x => x.judgeLineList[0].notes[0].type = 5);
});
function manualHit(chart) {
  const n = chart.notes.find(n => [1, 2].includes(n.type) && Math.abs(n.positionX) < 8);
  assert.ok(n);
  chart.tick(n.time, false, 0);
  const view = { w: 1350, h: 900, cx: 675, cy: 450, halfW: 675, halfH: 450 };
  const l = chart.lines[n.line], rot = l.rot * Math.PI / 180, dx = n.positionX * .05625 * view.w;
  const hits = chart.input('down', 1, view.cx + l.x * view.halfW + dx * Math.cos(rot),
    view.cy + l.y * view.halfH + dx * Math.sin(rot), n.time, view);
  assert.equal(hits[0]?.grade, 'perfect');
}
test('engine accepts manual input at the transformed judgement position', () => manualHit(new Chart(load(fixture()))));
test('optional local RPE fixture reaches manual judgement without copying any assets',
  { skip: !process.env.RPE_TEST_CHART }, () => {
    const def = parse(fs.readFileSync(process.env.RPE_TEST_CHART, 'utf8')), chart = new Chart(def);
    manualHit(chart);
    console.log(JSON.stringify({ lines: chart.lines.length, notes: chart.total, title: chart.meta.title, perfect: chart.counts.perfect }));
  });
