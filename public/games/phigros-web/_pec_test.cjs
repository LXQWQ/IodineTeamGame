'use strict';
const assert = require('node:assert/strict');
require('./pec.js');

const parse = globalThis.PhiPEC.parse;
const tempoChart = parse([
  '25',
  'bp 0 120',
  'n1 0 2 0 1 0',
  'bp 4 60',
  'n2 0 4 6 115.2 0 0'
].join('\n'), { title: 'tempo test' });
assert.equal(tempoChart.pecVersion, 25);
assert.equal(tempoChart.lines.length, 1);
assert.equal(tempoChart.lines[0].notes.length, 2);
assert.equal(tempoChart.lines[0].notes[0].time, 1);
assert.equal(tempoChart.lines[0].notes[0].type, 1);
assert.equal(tempoChart.lines[0].notes[0].positionX, 0);
assert.equal(tempoChart.lines[0].notes[1].time, 2);
assert.equal(tempoChart.lines[0].notes[1].holdTime, 2);
assert.equal(tempoChart.duration, 4);

const eventChart = parse([
  'bp 0 120',
  'cp 0 0 1024 700',
  'cm 0 0 2 1536 350 1',
  'cd 0 0 -15',
  'cr 0 0 4 -15 45',
  'ca 0 0 0',
  'cf 0 0 4 255',
  'cv 0 0 34.222',
  'n3 0 2 115.2 1 0'
].join('\n'));
assert.equal(eventChart.lines[0].moves.length, 2);
assert.deepEqual(eventChart.lines[0].moves[0], {
  startTime: 0, endTime: 0, x0: 0, y0: 0, x1: 0, y1: 0
});
assert.equal(eventChart.lines[0].moves[1].x1, 0.5);
assert.equal(eventChart.lines[0].moves[1].y1, 0.5);
assert.deepEqual(eventChart.lines[0].rotates[0], { startTime: 0, endTime: 0, from: -15, to: -15 });
assert.deepEqual(eventChart.lines[0].rotates[1], { startTime: 0, endTime: 2, from: -15, to: 45 });
assert.equal(eventChart.lines[0].alphas[0].to, 0);
assert.equal(eventChart.lines[0].alphas[1].from, 0);
assert.equal(eventChart.lines[0].alphas[1].to, 1);
assert.equal(eventChart.lines[0].notes[0].type, 2);
assert.equal(eventChart.lines[0].notes[0].speed, 1);
assert.equal(eventChart.lines[0].scrollEvents.at(-1).value, 1.04);

const types = parse([
  'bp 0 120',
  'n1 0 1 0 1 0',
  'n2 0 2 3 0 1 0',
  'n3 0 4 0 0 0',
  'n4 0 5 0 1 0',
  '# 1.000',
  '& 1.00'
].join('\n'));
assert.deepEqual(types.lines[0].notes.map((note) => note.type), [1, 3, 2, 4]);
assert.deepEqual(types.lines[0].notes.map((note) => note.above), [true, true, false, true]);
const legacyDirection = parse('bp 0 120\nn1 0 1 0 2 0');
assert.equal(legacyDirection.lines[0].notes[0].above, false, 'PEC direction 2 is accepted as below-line');

for (const input of [
  '',
  'bp 0 -30\nn1 0 1 0 1 0',
  'bp 0 120\nnot-a-command 1 2 3',
  'bp 0 120\nn2 0 4 3 0 1 0',
  'bp 0 120\nn1 0 1 0 3 0',
  'bp 0 120\ncv 0 0 Infinity\nn1 0 1 0 1 0'
]) assert.throws(() => parse(input), /PEC/);

const fallbackTempo = parse('n1 0 2 0 1 0', { bpm: 150 });
assert.equal(fallbackTempo.lines[0].notes[0].time, 0.8);
assert.equal(fallbackTempo.meta.bpm, 150);

console.log('PEC parser: tempo integration, chart events, note mapping and input validation passed.');

// Stops, reversals and fast scroll are line properties, independent of ordering of note commands.
require('./engine.js');
const def = parse(['bp 0 60','n1 0 86 128 1 0','# 1.5','n1 0 86 128 1 1',
  'cv 0 90 -17.111','cv 0 88 342.22','cv 0 86 0','n2 0 88 89 0 1 0'].join('\n'));
const line = new globalThis.PhiEngine.Chart(def).lines[0];
assert.equal(line.notes.length,2);
assert.equal(line.notes[0].speed,1.5);
assert.equal(line.floorAt(86),line.floorAt(87.75));
assert.ok(line.floorAt(89) > line.floorAt(88)+10);
assert.ok(line.floorAt(90.5) < line.floorAt(90));
