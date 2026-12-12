'use strict';
// Use the same parsers the browser runs before publishing a chart.
const fs = require('node:fs');
const game = '../../public/games/phigros-web/';
require(game + 'phi-json.js');
require(game + 'pec.js');
require(game + 'rpe.js');
const formats = require(game + 'chart-format.js');
const source = new TextDecoder('utf-8', {fatal:true}).decode(fs.readFileSync(0));
const selected = formats.inspect(source, process.argv[2], true);
if (!selected.format) throw Error(selected.error);
const offset = formats.packageOffset(process.argv[3]);
const chart = formats.parse({...selected, source}, {packageOffset:offset});
const notes = chart.lines.reduce((n, l) => n + l.notes.length, 0);
if (!notes || !Number.isFinite(chart.duration) || chart.duration > 3600) throw Error('empty or overlong chart');
console.log(JSON.stringify({ format:selected.format, offset, notes, bpm: chart.meta.bpm }));
