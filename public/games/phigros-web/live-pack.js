/* Read bounded Phira ZIPs in memory; never extract archive paths to disk. */
(function (root) {
  'use strict';
  const MiB = 1024 * 1024, maxPack = 32 * MiB;
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  const bad = message => { throw new Error(message); };
  const zipError = () => bad('ZIP 谱包损坏或目录结构不受支持');
  function check(signal) {
    if (signal && signal.aborted) throw new DOMException('已取消', 'AbortError');
  }
  async function collect(stream, limit, signal) {
    check(signal);
    if (!stream) bad('无法读取谱包数据流');
    const reader = stream.getReader(), chunks = [];
    const cancel = () => { reader.cancel().catch(() => {}); };
    if (signal) signal.addEventListener('abort', cancel, { once: true });
    let length = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        check(signal);
        if (done) break;
        length += value.length;
        if (length > limit) { cancel(); bad('谱包数据超过大小限制'); }
        chunks.push(value);
      }
    } finally {
      if (signal) signal.removeEventListener('abort', cancel);
      reader.releaseLock();
    }
    if (chunks.length === 1) return chunks[0];
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    return bytes;
  }
  const table = Uint32Array.from({ length: 256 }, (_, x) => {
    for (let i = 0; i < 8; i++) x = (x >>> 1) ^ ((x & 1) ? 0xedb88320 : 0);
    return x;
  });
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = (c >>> 8) ^ table[(c ^ bytes[i]) & 255];
    return (~c) >>> 0;
  }
  function cleanPath(name) {
    const path = name.replace(/\\/g, '/');
    if (/[:\x00-\x1f\x7f]/.test(path) || path.split('/').some(s => !s || s === '..' || s === '.'))
      bad('谱包文件路径无效');
    return path;
  }
  function directory(bytes) {
    const size = bytes.length, view = new DataView(bytes.buffer, bytes.byteOffset, size);
    const u16 = n => view.getUint16(n, true), u32 = n => view.getUint32(n, true);
    let end = size - 22;
    while (end >= Math.max(0, size - 65557) &&
      (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== size)) end--;
    if (end < Math.max(0, size - 65557)) zipError();
    const count = u16(end + 10), start = u32(end + 16);
    if (!count || count > 512 || u16(end + 4) || u16(end + 6) ||
        u16(end + 8) !== count || start + u32(end + 12) !== end) zipError();
    const files = new Map(), names = new Set(), spans = [];
    let p = start, total = 0;
    for (let i = 0; i < count; i++) {
      if (p + 46 > end || u32(p) !== 0x02014b50 || u16(p + 34)) zipError();
      const flags = u16(p + 8), method = u16(p + 10), crc = u32(p + 16);
      const packed = u32(p + 20), unpacked = u32(p + 24), n = u16(p + 28);
      const local = u32(p + 42), next = p + 46 + n + u16(p + 30) + u16(p + 32);
      if (next > end || !n || n > 2048 || local + 30 > start ||
          (flags & ~0x80e) || (method !== 0 && method !== 8)) zipError();
      const rawName = bytes.subarray(p + 46, p + 46 + n);
      const decoded = utf8.decode(rawName), isDir = decoded.endsWith('/');
      const name = cleanPath(isDir ? decoded.slice(0, -1) : decoded);
      if (names.has(name)) bad('谱包包含重复文件名');
      names.add(name);
      if (u32(local) !== 0x04034b50 || u16(local + 6) !== flags ||
          u16(local + 8) !== method || u16(local + 26) !== n) zipError();
      if (!(flags & 8) && (u32(local + 14) !== crc ||
          u32(local + 18) !== packed || u32(local + 22) !== unpacked)) zipError();
      const from = local + 30 + n + u16(local + 28), until = from + packed;
      if (until > start || !rawName.every((b, j) => bytes[local + 30 + j] === b)) zipError();
      if (method === 0 && packed !== unpacked) zipError();
      total += unpacked;
      if (total > 96 * MiB) bad('解压后谱包超过 96 MiB');
      spans.push([local, until]);
      if (!isDir && !name.split('/').some(s => s.startsWith('.') || s === '__MACOSX'))
        files.set(name, { method, crc, packed, unpacked, from, until });
      p = next;
    }
    if (p !== end) zipError();
    spans.sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < spans.length; i++) if (spans[i][0] < spans[i - 1][1]) zipError();
    return files;
  }
  async function take(bytes, entry, cap, signal) {
    check(signal);
    if (!entry.unpacked || entry.unpacked > cap || entry.unpacked > Math.max(entry.packed, 1) * 400)
      bad('谱包成员为空、过大或压缩比异常');
    let out = bytes.subarray(entry.from, entry.until);
    if (entry.method === 8) {
      let inflater;
      try { inflater = new DecompressionStream('deflate-raw'); }
      catch (_) { bad('当前浏览器不支持 ZIP 解压，可下载原包'); }
      out = await collect(new Blob([out]).stream().pipeThrough(inflater), entry.unpacked, signal);
    }
    if (out.length !== entry.unpacked || crc32(out) !== entry.crc) bad('谱包成员大小或 CRC 校验失败');
    return out;
  }
  function manifest(text) {
    const values = Object.create(null);
    for (const line of text.split(/\r?\n/)) {
      const m = /^(chart|music|offset|name|composer|level):\s*(.*?)\s*$/.exec(line);
      if (!m) continue;
      let v = m[2];
      if (v.startsWith('"')) v = JSON.parse(v);
      else if (/^'.*'$/.test(v)) v = v.slice(1, -1).replace(/''/g, "'");
      else v = v.replace(/\s+#.*$/, '');
      if (Object.hasOwn(values, m[1])) bad('info.yml 中存在重复字段');
      values[m[1]] = v;
    }
    return values;
  }
  function audioType(b) {
    const head = String.fromCharCode(...b.subarray(0, 12));
    if (head.startsWith('OggS')) return 'audio/ogg';
    if (head.startsWith('ID3') || b[0] === 255 && (b[1] & 224) === 224) return 'audio/mpeg';
    if (head.startsWith('fLaC')) return 'audio/flac';
    if (head.startsWith('RIFF') && head.slice(8) === 'WAVE') return 'audio/wav';
    if (head.slice(4, 8) === 'ftyp') return 'audio/mp4';
    bad('暂不支持此音频格式');
  }
  async function readResponse(response, signal) {
    check(signal);
    if (!response.ok) bad('谱包下载失败：HTTP ' + response.status);
    if (Number(response.headers.get('content-length')) > maxPack) {
      if (response.body) response.body.cancel().catch(() => {});
      bad('谱包超过 32 MiB');
    }
    const bytes = await collect(response.body, maxPack, signal);
    const files = directory(bytes), names = [...files.keys()];
    const manifests = names.filter(n => /(?:^|\/)info\.ya?ml$/i.test(n));
    if (manifests.length > 1) bad('谱包内有多份 info.yml');
    const info = manifests[0], hints = info
      ? manifest(utf8.decode(await take(bytes, files.get(info), 65536, signal))) : {};
    if (hints.offset && Number(hints.offset) !== 0) bad('暂不支持谱包额外音频偏移');
    function find(key, pattern) {
      const candidates = names.filter(n => pattern.test(n) &&
        !/(?:^|\/)(?:info|metadata|readme|settings|config|tips|license)\./i.test(n));
      if (hints[key]) {
        const rel = cleanPath(hints[key].replace(/^\.([/\\])/, ''));
        const path = info.slice(0, info.lastIndexOf('/') + 1) + rel;
        if (candidates.includes(path)) return files.get(path);
        bad('找不到受支持的 ' + key + ' 文件');
      }
      if (candidates.length !== 1) bad(key + ' 文件缺失或有多个候选');
      return files.get(candidates[0]);
    }
    const source = utf8.decode(await take(bytes, find('chart', /\.(pec|json|txt)$/i), 8 * MiB, signal)).trimStart();
    const format = source.startsWith('{') ? 'json' : 'pec';
    if (format === 'json') {
      const data = JSON.parse(source);
      if (data.META?.RPEVersion != null || (Array.isArray(data.judgeLineList) &&
          data.judgeLineList.some(line => line && Array.isArray(line.eventLayers)))) bad('暂不支持 RPE 谱面，可下载原包');
      if (data.formatVersion !== 3) bad('仅支持 Phigros JSON v3 或 PEC，可下载原包');
    } else if (!/^bp\s/m.test(source)) bad('无法识别 PEC 谱面，可下载原包');
    check(signal);
    const chart = (format === 'pec' ? root.PhiPEC : root.PhiJSON).parse(source, {
      title: hints.name || 'Phira', artist: hints.composer || 'Phira', diff: hints.level || format.toUpperCase()
    });
    if (!chart.lines.some(l => l.notes.length)) bad('谱面没有可演奏音符');
    const sound = await take(bytes, find('music', /\.(ogg|opus|mp3|wav|m4a|flac)$/i), 16 * MiB, signal);
    check(signal);
    return { chart, format, audio: new Blob([sound], { type: audioType(sound) }) };
  }
  root.PhiLivePack = { readResponse };
  if (typeof module === 'object' && module.exports) module.exports = root.PhiLivePack;
})(typeof window === 'undefined' ? globalThis : window);
