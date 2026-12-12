import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../phicom-worker/index.mjs';
import { readFileSync } from 'node:fs';

const site = 'https://iteamgame.dpdns.org';
const domains = ['phicom.iodineteam.org', 'phicom.iteamgame.dpdns.org'];
const path = '/api/phira/charts';
const req = (domain, suffix = '', headers = {Origin:site}, method = 'GET') =>
  new Request('https://' + domain + path + suffix, {headers, method});
const none = () => { throw Error('unexpected upstream call'); };

test('sample config explicitly binds both custom domains to the same standalone worker', () => {
  const c = JSON.parse(readFileSync(new URL('../phicom-worker/wrangler.example.jsonc', import.meta.url)));
  assert.equal(c.name, 'phicom');
  assert.equal(c.main, 'index.mjs');
  assert.deepEqual(c.routes, domains.map(pattern => ({pattern, custom_domain:true})));
});
for (const domain of domains) {
  test(domain + ': browser can read listing, ZIP and rate limit; no credentials forwarded', async () => {
    const api = 'https://api.phira.cn/chart', file = 'https://phira.5wyxi.com/fixture';
    const bytes = Uint8Array.of(80,75,3,4,1,2);
    const fetcher = async (url, init) => {
      assert.deepEqual(Object.keys(init.headers), ['Accept']);
      if (url === api+'?order=id&page=1') return Response.json({count:0,results:[]});
      if (url === api+'/5') return Response.json({id:5,file,reviewed:true,hidden:false});
      assert.equal(url, file);
      return new Response(bytes);
    };
    const a = await handle(req(domain, '?page=1'), fetcher);
    const b = await handle(req(domain,'/5/file',{Origin:site,Cookie:'site=test'}), fetcher);
    const c = await handle(req(domain), () => new Response(null, {status:429}));
    for (const r of [a,b,c]) {
      assert.equal(r.headers.get('access-control-allow-origin'), site);
      assert.equal(r.headers.get('vary'), 'Origin');
      assert.equal(r.headers.get('access-control-allow-credentials'), null);
    }
    assert.deepEqual((await a.json()).tracks, []);
    assert.equal(b.headers.get('content-type'), 'application/zip');
    assert.deepEqual(new Uint8Array(await b.arrayBuffer()), bytes);
    assert.equal(c.status,429);
  });
}
test('unknown browser origins, unsupported paths and writes are rejected', async () => {
  let calls = 0;
  const count = () => { calls++; return none(); };
  for (const origin of ['null', 'https://unknown.example', 'http://iodineteam.org']) {
    const r = await handle(req(domains[0], '', {Origin:origin}), count);
    assert.equal(r.status,403);
    assert.equal(r.headers.get('access-control-allow-origin'),null);
  }
  assert.equal((await handle(req(domains[0], '/anything', {}), count)).status, 404);
  assert.equal((await handle(req(domains[0], '', {Origin:site}, 'POST'), count)).status, 405);
  const r = await handle(req(domains[0], '?url=https://example.org', {}), count);
  assert.equal(r.status, 400);
  assert.equal(r.headers.get('access-control-allow-origin'),null);
  assert.equal(calls,0);
});

test('HTTPS game origins can read Worker responses without credentials', async () => {
  for (const Origin of ['https://iodineteam.org','https://iodineteam.cc.cd','https://www.iodineteam.cc.cd']) {
    const r = await handle(req(domains[0],'',{Origin}), () => Response.json({count:0,results:[]}));
    assert.equal(r.status,200);
    assert.equal(r.headers.get('access-control-allow-origin'),Origin);
  }
});
