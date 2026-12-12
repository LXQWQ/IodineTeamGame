/* Offline boot for this game only. Change VERSION when the manifest changes. */
'use strict';
const VERSION = 'v1';
const SHELL = 'phi-web-shell-' + VERSION, ASSETS = 'phi-web-assets-' + VERSION;
const base = new URL(self.registration.scope);
const abs = path => new URL(path, base).href;
const shell = new Set([
  './', 'style.css', 'engine.js', 'phira-judge.js', 'audio.js', 'charts.js', 'render.js',
  'phira-render.js', 'pec.js', 'phi-json.js', 'rpe.js', 'chart-format.js', 'community.js',
  'phira-folder.js', 'live-pack.js', 'live-routes.js', 'chart-cache.js', 'app.js',
].map(abs));
const skin = 'skins/phira-0.8.3/';
const assets = new Set([
  ...['background.jpg','phigros.ttf','back.png','retry.png','resume.png','click.ogg','drag.ogg','flick.ogg'].map(s => skin+s),
  ...['click','click_mh','drag','drag_mh','flick','flick_mh','hold','hold_mh','hit_fx'].map(s => skin+'respack/'+s+'.png'),
  ...['A','B','C','F','FC','phi','S','V'].map(s => skin+'rank/'+s+'.png'),
  ...['cover.png','music.ogg','ez.json','hd.json','in.json'].map(s => 'tracks/glaciaxion/'+s),
].map(abs));
function acceptable(url, response) {
  if (response.status !== 200 || response.redirected ||
      /(?:no-store|private)/i.test(response.headers.get('cache-control') || '') ||
      response.headers.get('vary')?.includes('*')) return false;
  const type = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (url === base.href) return type === 'text/html';
  if (url.endsWith('.js')) return /^(?:text|application)\/(?:javascript|ecmascript)$/.test(type);
  if (url.endsWith('.css')) return type === 'text/css';
  if (url.endsWith('.json')) return type === 'application/json';
  if (url.endsWith('.png') || url.endsWith('.jpg')) return type.startsWith('image/');
  return type.startsWith('audio/') || type.startsWith('font/') ||
    ['application/octet-stream','application/ogg','application/x-font-ttf'].includes(type);
}
function publicRequest(url) {
  return new Request(url, {mode:'same-origin',credentials:'omit',cache:'no-cache',redirect:'error'});
}
self.addEventListener('install', event => event.waitUntil((async () => {
  const entries = await Promise.all([...shell].map(async url => {
    const res = await fetch(publicRequest(url));
    if (!acceptable(url,res)) throw new Error('Uncacheable game shell: '+url);
    return [url,res];
  }));
  const cache = await caches.open(SHELL);
  await Promise.all(entries.map(([url,res]) => cache.put(url,res)));
})()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  const names = await caches.keys();
  await Promise.all(names.filter(n => /^phi-web-(?:shell|assets)-v\d+$/.test(n) && n !== SHELL && n !== ASSETS)
    .map(n => caches.delete(n)));
  await self.clients.claim();
})()));
async function serve(key, name) {
  const cache = await caches.open(name);
  const cached = await cache.match(key);
  // Skin URLs include the pack version. Code, HTML and built-in charts do not.
  if (cached && name === ASSETS && key.startsWith(abs(skin))) return cached;
  let response;
  try {
    response = await fetch(publicRequest(key));
  } catch (error) {
    if (cached) return cached;
    throw error;
  }
  if (acceptable(key,response)) {
    try { await cache.put(key,response.clone()); } catch (_) { /* Quota must not block online play. */ }
  } else if (cached && response.status >= 500) return cached;
  return response;
}
self.addEventListener('fetch', event => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== base.origin ||
      req.headers.has('range') || req.headers.has('authorization') || req.cache === 'no-store') return;
  let key = url.href;
  // Only the actual game entry receives an offline navigation fallback, never another page or API.
  if (req.mode === 'navigate' && (url.pathname === base.pathname || url.pathname === new URL('index.html',base).pathname)) {
    if (url.search) return;
    key = base.href;
  }
  if (shell.has(key)) event.respondWith(serve(key,SHELL));
  else if (assets.has(key)) event.respondWith(serve(key,ASSETS));
});
