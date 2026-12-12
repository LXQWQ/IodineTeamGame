/* Exercise the actual menu's event handlers without a browser or network. */
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const dir = path.join(__dirname, '../../public/games/phigros-web');
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
const script = fs.readFileSync(path.join(dir, 'app.js'), 'utf8');
const settle = () => new Promise(resolve => setImmediate(resolve));

function element(tag) {
  return {
    tag, children:[], dataset:{}, handlers:{}, style:{setProperty(){}},
    classList:{add(){},remove(){}}, setAttribute(){},
    addEventListener(type, fn) { this.handlers[type] = fn; },
    fire(type) { this.handlers[type].call(this, {preventDefault(){}}); },
    append(...nodes) { for (const node of nodes) this.children.push(...(node.tag === 'fragment' ? node.children : [node])); },
    appendChild(node) { this.append(node); }, replaceChildren() { this.children = []; },
  };
}
function setup(fetch, readResponse) {
  const nodes = Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(m => [m[1],element('div')]));
  const document = {
    documentElement:element('html'), readyState:'complete', hidden:false,
    createElement:element, createDocumentFragment:() => element('fragment'),
    addEventListener(){}, querySelectorAll:() => [], querySelector:s => nodes[s.slice(1)],
  };
  const window = {
    addEventListener(){}, PhiAudio:{engine:{mute(){}, ensure:() => true, stop(){}, startFileTrack:async () => 10}},
    PhiEngine:{Chart:class {}}, PhiRender:{Render:class {particles=[]; rings=[]; resize(){} drawBg(){}}},
    PhiLivePack:{readResponse},
  };
  vm.runInNewContext(script, {window,document,performance,location:{hostname:'localhost',search:'?test'},
    fetch,URLSearchParams,AbortController,requestAnimationFrame:() => 1,cancelAnimationFrame(){}});
  return {window,nodes,open() { nodes.liveLibrary.open = true; nodes.liveLibrary.fire('toggle'); }};
}
const track = {id:5,title:'示例',artist:'Artist',charter:'Charter',level:'IN',difficulty:12};
const page = (tracks,hasMore) => ({ok:true,json:async () => ({tracks,hasMore})});

test('catalog loads on open; search is encoded; pagination retains query; package only on play', async () => {
  const calls = [];
  const {window,nodes,open} = setup(async url => {
    calls.push(url);
    return url.endsWith('/file') ? {ok:true} : page([track],!url.includes('page=2'));
  }, async () => ({chart:{meta:{bpm:131}},audio:new Blob(['audio'])}));
  assert.equal(calls.length,0);
  open(); await settle();
  nodes.liveQuery.value = 'A&B';
  nodes.liveSearch.fire('submit'); await settle();
  nodes.liveNext.fire('click'); await settle();
  assert.deepEqual(calls,['/api/phira/charts?page=1','/api/phira/charts?page=1&q=A%26B','/api/phira/charts?page=2&q=A%26B']);
  assert.equal(nodes.liveNext.disabled,true);
  assert.equal(nodes.livePrev.disabled,false);
  const [play,download] = nodes.liveTracks.children[0].children;
  assert.equal(download.href,'/api/phira/charts/5/file');
  play.fire('click'); await settle();
  assert.equal(calls.at(-1),download.href);
  assert.equal(window.__phi.S.state,'playing');
  assert.equal(window.__phi.S.meta.bpm,131);
});

test('failed catalog can be retried; an unsupported pack returns to menu with original download', async () => {
  let first = true;
  const {window,nodes,open} = setup(async url => {
    if (first) { first = false; return {ok:false,status:503}; }
    return url.endsWith('/file') ? {ok:true} : page([track],false);
  }, async () => { throw new Error('RPE'); });
  open(); await settle();
  assert.match(nodes.liveStatus.textContent,/503/);
  nodes.liveRetry.fire('click'); await settle();
  nodes.liveTracks.children[0].children[0].fire('click'); await settle();
  assert.equal(window.__phi.S.state,'menu');
  assert.match(nodes.liveStatus.textContent,/RPE/);
  assert.equal(nodes.liveTracks.children[0].children[1].download,'phira-5.zip');
});

test('quit aborts a pending package; late decode does not start playback', async () => {
  let finish, signal;
  const {window,nodes,open} = setup(async url => url.endsWith('/file') ? {ok:true} : page([track],false),
    (_response,s) => { signal = s; return new Promise(resolve => { finish = resolve; }); });
  open(); await settle();
  nodes.liveTracks.children[0].children[0].fire('click'); await settle();
  assert.equal(window.__phi.S.state,'loading');
  nodes.btnQuit.fire('click');
  assert.equal(signal.aborted,true);
  finish({chart:{meta:{bpm:120}},audio:new Blob()}); await settle();
  assert.equal(window.__phi.S.state,'menu');
});
