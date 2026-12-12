/* PEC-to-Phigros-Web adapter. It imports a user-selected chart into the local engine. */
(function (root) {
  'use strict';

  const UNIT_X = 115.2; // 2048 chart units × the engine's 0.05625 width unit
  const LINE_CX = 1024;
  const LINE_CY = 700;
  const LINE_HALF_W = 1024;
  const LINE_HALF_H = 700;
  const BASE_SCROLL = 17.111;
  const SCROLL_SCALE = 0.52 / BASE_SCROLL;
  const NOTE = { n1: 1, n2: 3, n3: 2, n4: 4 };
  const KNOWN = new Set(['bp', 'cp', 'cm', 'cd', 'cr', 'ca', 'cf', 'cv', 'n1', 'n2', 'n3', 'n4']);

  function fail(line, message) {
    throw new Error('PEC line ' + line + ': ' + message);
  }

  function number(token, line, label) {
    const value = Number(token);
    if (!Number.isFinite(value)) fail(line, 'invalid ' + label + ' value');
    return value;
  }

  function exact(args, count, line, command) {
    if (args.length !== count) fail(line, command + ' expects ' + count + ' values');
  }

  function beatClock(events, fallbackBpm) {
    const sorted = events.slice().sort((a, b) => a.beat - b.beat || a.order - b.order);
    const tempos = [];
    sorted.forEach((event) => {
      const last = tempos[tempos.length - 1];
      if (last && last.beat === event.beat) last.bpm = event.bpm;
      else tempos.push({ beat: event.beat, bpm: event.bpm });
    });
    if (!tempos.length || tempos[0].beat > 0) tempos.unshift({ beat: 0, bpm: fallbackBpm });

    function bpmAt(beat) {
      let bpm = fallbackBpm;
      for (let i = 0; i < tempos.length && tempos[i].beat <= beat; i++) bpm = tempos[i].bpm;
      return bpm;
    }
    function secondsAt(beat) {
      if (beat < 0) return beat * 60 / fallbackBpm;
      let seconds = 0;
      for (let i = 0; i < tempos.length; i++) {
        const start = tempos[i].beat;
        if (start >= beat) break;
        const end = i + 1 < tempos.length ? Math.min(beat, tempos[i + 1].beat) : beat;
        if (end > start) seconds += (end - start) * 60 / tempos[i].bpm;
      }
      return seconds;
    }
    return { tempos, bpmAt, secondsAt };
  }

  function sampleStep(events, beat, fallback) {
    let lo = 0, hi = events.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (events[mid].beat <= beat) lo = mid + 1; else hi = mid;
    }
    return lo ? events[lo - 1].value : fallback;
  }

  function sampleLinear(events, beat, fallback) {
    let value = fallback;
    for (let i = 0; i < events.length; i++) {
      const event = events[i];
      if (beat < event.start) break;
      if (event.end <= event.start || beat >= event.end) value = event.to;
      else {
        const t = (beat - event.start) / (event.end - event.start);
        return event.from + (event.to - event.from) * t;
      }
    }
    return value;
  }

  function parse(text, metadata) {
    if (typeof text !== 'string' || !text.trim()) throw new Error('PEC chart is empty');
    const commands = [];
    const tempos = [];
    let maxBeat = 0;
    let order = 0;
    let declaredVersion = null;
    let firstContent = true;
    let previousNote;
    const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);

    for (let i = 0; i < lines.length; i++) {
      const source = lines[i].trim();
      if (!source) continue;
      const parts = source.split(/\s+/);
      const command = parts[0].toLowerCase();
      if (firstContent && /^\d+$/.test(command)) {
        declaredVersion = Number(command);
        firstContent = false;
        continue;
      }
      firstContent = false;
      if (command === '#') {
        exact(parts.slice(1), 1, i+1, '#');
        const multiplier = number(parts[1], i+1, 'note speed multiplier');
        if (previousNote) previousNote.multiplier = multiplier;
        continue;
      }
      if (command === '&') continue;
      if (!KNOWN.has(command)) fail(i + 1, 'unsupported command ' + parts[0]);
      const args = parts.slice(1).map((token) => number(token, i + 1, command));
      const arities = { bp: 2, cp: 4, cm: 6, cd: 3, cr: 5, ca: 3, cf: 4, cv: 3,
        n1: 5, n2: 6, n3: 5, n4: 5 };
      exact(args, arities[command], i + 1, command);
      const event = { command, args, line: i + 1, order: order++ };
      commands.push(event);
      previousNote = command[0] === 'n' ? event : null;

      let end = null;
      if (command === 'bp') {
        const [beat, bpm] = args;
        if (beat < 0 || bpm <= 0) fail(i + 1, 'tempo beat must be nonnegative and BPM positive');
        tempos.push({ beat, bpm, order: event.order });
        end = beat;
      } else if (command === 'cm' || command === 'cr' || command === 'cf') {
        const start = args[1], finish = args[2];
        if (start < 0 || finish < start) fail(i + 1, command + ' has an invalid time range');
        end = finish;
      } else {
        const timeIndex = command === 'n2' ? 1 : (command === 'n1' || command === 'n3' || command === 'n4' ? 1 : 1);
        end = command === 'n2' ? args[2] : args[timeIndex];
        if (end < 0) fail(i + 1, command + ' time must be nonnegative');
        if (command === 'n2' && args[2] < args[1]) fail(i + 1, 'hold end precedes hold start');
      }
      if (end > maxBeat) maxBeat = end;
    }

    const suppliedBpm = metadata && Number(metadata.bpm);
    const fallbackBpm = Number.isFinite(suppliedBpm) && suppliedBpm > 0 ? suppliedBpm : (tempos[0] ? tempos[0].bpm : 120);
    const clock = beatClock(tempos, fallbackBpm);
    const byLine = new Map();
    function lineFor(id) {
      if (!Number.isInteger(id) || id < 0 || id > 255) throw new Error('PEC judge line id must be an integer in 0..255');
      if (!byLine.has(id)) byLine.set(id, { id, notes: [], position: [], rotation: [], alpha: [], speed: [] });
      return byLine.get(id);
    }

    commands.forEach((event) => {
      const { command, args, line } = event;
      if (command === 'bp') return;
      const id = args[0];
      if (!Number.isInteger(id) || id < 0 || id > 255) fail(line, 'judge line id must be an integer in 0..255');
      const track = lineFor(id);
      if (command === 'cp') {
        const [, beat, x, y] = args;
        track.position.push({ kind: 'point', start: beat, end: beat, x, y, order: event.order });
      } else if (command === 'cm') {
        const [, start, end, x, y] = args;
        track.position.push({ kind: 'move', start, end, x, y, order: event.order });
      } else if (command === 'cd') {
        track.rotation.push({ kind: 'point', start: args[1], end: args[1], from: args[2], to: args[2], order: event.order });
      } else if (command === 'cr') {
        track.rotation.push({ kind: 'move', start: args[1], end: args[2], from: args[3], to: args[4], order: event.order });
      } else if (command === 'ca') {
        track.alpha.push({ kind: 'point', start: args[1], end: args[1], to: args[2], order: event.order });
      } else if (command === 'cf') {
        track.alpha.push({ kind: 'move', start: args[1], end: args[2], to: args[3], order: event.order });
      } else if (command === 'cv') {
        track.speed.push({ beat: args[1], value: args[2], order: event.order });
      } else if (command[0] === 'n') {
        const hold = command === 'n2';
        const start = hold ? args[1] : args[1];
        const finish = hold ? args[2] : start;
        const x = hold ? args[3] : args[2];
        const above = hold ? args[4] : args[3];
        const fake = hold ? args[5] : args[4];
        if (fake !== 0 && fake !== 1) fail(line, 'fake flag must be 0 or 1');
        if (fake) return;
        if (above !== 0 && above !== 1 && above !== 2) fail(line, 'note direction must be 0, 1 or 2');
        if (finish < start) fail(line, 'hold end precedes hold start');
        track.notes.push({
          type: NOTE[command], time: clock.secondsAt(start),
          holdTime: clock.secondsAt(finish) - clock.secondsAt(start),
          positionX: x / UNIT_X, speed:event.multiplier ?? 1, above: above === 1, line: id
        });
      }
    });

    byLine.forEach((track) => track.speed.sort((a, b) => a.beat - b.beat || a.order - b.order));

    if (!byLine.size) throw new Error('PEC chart contains no judge lines');
    const maxId = Math.max(...byLine.keys());
    const chartLines = [];
    for (let id = 0; id <= maxId; id++) {
      const track = byLine.get(id) || { id, notes: [], position: [], rotation: [], alpha: [], speed: [] };
      const speeds = [{beat:0,value:BASE_SCROLL}, ...track.speed];
      const scrollEvents = speeds.map((e,i) => ({
        startTime:clock.secondsAt(e.beat),
        endTime:clock.secondsAt(i+1 < speeds.length ? speeds[i+1].beat : maxBeat) + (i+1 === speeds.length ? 1 : 0),
        value:e.value * SCROLL_SCALE
      }));
      // Both renderers integrate the line distance. Holds store tail velocity
      // rather than the dimensionless multiplier used by the other notes.
      const byTime = scrollEvents.map(e => ({beat:e.startTime,value:e.value}));
      for (const n of track.notes) if (n.type === NOTE.n2) n.speed *= sampleStep(byTime,n.time,0.52);
      track.position.sort((a, b) => a.start - b.start || a.order - b.order);
      track.rotation.sort((a, b) => a.start - b.start || a.order - b.order);
      track.alpha.sort((a, b) => a.start - b.start || a.order - b.order);
      const moves = [];
      let x = LINE_CX, y = LINE_CY, activeMove = null;
      track.position.forEach((event) => {
        if (activeMove) {
          if (event.start >= activeMove.end || activeMove.end <= activeMove.start) {
            x = activeMove.x1; y = activeMove.y1;
          } else {
            const ratio = Math.max(0, (event.start - activeMove.start) / (activeMove.end - activeMove.start));
            x += (activeMove.x1 - x) * ratio; y += (activeMove.y1 - y) * ratio;
          }
        }
        const nextX = event.x, nextY = event.y;
        const fromX = x, fromY = y;
        const end = event.kind === 'point' ? event.start : event.end;
        moves.push({
          startTime: clock.secondsAt(event.start), endTime: clock.secondsAt(end),
          x0: (fromX - LINE_CX) / LINE_HALF_W, y0: (LINE_CY - fromY) / LINE_HALF_H,
          x1: (nextX - LINE_CX) / LINE_HALF_W, y1: (LINE_CY - nextY) / LINE_HALF_H
        });
        x = nextX; y = nextY;
        activeMove = { start: event.start, end, x1: nextX, y1: nextY };
      });

      function convertEvents(events, initial) {
        let current = initial;
        return events.map((event) => {
          if (event.kind === 'point') {
            current = event.to;
            return { startTime: clock.secondsAt(event.start), endTime: clock.secondsAt(event.end), from: event.to, to: event.to };
          }
          const from = event.from == null ? sampleLinear(events.slice(0, events.indexOf(event)), event.start, current) : event.from;
          const to = event.to;
          current = to;
          return { startTime: clock.secondsAt(event.start), endTime: clock.secondsAt(event.end), from, to };
        });
      }
      const rotates = convertEvents(track.rotation, 0);
      // Alpha is encoded on a 0..255 scale in PEC.
      const alphaEvents = track.alpha.map((event) => ({ ...event, to: Math.max(0, Math.min(1, event.to / 255)) }));
      const alphas = convertEvents(alphaEvents, 1);
      chartLines.push({
        notes: track.notes,
        scrollEvents,
        moves,
        rotates,
        alphas
      });
    }

    const meta = Object.assign({ title: 'Imported PEC Chart', artist: 'Local Chart', bpm: fallbackBpm, source: 'PEC' }, metadata || {});
    meta.bpm = fallbackBpm;
    return { meta, duration: clock.secondsAt(maxBeat), lines: chartLines, pecVersion: declaredVersion };
  }

  root.PhiPEC = { parse: parse };
})(typeof window !== 'undefined' ? window : globalThis);
