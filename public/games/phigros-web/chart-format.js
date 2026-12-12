/* Shared format detection and chart selection for Phira packages and loose files. */
(function (root) {
  'use strict';
  const labels = {json: 'JSON v3', rpe: 'RPE', pec: 'PEC'};
  const maxChartBytes = 16 * 1024 * 1024, maxCandidateBytes = 32 * 1024 * 1024;
  function inspect(text, name = '', keepDocument = false) {
    const source = text.trimStart(), leaf = name.split(/[\\/]/).pop();
    if (source.startsWith('{') || source.startsWith('[')) {
      let data;
      try { data = JSON.parse(source); }
      catch (_) { return {error: 'JSON 语法错误'}; }
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        if (data.META && (Object.hasOwn(data.META, 'RPEVersion') ||
            (!Object.hasOwn(data, 'formatVersion') && Array.isArray(data.BPMList) && Array.isArray(data.judgeLineList)))) {
          return keepDocument ? {format:'rpe', document:data} : {format:'rpe'};
        }
        if (Object.hasOwn(data, 'formatVersion')) {
          if (data.formatVersion === 3) return {format: 'json'};
          return {unsupported: true, error: '不支持 Phigros JSON formatVersion=' +
              String(data.formatVersion).slice(0, 40) + '；原生 JSON 仅支持 v3'};
        }
        if (Array.isArray(data.judgeLineList)) return {unsupported: true,
          error: '谱面缺少 Phigros formatVersion 或 RPE 的 META.RPEVersion'};
        if (Object.keys(data).some(k => /^(chart|music|illustration|composer|charter)$/i.test(k)) ||
            /^(info|metadata)\.json$/i.test(leaf)) return {error: '这是元数据，不是谱面'};
      }
      return {error: '无法识别的 JSON，不是 Phigros v3 或 RPE 谱面'};
    }
    if (/^\s*(?:bp|n[1-4])\s+[+-]?(?:\d|\.\d)/m.test(source)) return {format: 'pec'};
    return {error: /\.json$/i.test(leaf) ? '无法识别的 JSON 谱面' : '无法识别谱面格式（支持 JSON v3、RPE、PEC）'};
  }
  // Keep only the chosen source; do not read music or decode multiple charts into memory.
  async function select(entries, read, size = () => 0) {
    if (!entries.length) throw Error('请选择一张 JSON v3、RPE 或 PEC 谱面');
    if (entries.length > 64) throw Error('谱面候选文件超过 64 个，请指定一个谱面文件');
    let total = 0;
    for (const name of entries) {
      const n = size(name);
      if (!Number.isSafeInteger(n) || n < 0 || n > maxChartBytes || (total += n) > maxCandidateBytes)
        throw Error('谱面候选文件过大（单文件 16 MiB，合计 32 MiB）');
    }
    let firstError, match;
    for (const name of entries) {
      const source = await read(name);
      // Reuse the main RPE chart's JSON tree instead of parsing a large document twice.
      const result = inspect(source, name, entries.length === 1);
      if (!result.format && !result.unsupported) {
        firstError ??= name + '：' + result.error;
        continue;
      }
      if (match) throw Error('有多个谱面候选：' + match.name + '、' + name + '；请只选择一张或在 info.yml 指定 chart');
      match = {name, source, ...result};
    }
    if (!match) throw Error(firstError || '没有找到谱面');
    if (match.error) throw Error(match.name + '：' + match.error);
    return match;
  }
  function packageOffset(value) {
    if (value === undefined) return 0;
    const raw = String(value).trim();
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw) || !Number.isFinite(Number(raw)))
      throw Error('谱包音频偏移必须是有限秒数');
    return Number(raw);
  }
  function parse(selected, meta, parsers = {json:root.PhiJSON, rpe:root.PhiRPE, pec:root.PhiPEC}) {
    const parser = parsers[selected.format];
    if (!parser) throw Error(labels[selected.format] + ' 解析器未加载，请刷新页面重试');
    const delta = packageOffset(meta?.packageOffset);
    const chart = selected.format === 'rpe' && selected.document && parser.parseDocument
      ? parser.parseDocument(selected.document, meta) : parser.parse(selected.source.trimStart(), meta);
    if (!delta) return chart;
    // Phira game.rs: chart time = music time - (chart.offset + info.offset).
    // The format parsers already account for chart.offset. Shift timestamps,
    // not durations or scroll distances, into the existing audio time domain.
    for (const line of chart.lines) {
      for (const note of line.notes) note.time += delta;
      for (const key of ['moves','rotates','alphas','scrollEvents']) {
        for (const event of line[key] || []) {
          event.startTime += delta;
          event.endTime += delta;
        }
      }
    }
    chart.meta.offset = (chart.meta.offset ?? 0) + delta;
    chart.duration = Math.max(0, chart.duration + delta);
    return chart;
  }
  const api = {inspect, select, parse, labels, packageOffset, maxChartBytes};
  root.PhiChartFormat = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window === 'undefined' ? globalThis : window);
