// Supabase 转接：优先使用新域名；连接失败时沿用原域名和同一份登录态。
(function (root) {
  'use strict';

  const PRIMARY = 'https://supabase.iodineteam.org';
  const FALLBACK = 'https://supabase.iteamgame.dpdns.org';
  const HEALTH_PATH = '/auth/v1/health';
  const HEALTH_TIMEOUT_MS = 2500;
  const RETRY_AFTER_MS = 30000;
  const HEALTHY_FOR_MS = 60000;
  let active = PRIMARY;
  let checkedUntil = 0;
  let pendingProbe = null;

  function useFallback() {
    active = FALLBACK;
    checkedUntil = Date.now() + RETRY_AFTER_MS;
  }

  async function probe() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
    try {
      const response = await root.fetch(PRIMARY + HEALTH_PATH, {
        method: 'GET', cache: 'no-store', signal: controller.signal
      });
      if (!response.ok || !(response.headers.get('content-type') || '').includes('json')) {
        useFallback();
      } else {
        active = PRIMARY;
        checkedUntil = Date.now() + HEALTHY_FOR_MS;
      }
    } catch (_) {
      useFallback();
    } finally {
      clearTimeout(timeout);
    }
    return active;
  }

  function selectOrigin() {
    if (Date.now() < checkedUntil) return Promise.resolve(active);
    if (!pendingProbe) pendingProbe = probe().finally(() => { pendingProbe = null; });
    return pendingProbe;
  }

  function requestUrl(input) {
    return new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  }

  function atOrigin(input, origin) {
    const url = requestUrl(input);
    url.host = new URL(origin).host;
    return typeof input === 'string' || input instanceof URL ? url.href : new Request(url.href, input);
  }

  function canReplay(input, init) {
    const method = (init && init.method) || (input instanceof Request ? input.method : 'GET');
    return /^(GET|HEAD)$/i.test(method);
  }

  async function routedFetch(input, init) {
    if (requestUrl(input).origin !== PRIMARY) return root.fetch(input, init);
    const origin = await selectOrigin();
    try {
      const response = await root.fetch(atOrigin(input, origin), init);
      if (origin === PRIMARY && response.status >= 500) {
        useFallback();
        if (canReplay(input, init)) return root.fetch(atOrigin(input, FALLBACK), init);
      }
      return response;
    } catch (error) {
      if (origin === PRIMARY) {
        useFallback();
        // 写请求可能已经到达数据库，不自动重放，避免重复留言或存档。
        if (canReplay(input, init)) return root.fetch(atOrigin(input, FALLBACK), init);
      }
      throw error;
    }
  }

  root.SupabaseRoute = Object.freeze({
    primary: PRIMARY,
    fallback: FALLBACK,
    get activeOrigin() { return active; },
    createClient(library, key) {
       if (!library || typeof library.createClient !== 'function') {
         throw new Error('Supabase JS SDK failed to load. Check the local vendor bundle.');
       }
      return library.createClient(PRIMARY, key, { global: { fetch: routedFetch } });
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
