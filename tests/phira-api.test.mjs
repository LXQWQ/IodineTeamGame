import test from 'node:test';
import assert from 'node:assert/strict';
import {servePhira} from '../src/phira.mjs';

const base = 'https://site.example/api/phira/charts';
const chart = {
  id:5, name:'Song', composer:'Artist', charter:'Mapper', level:'IN.14',
  difficulty:14, reviewed:true, hidden:false, file:'https://phira.5wyxi.com/files/example',
};
const run = (path, fetcher, opts) => servePhira(new Request(base + path, opts), fetcher);
const zip = [80,75,3,4,5,6];
const chunks = (...parts) => new ReadableStream({
  start(c) { for (const part of parts) c.enqueue(new Uint8Array(part)); c.close(); },
});
test('public search uses upstream search and count, and does not forward site credentials', async () => {
  const r = await run('?page=2&q=A%26B', async (href, init) => {
    assert.equal(href, 'https://api.phira.cn/chart?order=id&page=2&search=A%26B');
    assert.deepEqual(init.headers, {Accept:'application/json'});
    assert.equal(init.redirect, 'manual');
    return Response.json({count:37,results:[chart,{...chart,hidden:true}]});
  }, {headers:{Cookie:'local=test', Authorization:'not-for-upstream'}});
  assert.deepEqual(await r.json(), {page:2,total:37,hasMore:false,tracks:[{
    id:5,title:'Song',artist:'Artist',charter:'Mapper',level:'IN.14',difficulty:14,
  }]});
});

test('an entirely filtered page still points to the next upstream page', async () => {
  const r = await run('', () => Response.json({count:37,results:[{...chart,hidden:true}]}));
  assert.deepEqual(await r.json(), {page:1,total:37,hasMore:true,tracks:[]});
});

test('metadata handles split UTF-8, an optional BOM and a genuine replacement character', async () => {
  const name = '\u4f60\u597d\u{1f3b5}\ufffd';
  for (const prefix of ['', '\ufeff']) {
    const bytes = new TextEncoder().encode(prefix + JSON.stringify({count:1,results:[{...chart,name}]}));
    const r = await run('', () => new Response(chunks(...Array.from(bytes, b => [b]))));
    assert.equal(r.status,200);
    assert.equal((await r.json()).tracks[0].title,name);
  }
});

test('malformed UTF-8 inside an otherwise valid JSON string is rejected', async () => {
  const bytes = new TextEncoder().encode(JSON.stringify({count:1,results:[{...chart,name:'~'}]}));
  bytes[bytes.indexOf(0x7e)] = 0xff;
  assert.equal((await run('', () => new Response(bytes))).status,502);
});

test('parameters, arbitrary destinations and methods rejected before fetch', async () => {
  const deny = () => assert.fail('unexpected request');
  for (const path of ['?page=0','?page=1&page=2','?url=https://example.net',
    '?q=' + 'a'.repeat(101), '/5/file?url=anything']) {
    assert.equal((await run(path, deny)).status, 400);
  }
  assert.equal((await run('/abc/file', deny)).status, 404);
  assert.equal((await run('', deny, {method:'POST'})).status, 405);
});

test('ZIP route validates public metadata then serves the trusted redirected stream', async () => {
  const urls = [];
  const r = await run('/5/file', async (href, init) => {
    urls.push(href);
    assert.equal(init.redirect, 'manual');
    if (urls.length === 1) return Response.json(chart);
    if (urls.length === 2) return Response.redirect('https://phira-cdn.5wyxi.com/download?signature=test');
    return new Response(chunks([80],zip.slice(1,4),zip.slice(4)), {headers:{'Set-Cookie':'private=1'}});
  });
  assert.deepEqual(urls, ['https://api.phira.cn/chart/5',chart.file,'https://phira-cdn.5wyxi.com/download?signature=test']);
  assert.equal(r.headers.get('content-type'), 'application/zip');
  assert.equal(r.headers.get('set-cookie'), null);
  assert.deepEqual([...new Uint8Array(await r.arrayBuffer())], zip);
});

test('nonpublic, mismatching and missing details never produce downloads', async () => {
  for (const entry of [{...chart,id:6},{...chart,hidden:true},{...chart,reviewed:false}]) {
    assert.equal((await run('/5/file', async href => {
      assert.equal(href, 'https://api.phira.cn/chart/5');
      return Response.json(entry);
    })).status, 404);
  }
  for (const [source,expected] of [[404,404],[403,404],[429,429],[500,502]]) {
    assert.equal((await run('/5/file', () => new Response(null,{status:source}))).status, expected);
  }
});

test('ZIP reports only a usable upstream byte count to the progress bar', async () => {
  for (const [headers,want] of [[{'Content-Length':'6'},'6'],[{},null],
    [{'Content-Length':'6','Content-Encoding':'gzip'},null],[{'Content-Length':'0'},null]]) {
    const res = await run('/5/file', h => h===chart.file ? new Response(chunks(zip),{headers}) : Response.json(chart));
    assert.equal(res.headers.get('x-phira-package-bytes'),want);
    assert.deepEqual([...new Uint8Array(await res.arrayBuffer())],zip);
  }
});

test('untrusted sources, redirect loops and invalid content are rejected', async () => {
  for (const location of ['http://phira.5wyxi.com/file','https://evil.example/file',
    'https://u:p@api.phira.cn/file','https://api.phira.cn:400/file']) {
    let n = 0;
    const r = await run('/5/file', () => ++n === 1 ? Response.json(chart) : Response.redirect(location));
    assert.equal(r.status, 502);
    assert.equal(n, 2);
  }
  let n = 0;
  assert.equal((await run('', () => { n++; return Response.redirect('https://api.phira.cn/chart'); })).status,502);
  assert.equal(n,4);
  assert.equal((await run('/5/file', href => href === chart.file ? new Response('<html>') : Response.json(chart))).status,502);
  assert.equal((await run('', () => Response.json({results:[]}))).status,502);
});

test('declared and actual limits apply to JSON and ZIP, including bytes after the ZIP header', async () => {
  assert.equal((await run('', () => new Response(chunks(1024*1024+1)))).status,413);
  const big = () => new Response(chunks(zip), {headers:{'Content-Length':String(21*1024*1024)}});
  assert.equal((await run('/5/file', href => href === chart.file ? big() : Response.json(chart))).status,413);
  const r = await run('/5/file', href => href === chart.file ?
    new Response(chunks(zip,20*1024*1024)) : Response.json(chart));
  assert.equal(r.status,200);
  await assert.rejects(r.arrayBuffer(), /exceeds size limit/);
});
