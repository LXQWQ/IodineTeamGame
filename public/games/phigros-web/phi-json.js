/* Locally selected Phigros formatVersion 3 chart -> browser engine. */
(function (root) {
  'use strict';

  const SECOND_TICKS = 60 / 32;
  const HOLD = 3;

  function fail(field, message) {
    throw new Error('Phigros JSON v3: ' + field + ' ' + message);
  }

  function object(value, field) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail(field, 'must be an object');
    return value;
  }

  function number(value, field) {
    if (!Number.isFinite(value)) fail(field, 'must be finite');
    return value;
  }

  function optionalNumber(value, field, fallback) {
    return value === undefined ? fallback : number(value, field);
  }

  function list(value, field) {
    if (value === undefined) return [];
    if (!Array.isArray(value)) fail(field, 'must be an array');
    return value;
  }

  function parse(text, metadata) {
    if (typeof text !== 'string') fail('chart', 'must be JSON text');
    let chart;
    try {
      chart = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch (_) {
      fail('chart', 'contains invalid JSON');
    }
    object(chart, 'chart');
    if (chart.formatVersion !== 3) fail('formatVersion', 'must be 3');

    const offset = optionalNumber(chart.offset, 'offset', 0);
    const sourceLines = list(chart.judgeLineList, 'judgeLineList');
    if (!sourceLines.length) fail('judgeLineList', 'contains no judge lines');
    let duration = 0;
    let total = 0;
    const warnings = new Set();

    const lines = sourceLines.map((line, index) => {
      const name = 'judgeLineList[' + index + ']';
      object(line, name);
      const bpm = number(line.bpm, name + '.bpm');
      if (bpm <= 0) fail(name + '.bpm', 'must be positive');
      const seconds = SECOND_TICKS / bpm;
      if (!Number.isFinite(seconds)) fail(name + '.bpm', 'is outside the supported range');
      const at = (tick, field) => number(number(tick, field) * seconds + offset, field + ' in seconds');

      function events(key, valueAt) {
        const field = name + '.' + key;
        const input = list(line[key], field).map((entry, i) => {
          const label = field + '[' + i + ']';
          object(entry, label);
          const startTime = at(entry.startTime, label + '.startTime');
          const endTime = at(entry.endTime, label + '.endTime');
          if (endTime < startTime) fail(label, 'ends before it starts');
          return { startTime, endTime, label, ...valueAt(entry, label) };
        }).sort((a, b) => a.startTime - b.startTime);
        for (let i = 1; i < input.length; i++) {
          if (input[i].startTime < input[i - 1].endTime) fail(input[i].label, 'overlaps an earlier event');
        }
        return input;
      }

      // The engine otherwise interpolates across event gaps. Hold the preceding value.
      function withGaps(input, start, end) {
        const output = [];
        for (const event of input) {
          const prev = output[output.length - 1];
          if (prev && prev.endTime < event.startTime) {
            const value = end(prev);
            output.push({ startTime: prev.endTime, endTime: event.startTime, ...start(value), ...value });
          }
          output.push(event);
        }
        return output;
      }

      const moves = withGaps(events('judgeLineMoveEvents', (e, f) => ({
        x0: number(2 * number(e.start, f + '.start') - 1, f + '.start normalized'),
        x1: number(2 * number(e.end, f + '.end') - 1, f + '.end normalized'),
        y0: number(1 - 2 * number(e.start2, f + '.start2'), f + '.start2 normalized'),
        y1: number(1 - 2 * number(e.end2, f + '.end2'), f + '.end2 normalized')
      })), v => ({ x0: v.x1, y0: v.y1 }), p => ({ x1: p.x1, y1: p.y1 }));

      function scalarEvents(key, transform) {
        return withGaps(events(key, (e, f) => ({
          from: transform(number(e.start, f + '.start')),
          to: transform(number(e.end, f + '.end'))
        })), v => ({ from: v.to }), e => ({ to: e.to }));
      }

      const rotates = scalarEvents('judgeLineRotateEvents', v => 0 - v);
      const alphas = scalarEvents('judgeLineDisappearEvents', v => {
        if (v < 0) warnings.add('Negative alpha (special note visibility) is not supported.');
        return Math.max(0, Math.min(1, v));
      });
      const scrollEvents = events('speedEvents', (e, f) => ({
        value: number(e.value, f + '.value'),
        ...(e.floorPosition === undefined ? {} : { floorPosition: number(e.floorPosition, f + '.floorPosition') })
      })).map(({ label, ...event }) => event);

      const notes = [];
      for (const [key, above] of [['notesAbove', true], ['notesBelow', false]]) {
        const field = name + '.' + key;
        list(line[key], field).forEach((item, i) => {
          const label = field + '[' + i + ']';
          object(item, label);
          if (item.isFake) {
            warnings.add('Decorative fake notes are omitted rather than scored as real notes.');
            return;
          }
          if (![1, 2, 3, 4].includes(item.type)) fail(label + '.type', 'must be Tap, Drag, Hold or Flick (1-4)');
          const time = at(item.time, label + '.time');
          const ticks = item.type === HOLD ? number(item.holdTime, label + '.holdTime') : 0;
          if (item.type === HOLD && ticks <= 0) fail(label + '.holdTime', 'must be positive');
          const holdTime = number(ticks * seconds, label + '.holdTime in seconds');
          const positionX = number(item.positionX, label + '.positionX');
          // v3 stores the non-Hold multiplier or the Hold tail velocity here.
          const speed = optionalNumber(item.speed, label + '.speed', 1);
          const floorPosition = item.floorPosition === undefined ? undefined : number(item.floorPosition, label + '.floorPosition');
          if (time < 0) warnings.add('Some notes occur before the start of the audio timeline.');
          if ((item.alpha !== undefined && item.alpha !== 1) || (item.size !== undefined && item.size !== 1) || item.visibleTime !== undefined) {
            warnings.add('Custom note alpha, size and visibility timing are not applied.');
          }
          const note = { type: item.type, time, holdTime, positionX, speed, above, line: index };
          if (floorPosition !== undefined) note.floorPosition = floorPosition;
          notes.push(note);
          duration = Math.max(duration, number(time + holdTime, label + '.end in seconds'));
        });
      }

      total += notes.length;
      return { bpm, notes, moves, rotates, alphas, scrollEvents };
    });

    if (!total) fail('chart', 'contains no playable notes');
    const meta = {
      title: 'Imported Phigros Chart', artist: 'Local Chart', ...metadata,
      bpm: lines[0].bpm, offset, source: 'Phigros JSON v3'
    };
    return { meta, duration, lines, warnings: Array.from(warnings) };
  }

  const api = { parse };
  root.PhiJSON = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
