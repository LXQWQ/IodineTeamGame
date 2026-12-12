'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

require('./engine.js');
const { parse } = require('./phi-json.js');

function fixture() {
  return {
    formatVersion: 3,
    offset: 0.25,
    judgeLineList: [{
      bpm: 120,
      speedEvents: [
        { startTime: 0, endTime: 64, value: 1.6 },
        { startTime: 64, endTime: 256, value: -0.5, floorPosition: 1.6 }
      ],
      judgeLineMoveEvents: [
        { startTime: 0, endTime: 32, start: 0.25, end: 0.75, start2: 0.75, end2: 0.25 },
        { startTime: 64, endTime: 96, start: 0.75, end: 1, start2: 0.25, end2: 1 }
      ],
      judgeLineRotateEvents: [{ startTime: 0, endTime: 32, start: 0, end: 90 }],
      judgeLineDisappearEvents: [{ startTime: 0, endTime: 32, start: 1, end: 0.5 }],
      notesAbove: [
        { type: 1, time: 32, positionX: 3, speed: 1.25, floorPosition: 0.8 },
        { type: 2, time: 64, positionX: 1, speed: 1, floorPosition: 1.6 }
      ],
      notesBelow: [
        { type: 3, time: 96, holdTime: 64, positionX: -2, speed: 2, floorPosition: 1.35 },
        { type: 4, time: 112, positionX: 0, speed: 1, floorPosition: 1.225 }
      ]
    }, {
      bpm: 240,
      notesAbove: [{ type: 1, time: 32, positionX: 0, speed: 1 }]
    }]
  };
}

function adapt(data) {
  return parse(JSON.stringify(data));
}

test('converts each line BPM and offset; keeps four types, sides and hold duration', () => {
  const result = parse('\uFEFF' + JSON.stringify(fixture()), { title: 'Picked locally' });
  const primary = result.lines[0];
  assert.equal(result.meta.title, 'Picked locally');
  assert.equal(result.meta.source, 'Phigros JSON v3');
  assert.equal(result.meta.offset, 0.25);
  assert.equal(result.duration, 2.75);
  assert.deepEqual(primary.notes.map(n => n.type), [1, 2, 3, 4]);
  assert.deepEqual(primary.notes.map(n => n.above), [true, true, false, false]);
  assert.deepEqual(primary.notes.map(n => n.time), [0.75, 1.25, 1.75, 2]);
  assert.deepEqual(primary.notes.map(n => n.floorPosition), [0.8, 1.6, 1.35, 1.225]);
  assert.deepEqual(primary.notes.map(n => n.speed), [1.25, 1, 2, 1]);
  assert.equal(primary.notes[2].holdTime, 1);
  assert.equal(primary.notes[2].positionX, -2);
  assert.equal(result.lines[1].notes[0].time, 0.5);
  assert.deepEqual(primary.scrollEvents, [
    { startTime: 0.25, endTime: 1.25, value: 1.6 },
    { startTime: 1.25, endTime: 4.25, value: -0.5, floorPosition: 1.6 }
  ]);
});

test('passes normalized line geometry to the engine and holds values in event gaps', () => {
  const chart = new globalThis.PhiEngine.Chart(adapt(fixture()));
  const [line] = chart.lines;
  line.update(0.25);
  assert.deepEqual([line.x, line.y, line.rot, line.alpha], [-0.5, -0.5, 0, 1]);
  line.update(0.5);
  assert.deepEqual([line.x, line.y, line.rot, line.alpha], [0, 0, -45, 0.75]);
  line.update(1);
  assert.deepEqual([line.x, line.y, line.rot, line.alpha], [0.5, 0.5, -90, 0.5]);
  line.update(1.5);
  assert.deepEqual([line.x, line.y, line.rot, line.alpha], [0.75, -0.25, -90, 0.5]);
});

test('does not count fake notes or sentinel event ends in the chart duration', () => {
  const source = fixture();
  source.judgeLineList[0].notesAbove.push({ type: 1, time: 640, positionX: 0, isFake: true });
  source.judgeLineList[0].speedEvents[1].endTime = 1e9;
  const converted = adapt(source);
  assert.equal(converted.lines[0].notes.length, 4);
  assert.equal(converted.duration, 2.75);
  assert.match(converted.warnings.join(' '), /fake notes/);
});

test('rejects invalid JSON, unsupported versions, bad note fields and overlapping events', () => {
  assert.throws(() => parse('{ nope'), /invalid JSON/);
  assert.throws(() => adapt({ ...fixture(), formatVersion: 1 }), /formatVersion must be 3/);
  assert.throws(() => adapt({ ...fixture(), judgeLineList: [] }), /contains no judge lines/);
  const bad = fixture();
  bad.judgeLineList[0].notesBelow[0].holdTime = -64;
  assert.throws(() => adapt(bad), /notesBelow\[0\]\.holdTime must be positive/);
  bad.judgeLineList[0].notesBelow[0].holdTime = 64;
  bad.judgeLineList[0].judgeLineMoveEvents[1].startTime = 16;
  assert.throws(() => adapt(bad), /overlaps an earlier event/);
});

for (const [difficulty, lineCount, noteCount, duration] of [
  ['ez', 1, 66, 157.71428571428572],
  ['hd', 3, 393, 161.1428571428571],
  ['in', 20, 729, 157.7142857142857]
]) {
  test('reads Glaciaxion ' + difficulty.toUpperCase() + ' to an engine chart', () => {
    const file = path.join(__dirname, 'tracks/glaciaxion', difficulty + '.json');
    const def = parse(readFileSync(file, 'utf8'));
    const chart = new globalThis.PhiEngine.Chart(def);
    assert.equal(def.lines.length, lineCount);
    assert.equal(chart.notes.length, noteCount);
    assert.ok(Math.abs(def.duration - duration) < 1e-9);
    assert.equal(def.warnings.length, 0);
  });
}
