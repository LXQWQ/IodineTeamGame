'use strict';
const assert = require('node:assert/strict');
const {test} = require('node:test');
const {createHash} = require('node:crypto');
const catalog = require('./community.js');
const part = (path, data) => ({path,bytes:Buffer.byteLength(data),sha256:createHash('sha256').update(data).digest('hex')});
const asset = {mime:'audio/ogg',bytes:6,parts:[part('parts/one','abc'),part('parts/two','123')]};

test('catalog requests only index and selected metadata page', async t => {
  const requests = [], idx = {version:1,total:1,pages:[{path:'pages/001.json',count:1}]};
  const page = {version:1,tracks:[{id:'phira-27',title:'<b>track</b>',format:'pec',audio:asset}]};
  t.mock.method(globalThis,'fetch',async (url,options) => {
    requests.push(url); assert.equal(options.mode,'same-origin'); assert.equal(options.redirect,'error');
    return Response.json(url.endsWith('index.json')?idx:page);
  });
  const i=await catalog.index();
  assert.deepEqual(requests,['./community/index.json']);
  assert.deepEqual(await catalog.page(i.pages[0]),page.tracks);
  assert.deepEqual(requests,['./community/index.json','./community/pages/001.json']);
});

test('asset parts are read in order and assembled without an off-origin request',async t=>{
  const calls=[];
  t.mock.method(globalThis,'fetch',async p=>{calls.push(p);return new Response(p.endsWith('/one')?'abc':'123');});
  const blob=await catalog.readAsset(asset,6);
  assert.equal(await blob.text(),'abc123'); assert.equal(blob.type,'audio/ogg');
  assert.deepEqual(calls,['./community/parts/one','./community/parts/two']);
});

test('catalog accepts RPE and finite signed package offsets, without relaxing format validation',async t=>{
  const row={id:'phira-54187',title:'test',format:'rpe',offset:-0.035};
  const entry={path:'pages/001.json',count:1};
  t.mock.method(globalThis,'fetch',async()=>Response.json({version:1,tracks:[row]}));
  assert.deepEqual(await catalog.page(entry),[row]);
  row.offset='-0.035';
  await assert.rejects(catalog.page(entry),/无效/);
  delete row.offset;row.format='other';
  await assert.rejects(catalog.page(entry),/无效/);
});

test('path, budgets, aborted requests, truncation, overflow and corrupt parts fail closed',async t=>{
  let payload='', calls=0;
  t.mock.method(globalThis,'fetch',async ()=>{calls++;return new Response(payload);});
  for (const path of ['https://invalid.example/a','../a','p/%2e%2e/a','/a','a\\b','a?next','//elsewhere']) {
    await assert.rejects(catalog.readAsset({...asset,parts:[part(path,'123456')]},6),/路径/);
  }
  await assert.rejects(catalog.readAsset(asset,5),/大小/);
  await assert.rejects(catalog.readAsset(asset,6,AbortSignal.abort()),{name:'AbortError'});
  assert.equal(calls,0);
  for(const value of ['12','12345678','xyz']) {
    payload=value; await assert.rejects(catalog.readAsset(asset,6),/分片/);
  }
  assert.equal(calls,3);
});
