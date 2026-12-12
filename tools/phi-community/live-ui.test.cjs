/* Exercise the actual menu's event handlers without a browser or network. */
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const dir = path.join(__dirname, '../../public/games/phigros-web');
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
const script = fs.readFileSync(path.join(dir, 'app.js'), 'utf8');
const routes = fs.readFileSync(path.join(dir, 'live-routes.js'), 'utf8');
const settle = () => new Promise(resolve => setImmediate(resolve));

function element(tag) {
  return {
    tag, children:[], dataset:{}, handlers:{}, style:{setProperty(){}},
    classList:{add(){},remove(){}}, setAttribute(){}, removeAttribute(name){ delete this[name]; },
    addEventListener(type, fn) { this.handlers[type] = fn; },
    fire(type) { this.handlers[type].call(this, {preventDefault(){}}); },
    append(...nodes) { for (const node of nodes) this.children.push(...(node.tag === 'fragment' ? node.children : [node])); },
    appendChild(node) { this.append(node); }, replaceChildren() { this.children = []; },
  };
}
function setup(fetch, readResponse, extra = {}) {
  const nodes = Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(m => [m[1],element('div')]));
  const document = {
    documentElement:element('html'), readyState:'complete', hidden:false,
    createElement:element, createDocumentFragment:() => element('fragment'),
    body:element('body'), addEventListener(){}, querySelectorAll:() => [], querySelector:s => nodes[s.slice(1)],
  };
  const window = {
    addEventListener(){}, PhiAudio:{engine:{mute(){}, ensure:() => true, stop(){}, startFileTrack:async () => 10}},
    PhiEngine:{Chart:class {}}, PhiRender:{Render:class {particles=[]; rings=[]; resize(){} drawBg(){}}},
    PhiLivePack:{readResponse},
  };
  const context = vm.createContext({window,document,performance,location:{hostname:'localhost',search:'?test'},
    fetch,URL,URLSearchParams,AbortController,Response,Blob,DOMException,setTimeout,clearTimeout,requestAnimationFrame:() => 1,cancelAnimationFrame(){},...extra});
  vm.runInContext(routes, context);
  vm.runInContext(script, context);
  return {window,nodes,document,open() { nodes.liveLibrary.open = true; nodes.liveLibrary.fire('toggle'); }};
}
const api = 'https://api.phira.cn/chart';
const mirrors = ['https://phicom.iodineteam.org','https://phicom.iteamgame.dpdns.org',''];
const track = {id:5,name:'示例',composer:'Artist',charter:'Charter',level:'IN',difficulty:12,
  reviewed:true,hidden:false,file:'https://phira.5wyxi.com/demo.zip'};
const raw = (url = track.file) => Object.defineProperty(new Response(Uint8Array.of(80,75,3,4,42)), 'url', {value:url});
const page = (tracks,hasMore) => Response.json({results:tracks,count:hasMore ? 31 : 3});
const ordinary = url => url === track.file ? raw() : url === api+'/5' ? Response.json(track) : page([track],false);

test('only the public HTTP game entry upgrades once, retaining path, search and fragment', () => {
  const inline = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  for (const origin of ['http://iodineteam.org','https://iodineteam.org','http://localhost:8787']) {
    const calls = [];
    vm.runInNewContext(inline,{location:{origin,pathname:'/games/phigros-web/',search:'?q=43042',hash:'#live',replace:u=>calls.push(u)}});
    assert.deepEqual(calls, origin === 'http://iodineteam.org' ? ['https://iodineteam.org/games/phigros-web/?q=43042#live'] : []);
  }
});

test('Cherry Pop on iodineteam.org: CDN CORS failure falls back to same-origin before custom hosts', async () => {
  const site = {origin:'https://iodineteam.org',hostname:'iodineteam.org',search:''};
  const file = '/api/phira/charts/43042/file';
  for (const sameOriginAvailable of [true,false]) {
    const calls = [];
    const {window} = setup(async url => {
      calls.push(url);
      if (url === api+'/43042') return Response.json({...track,id:43042});
      if (url === track.file) throw new TypeError('CDN CORS');
      if (url === file && !sameOriginAvailable) return new Response(null,{status:503});
      return raw();
    }, null, {location:site});
    const blob = await window.PhiRoutes.file(43042,new AbortController().signal);
    assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())],[80,75,3,4,42]);
    assert.deepEqual(calls,[api+'/43042',track.file,file,...(sameOriginAvailable ? [] : [mirrors[0]+file])]);
  }
});

