'use strict';

const assert = require('node:assert/strict');

function node() {
  function param() {
    return {
      value: 0,
      setValueAtTime(value) { this.value = value; },
      exponentialRampToValueAtTime(value) { assert.ok(value > 0); this.value = value; }
    };
  }
  return {
    gain: param(), frequency: param(), detune: param(), Q: param(),
    threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 0 },
    attack: { value: 0 }, release: { value: 0 },
    connect(target) { this.target = target; },
    disconnect() { this.target = null; },
    start(time) { this.startTime = time; },
    stop(time) { this.stopTime = time; this.stopped = true; }
  };
}

class FakeAudioContext {
  constructor() {
    this.currentTime = 10;
    this.sampleRate = 48000;
    this.state = 'running';
    this.destination = {};
    this.sources = [];
    this.oscillators = [];
  }
  createGain() { return node(); }
  createDynamicsCompressor() { return node(); }
  createBiquadFilter() { return node(); }
  createBuffer(_channels, length) { return { getChannelData: () => new Float32Array(length) }; }
  createOscillator() { const osc = node(); this.oscillators.push(osc); return osc; }
  createBufferSource() {
    const source = node();
    this.sources.push(source);
    return source;
  }
  decodeAudioData() { return Promise.resolve({ duration: 7.25 }); }
  resume() { this.state = 'running'; return Promise.resolve(); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); }
}

globalThis.AudioContext = FakeAudioContext;
require('./audio.js');

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

async function main() {
  const { AudioEngine, freq } = globalThis.PhiAudio;
  const engine = new AudioEngine();
  const file = { arrayBuffer: async () => new ArrayBuffer(8) };
  try {
    engine.mute(true);
    await engine.startFileTrack(file, 120);
    assert.equal(engine.master.gain.value, 0, 'pre-initialization mute must persist');
    engine.setVolume(0.2);
    assert.equal(engine.master.gain.value, 0, 'volume change must not break mute');
    engine.mute(false);
    assert.equal(engine.master.gain.value, 0.2);
    assert.equal(engine.fileMode, true);
    assert.equal(engine.duration(), 7.25);
    assert.equal(engine.track.bars, 4);
    assert.equal(engine.ctx.sources.length, 1);
    const source = engine.ctx.sources[0];
    assert.equal(source.startTime, 10.35);
    assert.ok(engine.now() < 0, 'file chart has a short lead-in before playback');
    assert.equal(engine.timer, null, 'local audio must not start the procedural scheduler');

    engine.pause();
    assert.equal(engine.paused, true);
    const pausedTime = engine.now();
    engine.sfx('perfect');
    assert.equal(engine.ctx.oscillators.length, 0, 'paused input must not queue hit sounds');
    assert.equal(engine.ctx.state, 'suspended');
    assert.equal(engine.now(), pausedTime);
    engine.resume();
    await Promise.resolve();
    assert.equal(engine.paused, false);
    assert.equal(engine.timer, null, 'resume must not schedule procedural music over a file');

    engine.stop();
    assert.equal(engine.fileMode, false);
    assert.equal(engine.duration(), 0);
    assert.equal(source.stopped, true);
    assert.equal(source.target, null);

    engine.startTrack('neon', { bpm: 150, bars: 2, beatsPerBar: 4 });
    assert.equal(engine.duration(), 3.2);
    assert.equal(engine.fileMode, false);
    engine.ctx.currentTime = engine.startAt;
    engine.schedule();
    assert.ok(engine.ctx.oscillators.some(osc => osc.frequency.value === freq('C2')));
    assert.ok(engine.ctx.oscillators.some(osc => osc.frequency.value === freq('Eb4')));
    engine.sfx('perfect');
    const priorMusicBus = engine.musicGain;
    const priorSfxBus = engine.sfxGain;
    engine.pause();
    assert.equal(engine.timer, null);
    engine.startTrack('prism');
    assert.notEqual(engine.musicGain, priorMusicBus);
    assert.equal(priorMusicBus.target, null, 'old scheduled music cannot play after restart');
    assert.equal(priorSfxBus.target, null, 'old hit sounds cannot play after restart');
    assert.equal(engine.ctx.state, 'running');

    const lateDecode = deferred();
    const decodeStarted = deferred();
    engine.ctx.decodeAudioData = () => { decodeStarted.resolve(); return lateDecode.promise; };
    const staleSuccess = engine.startFileTrack(file, 120);
    await decodeStarted.promise;
    engine.startTrack('solstice');
    lateDecode.resolve({ duration: 4 });
    assert.equal(await staleSuccess, null);
    assert.equal(engine.trackId, 'solstice');
    assert.equal(engine.bufferSource, null);

    const lateFailure = deferred();
    const lateFailureStarted = deferred();
    engine.ctx.decodeAudioData = () => { lateFailureStarted.resolve(); return lateFailure.promise; };
    const staleFailure = engine.startFileTrack(file, 120);
    await lateFailureStarted.promise;
    engine.startTrack('prism');
    lateFailure.reject(new Error('stale decode failed'));
    assert.equal(await staleFailure, null);
    assert.equal(engine.trackId, 'prism');
    await assert.rejects(engine.startFileTrack(file, 120), /stale decode failed/);
    assert.equal(engine.track, null, 'current decode failure stops the current session');

    const hiddenDecode = deferred();
    engine.ctx.decodeAudioData = () => hiddenDecode.promise;
    const hiddenFile = engine.startFileTrack(file, 120);
    engine.pause();
    hiddenDecode.resolve({ duration: 8 });
    assert.equal(await hiddenFile, 8);
    assert.equal(engine.bufferSource, null, 'decoding while paused must not start a source');
    assert.equal(engine.now(), -1);
    engine.resume();
    await Promise.resolve();
    const resumedSource = engine.bufferSource;
    assert.ok(resumedSource);
    resumedSource.onended();
    assert.equal(resumedSource.target, null, 'natural completion disconnects the source');
    engine.ctx.currentTime = engine.startAt + 8.2;
    assert.ok(engine.now() > 8, 'chart clock continues after the audio naturally ends');
  } finally {
    engine.stop();
  }
  console.log('Audio regression passed: synth, mute, pause/resume, restart, decode races, natural completion.');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
