'use strict';
// Use the same parsers the browser runs before publishing a chart.
const fs = require('node:fs');
const game = '../../public/games/phigros-web/';
const json = require(game + 'phi-json.js');
require(game + 'pec.js');
const format = process.argv[2];
const chart = (format === 'json' ? json : globalThis.PhiPEC).parse(fs.readFileSync(0, 'utf8'));
const notes = chart.lines.reduce((n, l) => n + l.notes.length, 0);
if (!notes || !Number.isFinite(chart.duration) || chart.duration > 3600) throw Error('empty or overlong chart');
console.log(JSON.stringify({ notes, bpm: chart.meta.bpm }));
