/* Anonymous Phira transport. Keep the game's connect-src in sync with these hosts. */
(function () {
  'use strict';
  const API = 'https://api.phira.cn/chart';
  const mirrors = ['https://phicom.iodineteam.org', 'https://phicom.iteamgame.dpdns.org'];
  const routes = location.origin === 'https://iodineteam.org'
    ? [null, '', ...mirrors] : [null, ...mirrors, ''];
  const cdns = ['api.phira.cn', 'phira.5wyxi.com', 'phira-cdn.5wyxi.com'];
  const path = '/api/phira/charts';
  const MiB = 1024 * 1024;
  const visible = row => row?.reviewed === true && row.hidden === false;
  const validId = id => Number.isSafeInteger(id) && id > 0 && id < 1e10;
  class Offline extends Error {}

  function packageURL(value) {
    let url;
    try { url = new URL(value); } catch (_) { throw new Error('无效的谱包地址'); }
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !cdns.includes(url.hostname)) throw new Error('无效的谱包地址');
    return url.href;
  }
  async function get(url, signal, zip = false, directZip = false, onProgress) {
    const limit = (zip ? 20 : 1) * MiB;
    const ctrl = new AbortController();
    const abort = () => ctrl.abort();
    if (signal.aborted) throw new DOMException('已取消', 'AbortError');
    signal.addEventListener('abort', abort, {once:true});
    let timer = setTimeout(abort, 8000);
    try {
      const r = await fetch(url, {signal:ctrl.signal, credentials:'omit', redirect:directZip ? 'follow' : 'error', referrerPolicy:'no-referrer'});
      if (directZip) {
        try { packageURL(r.url); } catch (err) { ctrl.abort(); throw err; }
      }
      if (r.status !== 200) {
        ctrl.abort();
        const message = 'Phira 请求失败（HTTP ' + r.status + '）';
        if (r.status >= 500) throw new Offline(message);
        throw new Error(message);
      }
      clearTimeout(timer);
      timer = setTimeout(abort, zip ? 90000 : 8000);
      if (!r.body) throw new Offline('Phira 返回空响应');
      const oversized = () => { ctrl.abort(); throw new Error('Phira 响应超过大小限制'); };
      if (Number(r.headers.get('content-length')) > limit) oversized();
      const encoding = r.headers.get('content-encoding');
      const rawLength = (!directZip && r.headers.get('x-phira-package-bytes')) || r.headers.get('content-length');
      let total = (!encoding || encoding.toLowerCase() === 'identity') && /^[1-9]\d*$/.test(rawLength)
        && Number(rawLength) <= limit ? Number(rawLength) : null;
      const reader = r.body.getReader(), chunks = [];
      let size = 0;
      if (!signal.aborted) onProgress?.(0, total);
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        if ((size += value.byteLength) > limit) oversized();
        chunks.push(value);
        if (total !== null && size > total) total = null;
        if (!signal.aborted) onProgress?.(size, total);
      }
      const data = new Blob(chunks, {type:zip ? 'application/zip' : 'application/json'});
      if (!zip) return JSON.parse(await data.text());
      const signature = new Uint8Array(await data.slice(0,4).arrayBuffer());
      if (signature.join(',') !== '80,75,3,4') throw new Error('Phira 返回的不是 ZIP 谱包');
      return data;
    } catch (err) {
      if (signal.aborted) throw new DOMException('已取消', 'AbortError');
      if (err.name === 'AbortError' || err.name === 'TypeError') throw new Offline('Phira 网络连接失败或超时');
      throw err;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    }
  }
  async function via(signal, request) {
    let lastError;
    for (const origin of routes) {
      try { return await request(origin); }
      catch (err) {
        if (signal.aborted || !(err instanceof Offline)) throw err;
        lastError = err;
      }
    }
    throw lastError;
  }
  async function catalog(page, query, signal) {
    if (!Number.isInteger(page) || page < 1 || page > 99999 || query.length > 100 || /[\x00-\x1f\x7f]/.test(query)) {
      throw new Error('无效的曲库查询');
    }
    return via(signal, async origin => {
      const direct = origin === null;
      const p = new URLSearchParams(direct ? {order:'id',page:String(page)} : {page:String(page)});
      if (query) p.set(direct ? 'search' : 'q', query);
      const data = await get((direct ? API : origin + path) + '?' + p, signal);
      if (!direct) return data;
      if (!Number.isSafeInteger(data?.count) || data.count < 0 || !Array.isArray(data.results)) throw new Error('曲库返回了无效的目录');
      const tracks = data.results.filter(row => visible(row) && validId(row.id)).map(row => ({
        id:row.id, title:row.name, artist:row.composer, charter:row.charter, level:row.level, difficulty:row.difficulty,
      }));
      return {page, total:data.count, hasMore:page * 30 < data.count, tracks};
    });
  }
  function filePath(id) {
    if (!validId(id)) throw new Error('无效的谱面编号');
    return path + '/' + id + '/file';
  }
  async function file(id, signal, onProgress) {
    const resource = filePath(id);
    return via(signal, async origin => {
      if (!signal.aborted) onProgress?.(0, null);
      if (origin !== null) return get(origin + resource, signal, true, false, onProgress);
      const row = await get(API + '/' + id, signal);
      if (row?.id !== id || !visible(row)) throw new Error('该谱面未公开');
      return get(packageURL(row.file), signal, true, true, onProgress);
    });
  }
  window.PhiRoutes = {catalog,file,filePath};
})();