test('catalog loads on open; search is encoded; pagination retains query; package only on play', async () => {
  const calls = [];
  const {window,nodes,open} = setup(async url => {
    calls.push(url);
    return url.includes('?') ? page([track,{...track,id:6,hidden:true}],!url.includes('page=2')) : ordinary(url);
  }, async () => ({chart:{meta:{bpm:131}},audio:new Blob(['audio'])}));
  assert.equal(calls.length,0);
  open(); await settle();
  nodes.liveQuery.value = 'A&B';
  nodes.liveSearch.fire('submit'); await settle();
  nodes.liveNext.fire('click'); await settle();
  assert.deepEqual(calls,[api+'?order=id&page=1',api+'?order=id&page=1&search=A%26B',api+'?order=id&page=2&search=A%26B']);
  assert.equal(nodes.liveTracks.children.length,1);
  assert.equal(nodes.liveNext.disabled,true);
  assert.equal(nodes.livePrev.disabled,false);
  const [play,download] = nodes.liveTracks.children[0].children;
  assert.equal(download.href,'/api/phira/charts/5/file');
  play.fire('click'); await settle();
  assert.deepEqual(calls.slice(-2),[api+'/5',track.file]);
  assert.equal(window.__phi.S.state,'playing');
  assert.equal(window.__phi.S.meta.bpm,131);
});

test('cached library plays an existing ZIP without network and removes only the selected chart', async () => {
  const {window,nodes} = setup(async () => { throw Error('network not expected'); },
    async r => { assert.deepEqual([...new Uint8Array(await r.arrayBuffer())],[80,75,3,4,42]);return {chart:{meta:{bpm:120}},audio:new Blob(['music'])}; });
  const row = {id:5,title:'离线曲',level:'IN',size:5,savedAt:1}, data = new Map([[5,row]]);
  let fetchCount=0;
  window.PhiRoutes.file = () => {fetchCount++;throw Error('unexpected fetch')};
  window.PhiCache = {list:async()=>[...data.values()],pack:async id=>id===5?raw().blob():null,remove:async id=>data.delete(id)};
  nodes.cachedLibrary.open=true;nodes.cachedLibrary.fire('toggle');await settle();
  const [play,remove]=nodes.cachedTracks.children[0].children;
  play.fire('click');
  for (let i=0; i<100 && window.__phi.S.state==='loading'; i++) await settle();
  assert.equal(window.__phi.S.state,'playing');assert.equal(fetchCount,0);
  remove.fire('click');await settle();assert.equal(nodes.cachedTracks.children.length,0);
});

test('a full browser cache does not prevent live playback', async () => {
  const {window,nodes,open} = setup(ordinary,async()=>({chart:{meta:{bpm:120}},audio:new Blob(['music'])}));
  let saves=0;
  window.PhiCache = {pack:async()=>null,save:async()=>{saves++;throw new DOMException('full','QuotaExceededError')}};
  open();await settle();nodes.liveTracks.children[0].children[0].fire('click');await settle();
  assert.equal(saves,1);assert.equal(window.__phi.S.state,'playing');
  assert.match(nodes.cacheNotice.textContent,/空间不足/);
});

test('failed catalog can be retried; an unsupported pack returns to menu with original download', async () => {
  let offline = true;
  const {window,nodes,open} = setup(async url => {
    if (offline) return new Response(null,{status:503});
    return ordinary(url);
  }, async () => { throw new Error('RPE'); });
  open(); await settle();
  assert.match(nodes.liveStatus.textContent,/503/);
  offline = false;
  nodes.liveRetry.fire('click'); await settle();
  nodes.liveTracks.children[0].children[0].fire('click'); await settle();
  assert.equal(window.__phi.S.state,'menu');
  assert.match(nodes.liveStatus.textContent,/RPE/);
  assert.equal(nodes.liveTracks.children[0].children[1].download,'phira-5.zip');
});

test('quit aborts a pending package; late decode does not start playback', async () => {
  let finish, signal;
  const {window,nodes,open} = setup(async url => ordinary(url),
    (_response,s) => { signal = s; return new Promise(resolve => { finish = resolve; }); });
  open(); await settle();
  nodes.liveTracks.children[0].children[0].fire('click'); await settle();
  assert.equal(window.__phi.S.state,'loading');
  nodes.btnQuit.fire('click');
  assert.equal(signal.aborted,true);
  finish({chart:{meta:{bpm:120}},audio:new Blob()}); await settle();
  assert.equal(window.__phi.S.state,'menu');
});

test('catalog and package cycle through both Workers before same-origin; credentials omitted', async () => {
  const calls = [];
  const {window} = setup(async (url, opts) => {
    calls.push(url);
    assert.equal(opts.credentials,'omit'); assert.equal(opts.redirect,url === track.file ? 'follow' : 'error');
    if (url === api+'/5') return Response.json(track);
    if (url === track.file || url.startsWith(api)) throw new TypeError('network');
    if (!url.startsWith('/')) return new Response(null,{status:502});
    return url.endsWith('/file') ? raw() : Response.json({page:1,total:0,hasMore:false,tracks:[]});
  });
  const signal = new AbortController().signal;
  assert.equal((await window.PhiRoutes.catalog(1,'',signal)).page,1);
  assert.equal((await window.PhiRoutes.file(5,signal)).size,5);
  assert.deepEqual(calls,[api+'?order=id&page=1', ...mirrors.map(x=>x+'/api/phira/charts?page=1'),
    api+'/5',track.file,...mirrors.map(x=>x+'/api/phira/charts/5/file')]);
});

