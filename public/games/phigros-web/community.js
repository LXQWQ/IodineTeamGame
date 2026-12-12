/* Phigros Web: paged, same-origin community catalog. */
(function (root) {
  'use strict';
  const base = './community/';
  function check(test, message) { if (!test) throw new Error(message); }
  function path(value) {
    check(typeof value === 'string' && value.length < 512 &&
      value.split('/').every(s => /^[a-zA-Z\d_-][a-zA-Z\d._-]*$/.test(s)), '无效的曲库资源路径');
    return base + value;
  }
  async function request(name, signal) {
    const url = path(name);
    const res = await fetch(url, {signal, mode:'same-origin', redirect:'error'});
    check(res.ok, '资源读取失败（HTTP ' + res.status + '）：' + name);
    return res;
  }
  async function index(signal) {
    const data = await (await request('index.json', signal)).json();
    check(data.version === 1 && Array.isArray(data.pages) && Number.isSafeInteger(data.total) && data.total >= 0, '无法识别社区目录');
    let count = 0;
    for (const p of data.pages) {
      path(p.path);
      check(Number.isSafeInteger(p.count) && p.count > 0, '目录页数量错误');
      count += p.count;
    }
    check(count === data.total, '目录与曲目数不一致');
    return data;
  }
  async function page(entry, signal) {
    const data = await (await request(entry.path, signal)).json();
    check(data.version === 1 && Array.isArray(data.tracks) && data.tracks.length === entry.count, '曲库分页数据不完整');
    const ids = new Set();
    for (const t of data.tracks) {
      const id = String(t.id);
      check((typeof t.id === 'string' || Number.isSafeInteger(t.id)) && /^[\w.-]{1,160}$/.test(id) &&
        !ids.has(id) && typeof t.title === 'string' && ['pec','json','rpe'].includes(t.format) &&
        (t.offset === undefined || Number.isFinite(t.offset)), '无效的社区谱面记录');
      ids.add(id);
    }
    return data.tracks;
  }
  async function readAsset(asset, limit, signal, onProgress) {
    check(asset && Number.isSafeInteger(asset.bytes) && asset.bytes > 0 && asset.bytes <= limit &&
      Array.isArray(asset.parts) && asset.parts.length > 0 && asset.parts.length <= 1024, '资源大小或分片数量不受支持');
    let size = 0;
    for (const part of asset.parts) {
      path(part.path);
      check(Number.isSafeInteger(part.bytes) && part.bytes > 0 && /^[a-f0-9]{64}$/.test(part.sha256), '无效的分片信息');
      size += part.bytes;
    }
    check(size === asset.bytes, '分片与资源总长不一致');
    check(root.crypto && root.crypto.subtle, '分片校验需要 HTTPS 或 localhost');
    const chunks = [];
    for (const [i,part] of asset.parts.entries()) {
      if (signal && signal.aborted) throw new DOMException('已取消', 'AbortError');
      if (onProgress) onProgress(i+1,asset.parts.length);
      const res = await request(part.path,signal);
      const reader = res.body.getReader();
      const bytes = new Uint8Array(part.bytes);
      let at = 0;
      try {
        while (true) {
          const step = await reader.read();
          if (step.done) break;
          check(at + step.value.byteLength <= bytes.length, '分片长度不符：' + part.path);
          bytes.set(step.value,at); at += step.value.byteLength;
        }
      } catch (err) {
        try { await reader.cancel(); } catch (_) { /* already aborted */ }
        throw err;
      } finally { reader.releaseLock(); }
      check(at === bytes.length, '分片长度不符：' + part.path);
      const digest = await root.crypto.subtle.digest('SHA-256', bytes);
      const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('');
      check(hex === part.sha256, '分片校验失败：' + part.path);
      chunks.push(bytes);
    }
    return new Blob(chunks,{type:asset.mime});
  }
  const api = {index,page,readAsset};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PhiCommunity = api;
})(typeof window === 'undefined' ? globalThis : window);
