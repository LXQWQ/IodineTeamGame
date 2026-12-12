'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fm = require('./chart-format.js');
const v3 = JSON.stringify(require('./tracks/glaciaxion/ez.json'));
const rpe = '{"META":{"RPEVersion":160},"judgeLineList":[]}';
const info = '{"name":"Cherry Pop","illustration":"cover.png"}';
const pec = '0\nbp 0 120\nn1 0 1 0 1 0';
const pick = files => fm.select(Object.keys(files), name => files[name], name => Buffer.byteLength(files[name]));
test('content selects parser; do not treat JSON as PEC or metadata as a chart', async () => {
  assert.equal((await pick({'info.json':info, 'renamed.pec':'\uFEFF'+rpe})).format,'rpe');
  assert.equal((await pick({'song.txt':v3, 'notes.json':info})).format, 'json');
  assert.equal((await pick({'chart.json':pec})).format,'pec');
  await assert.rejects(pick({'broken.json':'{"META":\nbp 0 128'}), /JSON 语法/);
  await assert.rejects(pick({'a.json':'[]'}), /无法识别的 JSON/);
  await assert.rejects(pick({'info.json':info}), /元数据/);
  await assert.rejects(pick({'old.json':'{"formatVersion":1}'}), /formatVersion=1/);
  await assert.rejects(pick({'new.json':'{"formatVersion":42}'}), /formatVersion=42/);
  await assert.rejects(pick({'hd.json':v3, 'in.json':rpe}), /候选.*hd\.json.*in\.json/);
  let called = 0;
  const meta = {title:'example'};
  assert.equal(fm.parse(await pick({'chart.json':rpe}),meta,{
    rpe:{parse(text,m){ called++; assert.equal(text,rpe);assert.equal(m,meta);return 'RPE chart'; }},
    json:{parse(){assert.fail('RPE must not reach the JSON v3 parser');}}
  }), 'RPE chart');
  assert.equal(called,1);
});
