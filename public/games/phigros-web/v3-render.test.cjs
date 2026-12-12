'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PhiJSON = require('./phi-json.js');
require('./engine.js');
require('./render.js');

const { Chart, CONST, Builder } = globalThis.PhiEngine;
const { notePos, Render } = globalThis.PhiRender;
const VIEW = { w: 1000, h: 600, cx: 500, cy: 300, halfW: 500, halfH: 300 };
const near = (a, b, epsilon = 1e-8) => assert.ok(Math.abs(a - b) < epsilon, a + ' != ' + b);

// Times are audio seconds; the scroll origin is the chart offset.
const chart = new Chart({
  meta: { offset: 0.5 },
  lines: [{
    moves: [Builder.mv(3, 4, -0.2, 0.4, 0.4, -0.2), Builder.mv(1, 2, 0, 0, 0.2, -0.4)],
    rotates: [Builder.rt(1, 2, 30, 60)],
    alphas: [Builder.al(1, 2, 0, 0)],
    scrollEvents: [
      { startTime: 0, endTime: 1.5, value: 2 },
      { startTime: 1.5, endTime: 2.5, value: -1 },
      { startTime: 2.5, endTime: 3.5, value: 0 },
      { startTime: 4.5, endTime: 5.5, value: 0.5 }
    ],
    notes: [
      { type: CONST.NOTE.TAP, time: 2.25, positionX: -2, speed: 2, floorPosition: 1.25 },
      { type: CONST.NOTE.HOLD, time: 3, holdTime: 2, positionX: 1.5, speed: 0.5, floorPosition: 1 }
    ]
  }]
});
const [line] = chart.lines;
const [tap, hold] = chart.notes;
for (const [t, floor] of [[0.25, 0], [1, 1], [1.5, 2], [2, 1.5], [2.75, 1], [4, 1], [5, 1.25], [6, 1.5]]) {
  near(line.floorAt(t), floor);
}
near(line.noteOffset(tap, 1.75), -1);
near(line.noteOffset(tap, 2.25), 0);
near(line.noteOffset(hold, 1.25), -0.5);
near(line.noteOffset(hold, 3.5), 0);
near(line.holdLength(hold, 1.5), 1);
near(line.holdLength(hold, 3.5), 0.75);
near(line.holdLength(hold, 6), 0);
line.update(2.5);
near(line.x, 0.2);
near(line.y, -0.4);
line.update(3);
near(line.x, -0.2);
line.update(3.5);
near(line.x, 0.1);
near(line.y, 0.1);
const p = notePos(chart, hold, 3.5, VIEW);
const head = chart.toLocal(line, p.x, p.y, VIEW);
const tail = chart.toLocal(line, p.tailX, p.tailY, VIEW);
near(head.u, 1.5);
near(head.v, 0);
near(tail.u, 1.5);
near(tail.v, 0.75);
line.update(tap.time);
const target = notePos(chart, tap, tap.time, VIEW);
assert.equal(chart.input('down', 42, target.x, target.y, tap.time, VIEW)[0].grade, 'perfect',
  'transparent v3 judge lines must still accept notes');

// Older charts keep their constant-speed note scale and the same rotation for line/notes.
const legacy = new Chart({ lines: [{ notes: [Builder.note(CONST.NOTE.TAP, 1, 2, { speed: 2 })] }] });
near(legacy.lines[0].noteOffset(legacy.notes[0], 0.5), CONST.SPEED_K);

// Canvas resize resets state, so identical dimensions must not be written again.
const calls = [];
const ctx = {
  setTransform(...args) { calls.push(['transform', ...args]); },
  drawImage(...args) { calls.push(['image', ...args]); },
  fillRect(...args) { calls.push(['fill', this.fillStyle, ...args]); },
  rotate(...args) { calls.push(['rotation', ...args]); },
  save() {}, restore() {}, translate() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {},
  createLinearGradient() { return { addColorStop() {} }; },
  createRadialGradient() { return { addColorStop() {} }; },
  quadraticCurveTo() {}, closePath() {}
};
let width = 1000, height = 600, writes = 0;
let innerW = 0, innerH = 0;
const canvas = {
  getBoundingClientRect: () => ({ width, height }),
  getContext: () => ctx,
  get width() { return innerW; },
  set width(v) { writes++; innerW = v; },
  get height() { return innerH; },
  set height(v) { writes++; innerH = v; }
};
const renderer = new Render(canvas);
assert.equal(writes, 2);
for (let i = 0; i < 120; i++) assert.equal(renderer.resize(), false);
assert.equal(writes, 2);
width = 600; height = 360;
assert.equal(renderer.resize(), true);
assert.equal(writes, 4);
globalThis.devicePixelRatio = 1.5;
assert.equal(renderer.resize(), true);
assert.equal(writes, 6);
assert.equal(canvas.width, 900);
assert.equal(canvas.height, 540);
delete globalThis.devicePixelRatio;
const artwork = { complete: true, naturalWidth: 300, naturalHeight: 300 };
calls.length = 0;
renderer.drawBg(0, { artwork });
assert.deepEqual(calls, [['image', artwork, 0, -120, 600, 600], ['fill', 'rgba(0,0,0,0.52)', 0, 0, 600, 360]]);
calls.length = 0;
renderer.drawBg(0, { artwork: { ...artwork, complete: false } });
assert.ok(calls.some(([name]) => name === 'fill'));
assert.ok(calls.every(([name]) => name !== 'image'));

const rotated = new Chart({
  lines: [{
    rotates: [Builder.rt(0, 1, -35, -35)],
    notes: [Builder.note(CONST.NOTE.TAP, 0.25, 0)]
  }]
});
calls.length = 0;
renderer.drawLines(rotated, 0.25);
renderer.drawNotes(rotated, 0.25);
const rotations = calls.filter(([name]) => name === 'rotation').map(([, angle]) => angle);
assert.equal(rotations.length, 2);
near(rotations[0], -35 * Math.PI / 180);
assert.equal(rotations[0], rotations[1]);

// Check actual chart floor positions against the signed integration and complete auto-play.
for (const [level, lines, count] of [['ez', 1, 66], ['hd', 3, 393], ['in', 20, 729]]) {
  const chartPath = path.join(__dirname, 'tracks', 'glaciaxion', level + '.json');
  const actual = new Chart(PhiJSON.parse(fs.readFileSync(chartPath, 'utf8')));
  assert.equal(actual.lines.length, lines);
  assert.equal(actual.total, count);
  if (level === 'hd') assert.ok(actual.lines.some(l => l.scroll.some(e => e.value < 0)));
  if (level === 'in') assert.ok(actual.lines.some(l => l.scroll.some(e => e.value === 0)));
  for (const note of actual.notes) {
    const l = actual.lines[note.line];
    near(l.floorAt(note.time), note.floorPosition, 0.001);
    l.update(note.time);
    const pos = notePos(actual, note, note.time, VIEW);
    const local = actual.toLocal(l, pos.x, pos.y, VIEW);
    near(local.u, note.positionX);
    near(local.v, 0, 0.001);
  }
  for (let frame = 0; frame <= Math.ceil((actual.duration + 0.5) * 60); frame++) {
    actual.tick(frame / 60, true, 1 / 60);
  }
  assert.equal(actual.result().counts.perfect, count);
  assert.equal(actual.result().score, 1000000);
  console.log('Glaciaxion %s: %d lines, %d notes; floor geometry and full auto-play passed.', level.toUpperCase(), lines, count);
}
console.log('Phigros v3 render regression passed: signed scroll, hold, rotated input, artwork and canvas resize.');
