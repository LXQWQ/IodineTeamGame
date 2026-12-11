'use strict';

const assert = require('node:assert/strict');

function node() {
  return {
    gain: { value: 1, setValueAtTime() {}, exponentialRampToValueAtTime() {} },
    threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 0 },
    attack: { value: 0 }, release: { value: 0 }, connect() {}
  };
}

class FakeAudioContext {
  constructor() {
    this.currentTime = 10;
    this.sampleRate = 48000;
    this.state = 'running';
    this.destination = {};
    this.sources = [];
  }
  createGain() { return node(); }
  createDynamicsCompressor() { return node(); }
  createBufferSource() {
    const source = {
      connect() {},
      start: (time) => { source.startTime = time; },
      stop: () => { source.stopped = true; }
    };
    this.sources.push(source);
    return source;
  }
  decodeAudioData() { return Promise.resolve({ duration: 7.25 }); }
  resume() { this.state = 'running'; return Promise.resolve(); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); }
}

globalThis.AudioContext = FakeAudioContext;
require('./audio.js');

async function main() {
  const engine = globalThis.PhiAudio.engine;
  const file = { arrayBuffer: async () => new ArrayBuffer(8) };
  await engine.startFileTrack(file, 120);
  assert.equal(engine.fileMode, true);
  assert.equal(engine.duration(), 7.25);
  assert.equal(engine.track.bars, 4);
  assert.equal(engine.ctx.sources.length, 1);
  assert.equal(engine.ctx.sources[0].startTime, 10.35);
  assert.ok(engine.now() < 0, 'file chart has a short lead-in before playback');
  assert.equal(engine.timer, null, 'local audio must not start the procedural scheduler');

  engine.pause();
  assert.equal(engine.paused, true);
  engine.resume();
  await Promise.resolve();
  assert.equal(engine.paused, false);
  assert.equal(engine.timer, null, 'resume must not schedule procedural music over a file');

  engine.stop();
  assert.equal(engine.fileMode, false);
  assert.equal(engine.duration(), 0);
  assert.equal(engine.ctx.sources[0].stopped, true);

  engine.schedule = function () {};
  engine.startTrack('neon', { bpm: 150, bars: 2, beatsPerBar: 4 });
  assert.equal(engine.duration(), 3.2);
  assert.equal(engine.fileMode, false);
  engine.stop();
  console.log('Audio engine local-file playback, pause/resume, cleanup and custom BPM tests passed.');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
