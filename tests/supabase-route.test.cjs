'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(require('node:path').join(__dirname, '../public/supabase-route.js'), 'utf8');
const primary = 'https://supabase.iodineteam.org';
const fallback = 'https://supabase.iteamgame.dpdns.org';
const good = (status = 200) => ({ ok: status < 400, status, headers: new Headers({ 'content-type': 'application/json' }) });

function client(responder) {
  const calls = [];
  const root = {
    fetch: async (input, init) => {
      const url = String(input.url || input);
      calls.push({ url, method: init?.method || input.method || 'GET' });
      return responder(url, init, calls);
    }
  };
  vm.runInNewContext(source, { window: root, URL, Request, AbortController, setTimeout, clearTimeout, Date });
  const lib = { createClient: (url, key, opts) => ({ url, key, fetch: opts.global.fetch }) };
  return { route: root.SupabaseRoute.createClient(lib, 'publishable'), calls };
}

(async () => {
  {
    const { route, calls } = client(async () => good());
    await route.fetch(primary + '/rest/v1/scores', { method: 'GET' });
    assert.equal(route.url, primary);
    assert.equal(calls[0].url, primary + '/auth/v1/health');
    assert.equal(calls[1].url, primary + '/rest/v1/scores');
  }
  {
    const { route, calls } = client(async url => {
      if (url === primary + '/auth/v1/health') throw new TypeError('DNS failure');
      return good();
    });
    await route.fetch(primary + '/rest/v1/scores', { method: 'POST', body: '{}' });
    assert.equal(calls[1].url, fallback + '/rest/v1/scores');
    assert.equal(calls[1].method, 'POST');
  }
  {
    const { route, calls } = client(async url => url === primary + '/rest/v1/scores' ? good(503) : good());
    await route.fetch(primary + '/rest/v1/scores', { method: 'GET' });
    assert.deepEqual(calls.map(c => c.url), [primary + '/auth/v1/health', primary + '/rest/v1/scores', fallback + '/rest/v1/scores']);
    await route.fetch(primary + '/auth/v1/user', { method: 'GET' });
    assert.equal(calls.at(-1).url, fallback + '/auth/v1/user');
  }
  {
    const { route, calls } = client(async url => {
      if (url === primary + '/rest/v1/scores') throw new TypeError('connection lost');
      return good();
    });
    await assert.rejects(route.fetch(primary + '/rest/v1/scores', { method: 'POST', body: '{}' }));
    assert.equal(calls.filter(c => c.method === 'POST').length, 1);
    await route.fetch(primary + '/rest/v1/scores', { method: 'POST', body: '{}' });
    assert.equal(calls.at(-1).url, fallback + '/rest/v1/scores');
  }
  {
    const { route, calls } = client(async url => url === primary + '/rest/v1/scores' ? good(401) : good());
    const response = await route.fetch(primary + '/rest/v1/scores', { method: 'GET' });
    assert.equal(response.status, 401);
    assert.equal(calls.length, 2);
  }
  console.log('5 Supabase route failover checks passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
