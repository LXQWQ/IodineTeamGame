'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const scope = 'https://example.org/games/phigros-web/';
const dir = path.resolve(__dirname,'../public/games/phigros-web');
const source = fs.readFileSync(path.join(dir,'sw.js'),'utf8');
const url = p => new URL(p,scope).href;
function env() {
  const events = {}, store = new Map(), calls = [];
  let stamp = 'old', online = true, override;
  const caches = {
    keys:async () => [...store.keys()], delete:async n => store.delete(n),
    async open(n) {
      if (!store.has(n)) store.set(n,new Map());
      const map = store.get(n);
      return {match:async k => map.get(k)?.clone(),put:async (k,r) => map.set(k,r)};
    },
  };
  const self = {registration:{scope},clients:{claim:async()=>{}},addEventListener:(k,v)=>events[k]=v};
  async function fetch(req) {
    calls.push(req);
    assert.equal(req.credentials,'omit'); assert.equal(req.cache,'no-cache');
    if (!online) throw new TypeError('network offline');
    if (override) return override(req);
    const ext = path.extname(new URL(req.url).pathname);
    const mime = {'':'text/html','.css':'text/css','.js':'text/javascript','.png':'image/png','.ogg':'audio/ogg'}[ext];
    return new Response(stamp,{headers:{'content-type':mime}});
  }
  vm.runInNewContext(source,{self,caches,URL,Request,Response,fetch});
  function lifecycle(name) { let promise; events[name]({waitUntil:p=>promise=p});return promise; }
  function request(p,opts={}) {
    const request={url:url(p),method:'GET',mode:'same-origin',headers:new Headers(), ...opts};
    let response; events.fetch({request,respondWith:p=>response=p});return response;
  }
  return {calls,store,caches,lifecycle,request,stamp:s=>stamp=s,online:b=>online=b,override:f=>override=f};
}
test('boot shell covers every local entry script and stylesheet; page and scripts run network-first',async()=>{
  const e=env(); await e.lifecycle('install'); await e.lifecycle('activate');
  const shell=e.store.get('phi-web-shell-v1');
  const src=fs.readFileSync(path.join(dir,'index.html'),'utf8');
  for(const [,p] of src.matchAll(/<(?:script[^>]+src|link[^>]+href)="(\.\/[^"]+\.(?:js|css))"/g)) assert.ok(shell.has(url(p)),p);
  assert.ok(shell.has(url('chart-cache.js')));
  assert.equal(e.store.has('phi-web-assets-v1'),false);
  e.stamp('updated');
  assert.equal(await (await e.request('app.js')).text(),'updated');
  e.online(false);
  assert.equal(await (await e.request('app.js')).text(),'updated');
  for(const entry of ['./','index.html']) assert.equal(await (await e.request(entry,{mode:'navigate'})).text(),'old');
});
test('install rejects a bogus script response instead of caching an incomplete shell',async()=>{
  const e=env(); e.override(()=>new Response('login',{headers:{'content-type':'text/html'}}));
  await assert.rejects(e.lifecycle('install'),/Uncacheable/); assert.equal(e.store.size,0);
});
test('skin assets are fetched on demand, survive offline, and can be cleared without losing the shell',async()=>{
  const e=env(); await e.lifecycle('install'); const key='skins/phira-0.8.3/respack/hold.png';
  assert.equal(await (await e.request(key)).text(),'old');
  e.online(false); assert.equal(await (await e.request(key)).text(),'old');
  await e.caches.delete('phi-web-assets-v1');
  await assert.rejects(e.request(key),/offline/);
  assert.equal(await (await e.request('./',{mode:'navigate'})).text(),'old');
});
test('APIs, credentials, ranges, unrelated navigation and writes bypass the SW',()=>{
  const e=env();
  for(const [p,opts] of [
    ['https://phicom.iodineteam.org/api/phira/charts'],['/api/phira/charts/5/file'],['/app.js'],
    ['user.png'],['skins/phira-0.8.3/not-on-list.png'],['sw.js'],['./?token=abc',{mode:'navigate'}],
    ['app.js?token=abc'],['app.js',{headers:new Headers({Authorization:'test'})}],
    ['tracks/glaciaxion/music.ogg',{headers:new Headers({Range:'bytes=0-99'})}],
    ['app.js',{method:'POST'}],['app.js',{cache:'no-store'}],
  ]) assert.equal(e.request(p,opts),undefined,p);
  assert.equal(e.calls.length,0);
});
test('old game caches are removed without touching other caches',async()=>{
  const e=env(); const keep=['app-wide','phi-web-assets-v1','phi-web-shell-v1','phi-web-charts-v0'];
  for (const n of [...keep,'phi-web-shell-v0','phi-web-assets-v0']) await e.caches.open(n);
  await e.lifecycle('activate'); assert.deepEqual([...e.store.keys()],keep);
});
test('bad types, failed and private responses never replace a saved script',async()=>{
  const e=env(); await e.lifecycle('install');
  for(const [status,headers] of [[404,{}],[200,{'content-type':'text/html'}],[200,{'content-type':'text/javascript','cache-control':'private'}]]) {
    e.override(()=>new Response('bad',{status,headers})); await e.request('app.js');
    e.online(false); assert.equal(await (await e.request('app.js')).text(),'old'); e.online(true);
  }
});
