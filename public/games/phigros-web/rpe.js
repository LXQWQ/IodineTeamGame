/* RPE base gameplay -> the browser player's chart definition. */
(function (root) {
  'use strict';
  const types = [0, 1, 3, 4, 2]; // RPE: tap, hold, flick, drag
  const speedScale = 120 / (900 * 0.6); // RPE pixels/sec -> engine height units/sec
  const fail = message => { throw new Error('RPE: ' + message); };
  function num(value, label) {
    if (!Number.isFinite(value)) fail(label + ' 必须是有限数值');
    return value;
  }
  function array(value, label) {
    if (!Array.isArray(value)) fail(label + ' 必须是数组');
    return value;
  }
  const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  function beat(t) {
    if (!Array.isArray(t) || t.length !== 3 || !t.every(Number.isSafeInteger) || t[2] <= 0) fail('无效的拍点（应为 [整拍, 分子, 正分母]）');
    return t[0] + t[1] / t[2];
  }
  function indexAt(points, t) {
    let lo = 0, hi = points.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (points[mid].t <= t) lo = mid + 1;
      else hi = mid;
    }
    return lo - 1;
  }
  function clock(entries, offset) {
    const points = array(entries, 'BPMList').map(e => ({
      t: beat(e?.startTime), bpm: num(e?.bpm, 'bpm'), seconds: 0
    })).sort((a, b) => a.t - b.t);
    if (!points.length || points[0].t !== 0) fail('BPMList 需要从第 0 拍开始');
    points.forEach((p, i) => {
      if (p.bpm <= 0) fail('BPM 必须大于 0');
      if (!i) return;
      const last = points[i - 1];
      if (p.t === last.t) fail('BPMList 有重复拍点');
      p.seconds = num(last.seconds + (p.t - last.t) * 60 / last.bpm, 'BPM 时间');
    });
    return { bpm: points[0].bpm, at(triple) {
      const t = beat(triple), p = points[Math.max(0, indexAt(points, t))];
      return num(offset + p.seconds + (t - p.t) * 60 / p.bpm, '拍点秒数');
    } };
  }
  function tracks(layers, field, at, warn) {
    return layers.map(layer => array(layer[field] ?? [], field).map(e => {
      const t = at(e?.startTime), end = at(e.endTime);
      if (end < t) fail(field + ' 的结束时间早于开始时间');
      const a = num(e.start, field), b = num(e.end, field);
      if (a !== b && (e.easingType > 1 || e.bezier || (e.easingLeft ?? 0) !== 0 || (e.easingRight ?? 1) !== 1)) {
        warn.add('非线性缓动按线性插值播放。');
      }
      return { t, end, a, b };
    }).sort((a, b) => a.t - b.t)).filter(s => s.length);
  }
  // Each interval uses only events active at its left edge; an instantaneous
  // jump at the next boundary must not leak backwards into the previous one.
  function compile(channels, start, end, emit) {
    const times = new Set([start, end]);
    for (const { layers } of channels) for (const layer of layers) for (const e of layer) {
      times.add(e.t); times.add(e.end);
    }
    const sorted = Array.from(times).sort((a, b) => a - b);
    return sorted.map((t, i) => {
      const next = sorted[i + 1] ?? t;
      const values = channels.map(({ layers, fallback, scale }) => {
        let left = layers.length ? 0 : fallback, right = left;
        for (const layer of layers) {
          const e = layer[indexAt(layer, t)];
          if (!e) continue;
          const value = time => time >= e.end ? e.b : e.a + (e.b - e.a) * (time - e.t) / (e.end - e.t);
          left += value(t); right += value(next);
        }
        return [left * scale, right * scale];
      });
      return { startTime: t, endTime: next, ...emit(values) };
    });
  }
  function parse(text, metadata) {
    let chart;
    try { chart = JSON.parse(text.replace(/^\uFEFF/, '')); } catch (_) { fail('不是有效的 JSON 文本'); }
    return parseDocument(chart, metadata);
  }
  function parseDocument(chart, metadata) {
    const m = chart?.META;
    if (!record(m)) fail('缺少有效的 META 对象');
    // Phira accepts an integer or its string representation, and uses 160 if absent.
    const raw = Object.hasOwn(m, 'RPEVersion') ? m.RPEVersion : 160;
    const version = typeof raw === 'string' && /^[0-9]+$/.test(raw) ? Number(raw) : raw;
    if (!Number.isSafeInteger(version) || version <= 0) fail('META.RPEVersion 必须是正整数');
    const offset = num(m.offset ?? 0, 'META.offset') / 1000;
    const timer = clock(chart.BPMList, offset), warn = new Set();
    let total = 0, duration = Math.max(0, num(m.duration ?? 0, 'META.duration'));
    const lines = array(chart.judgeLineList, 'judgeLineList').map((line, index) => {
      if (!record(line)) fail('judgeLineList[' + index + '] 必须是对象');
      if ((line.bpmfactor ?? 1) !== 1) fail('暂不支持判定线 bpmfactor ≠ 1');
      if (line.father != null && line.father !== -1) warn.add('父子判定线仅播放本线运动，不继承父线变换。');
      if ((line.Texture && line.Texture !== 'line.png') || Object.entries(line.extended ?? {}).some(([k, v]) =>
        Array.isArray(v) && v.length && !(k === 'inclineEvents' && v.every(e => e.start === 0 && e.end === 0)))) {
        warn.add('特殊线条纹理、文字、缩放、颜色或倾斜效果未还原。');
      }
      const controls = [['alphaControl', 'alpha', 1], ['posControl', 'pos', 1], ['sizeControl', 'size', 1],
        ['skewControl', 'skew', 0], ['yControl', 'y', 1]];
      if (controls.some(([k, v, def]) => Array.isArray(line[k]) && line[k].some(e => e[v] !== def)) ||
          line.isCover === 0 || line.zOrder || line.anchor?.some(v => v !== 0.5)) warn.add('自定义遮盖、图层顺序、锚点和音符轨迹控制使用默认表现。');
      let lastNote = offset;
      const notes = [];
      for (const n of array(line.notes ?? [], 'notes')) {
        if (!Number.isInteger(n?.type) || !types[n.type]) fail('未知的音符类型：' + n?.type);
        if (![0, 1, false, true].includes(n.isFake ?? 0) || ![0, 1, 2, false, true].includes(n.above ?? 1)) fail('isFake / above 值无效');
        if (n.isFake) { warn.add('装饰用假音符不显示，也不参与判定。'); continue; }
        const type = types[n.type], time = timer.at(n.startTime);
        const end = type === 3 ? timer.at(n.endTime) : time;
        if (type === 3 && end <= time) fail('长条结束时间必须晚于开始时间');
        if ((n.alpha ?? 255) !== 255 || (n.size ?? 1) !== 1 || (n.yOffset ?? 0) !== 0 ||
            (n.visibleTime ?? 999999) < 999999 || n.hitsound) warn.add('音符透明度、尺寸、可见时长、纵向偏移和自定义音效未还原。');
        notes.push({ type, time, holdTime: end - time, positionX: num(n.positionX, 'positionX') / (1350 * 0.05625),
          speed: num(n.speed ?? 1, 'speed'), above: [1, true].includes(n.above ?? 1), line: index });
        lastNote = Math.max(lastNote, end);
      }
      duration = Math.max(duration, lastNote);
      total += notes.length;
      const layers = array(line.eventLayers, 'judgeLineList[' + index + '].eventLayers').filter(l => l != null);
      if (layers.length > 32 || layers.some(l => typeof l !== 'object' || Array.isArray(l))) fail('事件层无效或超过 32 层');
      const channel = (key, scale, fallback = 0) => ({ layers: tracks(layers, key, timer.at, warn), fallback, scale });
      const end = lastNote + 1;
      const moves = compile([channel('moveXEvents', 1 / 675), channel('moveYEvents', -1 / 450)], offset, end,
        ([[x0, x1], [y0, y1]]) => ({ x0, y0, x1, y1 }));
      const rotates = compile([channel('rotateEvents', 1)], offset, end, ([[from, to]]) => ({ from, to }));
      const clamp = v => Math.max(0, Math.min(1, v));
      const alphas = compile([channel('alphaEvents', 1 / 255, 255)], offset, end, ([[a, b]]) => {
        if (Math.min(a, b) < 0) warn.add('负透明度的特殊显隐使用普通透明度。');
        return { from: clamp(a), to: clamp(b) };
      });
      const scrollEvents = compile([channel('speedEvents', speedScale, 10)], offset, end, ([[a, b]]) => {
        if (a !== b) warn.add('渐变滚速按分段平均速度播放。');
        return { value: (a + b) / 2 };
      });
      for (const n of notes) if (n.type === 3) {
        // The engine expects tail velocity, not the RPE note multiplier.
        let lo = 0, hi = scrollEvents.length;
        while (lo < hi) { const mid = (lo + hi) >>> 1; if (scrollEvents[mid].startTime <= n.time) lo = mid + 1; else hi = mid; }
        n.speed *= scrollEvents[Math.max(0, lo - 1)].value;
        warn.add('长条尾部使用起点滚速。');
      }
      return { bpm: timer.bpm, notes, moves, rotates, alphas, scrollEvents };
    });
    if (!total) fail('谱面没有可判定音符');
    return { meta: { title: m.name || 'RPE Chart', artist: m.composer || '', charter: m.charter || '',
      level: m.level || '', ...metadata, source: 'RPE ' + version, bpm: timer.bpm, offset },
      duration, lines, warnings: Array.from(warn) };
  }
  const api = { parse, parseDocument };
  root.PhiRPE = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
