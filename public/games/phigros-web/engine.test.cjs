'use strict';

const assert = require('node:assert/strict');
require('./engine.js');

const E = globalThis.PhiEngine;
const view = { w: 1000, h: 600, cx: 500, cy: 300, halfW: 500, halfH: 300 };
const point = { x: 500, y: 290 };

function chartFor(note) {
  return new E.Chart({
    duration: 6,
    lines: [{ notes: [Object.assign({ positionX: 0, above: true, line: 0 }, note)] }]
  });
}

function down(chart, t) {
  return chart.input('down', 1, point.x, point.y, t, view);
}

// A 2-second hold released at 60% must be Bad, break combo, and count exactly once.
{
  const chart = chartFor({ type: E.CONST.NOTE.HOLD, time: 1, holdTime: 2 });
  const start = down(chart, 1);
  assert.equal(start[0].holdStart, true);
  assert.equal(chart.judged, 0, 'hold head must not be scored as a second note');
  assert.equal(chart.counts.perfect, 0);

  const release = chart.input('up', 1, 0, 0, 2.2, view);
  assert.equal(release.length, 1);
  assert.equal(release[0].grade, 'bad');
  assert.equal(chart.counts.bad, 1);
  assert.equal(chart.counts.perfect, 0);
  assert.equal(chart.judged, 1);
  assert.equal(chart.combo, 0);
  assert.equal(chart.result().fullCombo, false);
  assert.equal(chart.result().allPerfect, false);
  assert.deepEqual(chart.input('up', 1, 0, 0, 2.3, view), [], 'released hold is not settled twice');
}

// A hold completed on the tail-grace boundary is one Perfect, whether tick or release arrives first.
{
  const chart = chartFor({ type: E.CONST.NOTE.HOLD, time: 1, holdTime: 2 });
  down(chart, 1);
  const result = chart.tick(2.88, false, 0.016);
  assert.equal(result.length, 1);
  assert.equal(result[0].grade, 'perfect');
  assert.equal(result[0].holdEnd, true);
  assert.equal(chart.counts.perfect, 1);
  assert.equal(chart.judged, 1);
  assert.equal(chart.combo, 1);
  assert.deepEqual(chart.tick(3, false, 0.016), []);
  assert.deepEqual(chart.input('up', 1, 0, 0, 3, view), []);
  assert.equal(chart.counts.perfect, 1);
  assert.equal(chart.result().allPerfect, true);
}

// A release within the tail grace settles the hold exactly once even before the next frame tick.
{
  const chart = chartFor({ type: E.CONST.NOTE.HOLD, time: 1, holdTime: 2 });
  down(chart, 1);
  const release = chart.input('up', 1, 0, 0, 2.9, view);
  assert.equal(release[0].grade, 'perfect');
  assert.equal(chart.counts.perfect, 1);
  assert.equal(chart.judged, 1);
  assert.equal(chart.result().allPerfect, true);
  assert.deepEqual(chart.tick(3, false, 0.016), []);
  assert.equal(chart.counts.perfect, 1);
}

// A tap must not be awarded repeatedly by a later move event in the same timing window.
{
  const chart = chartFor({ type: E.CONST.NOTE.TAP, time: 1 });
  assert.equal(down(chart, 1).length, 1);
  assert.deepEqual(chart.input('move', 1, point.x, point.y, 1.01, view, { moved: 0 }), []);
  assert.equal(chart.counts.perfect, 1);
  assert.equal(chart.judged, 1);
  assert.equal(chart.result().score, 1000000);
}

// Auto-play also gives a hold only one judgment, on its tail.
{
  const chart = chartFor({ type: E.CONST.NOTE.HOLD, time: 1, holdTime: 2 });
  assert.equal(chart.tick(1, true, 0.016)[0].holdStart, true);
  assert.equal(chart.judged, 0);
  assert.deepEqual(chart.tick(2.88, true, 0.016).map(event => event.grade), ['perfect']);
  assert.equal(chart.judged, 1);
  assert.equal(chart.counts.perfect, 1);
  assert.equal(chart.result().allPerfect, true);
}

console.log('5 Phigros engine regression groups passed.');