test('policy errors, withheld charts, unsafe URLs and user abort do not try another route', async () => {
  for (const fixture of [401,403,404,429,{...track,hidden:true},{...track,reviewed:false},{...track,id:9},
    {...track,file:'https://example.com/chart'}, {...track,file:'https://user@api.phira.cn/file'}]) {
    let calls = 0;
    const {window} = setup(async () => { calls++; return typeof fixture === 'number' ? new Response(null,{status:fixture}) : Response.json(fixture); });
    await assert.rejects(window.PhiRoutes.file(5,new AbortController().signal));
    assert.equal(calls,1);
  }
  const ctrl = new AbortController(); let calls = 0;
  const {window} = setup(async () => { calls++; ctrl.abort(); throw new TypeError('cancelled'); });
  await assert.rejects(window.PhiRoutes.catalog(1,'',ctrl.signal), {name:'AbortError'});
  assert.equal(calls,1);
});

test('file progress counts received ZIP bytes, never metadata, and only reports a usable total', async () => {
  for (const [headers,total] of [[{'Content-Length':'6'},6],[{},null],[{'Content-Length':'2','Content-Encoding':'gzip'},null]]) {
    const calls = [];
    const {window} = setup(async url => {
      if (url !== track.file) return Response.json(track);
      const body=new ReadableStream({start(c){c.enqueue(Uint8Array.of(80,75));c.enqueue(Uint8Array.of(3,4,1,2));c.close();}});
      return Object.defineProperty(new Response(body,{headers}),'url',{value:url});
    });
    assert.equal((await window.PhiRoutes.file(5,new AbortController().signal,(...p)=>calls.push(p))).size,6);
    assert.deepEqual(calls,[[0,null],[0,total],[2,total],[6,total]]);
  }
});

test('a broken stream resets byte progress before reading another route', async () => {
  const calls = [];
  const {window} = setup(async url => {
    if (url === api+'/5') return Response.json(track);
    if (url === track.file) {
      const body = new ReadableStream({start(c){c.enqueue(Uint8Array.of(80,75));},pull(c){c.error(new TypeError('interrupted'));}});
      return Object.defineProperty(new Response(body,{headers:{'Content-Length':'6'}}),'url',{value:url});
    }
    return new Response(Uint8Array.of(80,75,3,4,5),{headers:{'X-Phira-Package-Bytes':'5'}});
  });
  const result=await window.PhiRoutes.file(5,new AbortController().signal,(...p)=>calls.push(p));
  assert.equal(result.size,5);
  assert.deepEqual(calls,[[0,null],[0,6],[2,6],[0,null],[0,5],[5,5]]);
});

test('recheck the final direct download URL before reading bytes', async () => {
  for (const final of ['https://phicom.iodineteam.org/not-a-cdn','http://phira.5wyxi.com/file','https://example.org/file']) {
    const calls = [];
    const {window} = setup(async url => { calls.push(url); return url === track.file ? raw(final) : Response.json(track); });
    await assert.rejects(window.PhiRoutes.file(5,new AbortController().signal), /无效的谱包地址/);
    assert.deepEqual(calls,[api+'/5',track.file]);
  }
});

test('download original uses fallback bytes, preserves filename and releases the object URL', async () => {
  const calls = [];
  let saved, name, href, revoked;
  class DownloadURL extends URL {
    static createObjectURL(blob) { saved = blob; return 'blob:test'; }
    static revokeObjectURL(url) { revoked = url; }
  }
  const {document,nodes,open} = setup(async url => {
    calls.push(url);
    if (url === track.file) throw new TypeError('CORS');
    return url.endsWith('/file') ? raw() : ordinary(url);
  }, null, {URL:DownloadURL,setTimeout:(fn,ms) => ms === 30000 ? setImmediate(fn) : setTimeout(fn,ms)});
  open(); await settle();
  document.createElement = tag => ({...element(tag),click(){ name = this.download; href = this.href; },remove(){}});
  nodes.liveTracks.children[0].children[1].fire('click');
  await settle(); await settle();
  assert.equal(calls.at(-1),mirrors[0]+'/api/phira/charts/5/file');
  assert.equal(name,'phira-5.zip'); assert.equal(href,'blob:test'); assert.equal(revoked,href);
  assert.deepEqual([...new Uint8Array(await saved.arrayBuffer())],[80,75,3,4,42]);
});
