/* ============================================================
 * Phigros Web · app.js
 * 状态机：选曲 → 演奏 → 结算；输入分发；本地存档
 * ============================================================ */
(function () {
  'use strict';

  const A = window.PhiAudio;
  const E = window.PhiEngine;
  const R = window.PhiRender;
  const CH = window.PhiCharts;

  const $ = function (s, r) { return (r || document).querySelector(s); };
  const $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  const STORE_KEY = 'phiweb.scores.v1';
  const RENDER_KEY = 'phiweb.renderer.v1';
  let rendererMode = 'phira';
  try { if (localStorage.getItem(RENDER_KEY) === 'classic') rendererMode = 'classic'; } catch (_) {}

  const S = {
    state: 'menu',        // menu | playing | paused | result
    trackId: null,
    chart: null,
    importedTracks: [],
    community: null,
    liveTrack: null,
    audio: null,
    render: null,
    t: 0,
    lastWall: 0,
    score: 0,
    auto: false,
    usedAuto: false,
    meta: null,
    round: 0,
    frame: null,
    load: null,
    hiddenPause: false,
    failGuard: 0
  };

  /* ---------- 存档 ---------- */
  function loadScores() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) { return {}; }
  }
  function saveScore(id, r) {
    try {
      const all = loadScores();
      const prev = all[id];
      if (!prev || r.score > prev.score) {
        all[id] = { score: r.score, rank: r.rank, acc: r.acc, maxCombo: r.maxCombo, at: Date.now() };
        localStorage.setItem(STORE_KEY, JSON.stringify(all));
      }
      return loadScores();
    } catch (e) { return loadScores(); }
  }

  /* ---------- 曲目列表 ---------- */
  const TRACK_META = {
    neon: { title: 'NEON CASCADE', artist: 'Iodine Studio', diff: 'Insane', level: 13, bpm: 168, color: '#4ff0ff', desc: '霓虹瀑布 · 双线交替起手，chorus 四线全开的入门向 13 级' },
    prism: { title: 'PRISM DRIFT', artist: 'Iodine Studio', diff: 'Hard', level: 9, bpm: 152, color: '#ff5fd2', desc: '棱镜漂移 · 慢速宽间距，专治手忙脚乱，9 级入门首选' },
    solstice: { title: 'SOLSTICE BREAKER', artist: 'Iodine Studio', diff: 'Insane+', level: 15, bpm: 186, color: '#ffd166', desc: '至日破晓 · 186 BPM 高速流，Hold 与 Flick 混排，15 级硬核' }
  };
  const ORDER = ['neon', 'prism', 'solstice'];
  const LEVELS = { ez: [1, 66, 'Barbarianerman'], hd: [6, 393, '阿爽 fixed by Clutter'], in: [12, 729, 'Barbarianerman vs. NerSAN'] };
  const songDir = './tracks/glaciaxion/';
  const library = {manifest:null, page:0, rendered:-1, request:null, retry:null};
  const live = {page:1, query:'', request:null, retry:null, loaded:false, pageLabel:''};
  function liveMessage(text, retry) {
    $('#liveStatus').textContent = text;
    live.retry = retry || null;
    $('#liveRetry').hidden = !retry;
  }
  const cacheNotice = text => { $('#cacheNotice').textContent = text; };
  const cacheMiB = bytes => (bytes / (1024 * 1024)).toFixed(1) + ' MiB';
  let cacheListing = 0;
  async function listSaved() {
    const pass = ++cacheListing;
    try {
      const rows = await window.PhiCache.list();
      if (pass !== cacheListing) return;
      const list = $('#cachedTracks');
      list.replaceChildren();
      for (const track of rows.sort((a,b) => b.savedAt-a.savedAt)) {
        const row = document.createElement('div');
        row.className = 'live-row';
        const play = trackButton(track, () => { S.liveTrack = {...track,fromCache:true}; startTrack('phira-' + track.id); });
        play.dataset.phiraId = String(track.id);
        play.setAttribute('aria-label','离线演奏：'+track.title);
        const del = document.createElement('button');
        del.type = 'button'; del.textContent = '删除'; del.setAttribute('aria-label','删除缓存：'+track.title);
        del.addEventListener('click',async () => {
          try { await window.PhiCache.remove(track.id); await listSaved(); cacheNotice('已删除：'+track.title); }
          catch (_) { cacheNotice('无法删除该谱面'); }
        });
        row.append(play,del); list.appendChild(row);
      }
      $('#cachedStatus').textContent = rows.length ? rows.length+' 张 · '+cacheMiB(rows.reduce((n,t)=>n+t.size,0))+' / 256 MiB' : '暂无已缓存谱面';
    } catch (_) {
      if (pass === cacheListing) $('#cachedStatus').textContent = '浏览器存储不可用，仍可在线演奏';
    }
  }
  let activeProgress = null;
  function beginProgress(label, signal) {
    activeProgress?.finish();
    const panel = $('#loadProgress'), caption = $('#loadProgressLabel'), detail = $('#loadProgressDetail'), bar = $('#loadProgressBar');
    const meter = {
      show(stage, loaded = 0, total = null, unit = '') {
        if (activeProgress !== meter) return;
        if (caption.textContent !== stage) caption.textContent = stage;
        let info = '';
        if (Number.isFinite(total) && total > 0) {
          const n = Math.min(total, Math.max(0, loaded));
          bar.max = total;
          bar.value = n;
          info = unit === 'count' ? n + '/' + total : Math.floor(n / total * 100) + '%';
        } else {
          bar.removeAttribute('value');
          if (unit === 'bytes' && loaded > 0) info = cacheMiB(loaded);
        }
        if (detail.textContent !== info) detail.textContent = info;
      },
      finish() {
        signal?.removeEventListener('abort', meter.finish);
        if (activeProgress !== meter) return;
        panel.hidden = true;
        activeProgress = null;
      }
    };
    activeProgress = meter;
    panel.hidden = false;
    meter.show(label);
    signal?.addEventListener('abort', meter.finish, {once:true});
    return meter;
  }
  // A frame followed by a task lets the browser paint before a synchronous chart parser runs.
  function paintProgress() {
    if (document.hidden || !window.requestAnimationFrame) return Promise.resolve();
    return new Promise(resolve => {
      const timer = setTimeout(resolve, 100); // rAF may stop if the tab is hidden mid-load.
      window.requestAnimationFrame(() => { clearTimeout(timer); setTimeout(resolve, 0); });
    });
  }
  async function loadPackage(track, signal, meter) {
    const cache = window.PhiCache;
    if (cache) {
      meter.show('正在读取谱面缓存');
      let blob;
      try { blob = await cache.pack(track.id); } catch (_) {}
      if (signal.aborted) throw new DOMException('已取消','AbortError');
      if (blob) return {blob, cached:true};
    }
    if (track.fromCache) throw new Error('谱面缓存已不存在');
    meter.show('正在下载谱包');
    return {blob:await window.PhiRoutes.file(track.id,signal,
      (loaded,total) => meter.show('正在下载谱包',loaded,total,'bytes')),cached:false};
  }
  async function storePackage(track, result) {
    if (!window.PhiCache || result.cached) return;
    try {
      await window.PhiCache.save(track,result.blob);
      if ($('#cachedLibrary').open) await listSaved();
      cacheNotice('已缓存：'+track.title);
    } catch (err) {
      cacheNotice('未能缓存 '+track.title+'：'+(err.name === 'QuotaExceededError' ? '浏览器空间不足' : err.message));
    }
  }
  async function downloadLive(track, name) {
    if (live.request) live.request.abort();
    const control = live.request = new AbortController();
    const meter = beginProgress('正在准备下载', control.signal);
    $('#liveCancel').hidden = false;
    liveMessage('正在下载：' + track.title);
    try {
      const result = await loadPackage(track, control.signal, meter), blob = result.blob;
      if (control.signal.aborted) return;
      const link = document.createElement('a');
      const url = URL.createObjectURL(blob);
      try {
        link.href = url;
        link.download = name;
        document.body.appendChild(link);
        link.click();
      } finally {
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
      liveMessage(live.pageLabel);
      if (!result.cached && window.PhiCache) meter.show('正在保存谱面缓存');
      await storePackage(track,result);
    } catch (err) {
      if (live.request === control) liveMessage(control.signal.aborted ? '已取消下载' : err.message, () => downloadLive(track, name));
    } finally {
      meter.finish();
      if (live.request === control) { live.request = null; $('#liveCancel').hidden = true; }
    }
  }
  function trackButton(track, select) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'community-track';
    const title = document.createElement('strong'), by = document.createElement('small'), diff = document.createElement('span');
    title.textContent = track.title;
    by.textContent = [track.artist, track.charter && '谱师：' + track.charter].filter(Boolean).join(' · ');
    diff.textContent = communityLevel(track);
    button.append(title,by,diff);
    button.addEventListener('click', select);
    return button;
  }
  async function loadLivePage(page, query) {
    if (live.request) live.request.abort();
    const control = live.request = new AbortController();
    const signal = control.signal;
    const again = () => loadLivePage(page, query);
    live.page = page;
    live.query = query;
    live.loaded = false;
    const list = $('#liveTracks');
    list.replaceChildren();
    $('#livePrev').disabled = $('#liveNext').disabled = true;
    $('#liveCancel').hidden = false;
    liveMessage('正在读取 Phira 曲库…');
    try {
      const data = await window.PhiRoutes.catalog(page, query, signal);
      if (signal.aborted) return;
      if (!Array.isArray(data.tracks) || typeof data.hasMore !== 'boolean') throw new Error('曲库返回了无效的目录');
      const rows = document.createDocumentFragment();
      for (const track of data.tracks) {
        if (!Number.isSafeInteger(track.id) || track.id <= 0) throw new Error('无效的谱面编号');
        const row = document.createElement('div');
        row.className = 'live-row';
        const play = trackButton(track, () => {
          S.liveTrack = track;
          startTrack('phira-' + track.id);
        });
        play.dataset.phiraId = String(track.id);
        play.setAttribute('aria-label', '尝试演奏：' + track.title);
        const download = document.createElement('a');
        download.href = window.PhiRoutes.filePath(track.id);
        download.download = 'phira-' + track.id + '.zip';
        download.addEventListener('click', ev => { ev.preventDefault(); downloadLive(track, download.download); });
        download.textContent = '下载原包';
        download.setAttribute('aria-label', '下载原包：' + track.title);
        row.append(play, download);
        rows.appendChild(row);
      }
      list.appendChild(rows);
      live.loaded = true;
      live.pageLabel = data.tracks.length ? '第 ' + page + ' 页 · 本页 ' + data.tracks.length + ' 张谱面' : (query ? '没有匹配的谱面' : '本页暂无谱面');
      liveMessage(live.pageLabel);
      $('#liveNext').disabled = !data.hasMore;
    } catch (err) {
      if (live.request === control) liveMessage(signal.aborted ? '已取消读取' : err.message, again);
    } finally {
      if (live.request === control) {
        live.request = null;
        $('#livePrev').disabled = page <= 1;
        $('#liveCancel').hidden = true;
      }
    }
  }
  function libraryMessage(text, retry) {
    $('#communityStatus').textContent = text;
    library.retry = retry || null;
    $('#communityRetry').hidden = !retry;
  }
  async function loadCommunityPage(n) {
    if (library.request) library.request.abort();
    const control = library.request = new AbortController();
    const signal = control.signal;
    const list = $('#communityTracks');
    list.replaceChildren();
    library.rendered = -1;
    $('#communityPrev').disabled = $('#communityNext').disabled = true;
    libraryMessage('正在读取曲库…');
    try {
      if (!library.manifest) {
        const catalog = await window.PhiCommunity.index(signal);
        if (signal.aborted) return;
        library.manifest = catalog;
      }
      const catalog = library.manifest;
      if (!catalog.total) { libraryMessage('暂无已同步的谱面'); return; }
      n = Math.min(catalog.pages.length-1,Math.max(0,n));
      library.page = n;
      const tracks = await window.PhiCommunity.page(catalog.pages[n],signal);
      if (signal.aborted) return;
      for (const track of tracks) {
        const button = trackButton(track, () => {
          S.community = track;
          startTrack('community-' + track.id);
        });
        button.dataset.communityId = String(track.id);
        list.appendChild(button);
      }
      library.rendered = n;
      libraryMessage('第 ' + (n+1) + ' / ' + catalog.pages.length + ' 页 · 共 ' + catalog.total + ' 张谱面');
    } catch (err) {
      if (!signal.aborted) libraryMessage(err.message, () => { library.manifest = null; loadCommunityPage(n); });
    } finally {
      if (library.request === control) {
        library.request = null;
        $('#communityPrev').disabled = !library.manifest || n <= 0;
        $('#communityNext').disabled = !library.manifest || n+1 >= library.manifest.pages.length;
      }
    }
  }
  let difficulty = 'ez';
  function featuredId() { return 'glaciaxion-' + difficulty; }
  function featuredStats() {
    const level = LEVELS[difficulty], record = loadScores()[featuredId()];
    $('#featuredStats').textContent = level[1] + ' NOTES · Chart: ' + level[2] +
      (record ? ' · BEST ' + String(record.score).padStart(7, '0') : '');
    $$('[data-difficulty]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.difficulty === difficulty)));
  }

  function communityLevel(track) {
    const label = String(track.level || '').trim();
    if (/\d/.test(label) || !Number.isFinite(track.difficulty)) return label || '社区';
    return (label || '社区') + ' Lv.' + Number(track.difficulty.toFixed(1));
  }

  function buildMenu() {
    featuredStats();
    const grid = $('#trackGrid');
    const scores = loadScores();
    grid.innerHTML = '';
    ORDER.concat(S.importedTracks.map(function (track) { return track.id; })).forEach(function (id) {
      const local = S.importedTracks.find(function (track) { return track.id === id; });
      const m = local ? local.meta : TRACK_META[id];
      const sc = scores[id];
      const card = document.createElement('button');
      card.className = 'track-card';
      card.type = 'button';
      card.style.setProperty('--tc', m.color);
      const cover = document.createElement('div');
      cover.className = 'tc-cover';
      const level = document.createElement('span');
      level.className = 'tc-lv';
      level.textContent = 'Lv.' + m.level;
      const difficulty = document.createElement('span');
      difficulty.className = 'tc-diff';
      difficulty.textContent = m.diff;
      cover.append(level, difficulty);

      const body = document.createElement('div');
      body.className = 'tc-body';
      const title = document.createElement('div');
      title.className = 'tc-title';
      title.textContent = m.title;
      const subtitle = document.createElement('div');
      subtitle.className = 'tc-sub';
      subtitle.textContent = m.artist + ' · BPM ' + m.bpm;
      const description = document.createElement('div');
      description.className = 'tc-desc';
      description.textContent = m.desc;
      const score = document.createElement('div');
      score.className = 'tc-score';
      if (sc) {
        const rank = document.createElement('b');
        rank.className = 'rank rank-' + sc.rank;
        rank.textContent = sc.rank;
        score.append(rank, document.createTextNode(' ' + String(sc.score).padStart(7, '0') + ' '));
        const combo = document.createElement('span');
        combo.textContent = '最高连击 ' + sc.maxCombo;
        score.appendChild(combo);
      } else {
        const none = document.createElement('span');
        none.className = 'tc-none';
        none.textContent = '尚未挑战';
        score.appendChild(none);
      }
      body.append(title, subtitle, description, score);
      card.append(cover, body);
      card.addEventListener('click', function () { startTrack(id); });
      grid.appendChild(card);
    });
  }

  /* ---------- 开始 ---------- */
  function endRound() {
    S.chart?.clearHeldInputs?.();
    S.round++;
    if (S.frame !== null) cancelAnimationFrame(S.frame);
    S.frame = null;
    if (S.load) S.load.abort();
    S.load = null;
    if (S.audio) S.audio.stop();
    S.hiddenPause = false;
    $('#pauseMask').classList.remove('on');
  }

  function queueFrame() {
    if (S.frame === null && S.state === 'playing' && !S.hiddenPause) {
      S.frame = requestAnimationFrame(function (now) { S.frame = null; loop(now); });
    }
  }

  async function getAsset(path, kind, signal) {
    const response = await fetch(songDir + path, { signal: signal });
    if (!response.ok) throw new Error(path + ': HTTP ' + response.status);
    return response[kind]();
  }

  async function startTrack(id) {
    endRound();
    const round = S.round;
    const local = S.importedTracks.find(function (track) { return track.id === id; });
    const community = S.community && id === 'community-' + S.community.id ? S.community : null;
    const online = S.liveTrack && id === 'phira-' + S.liveTrack.id ? S.liveTrack : null;
    const listed = online || community;
    const key = id.startsWith('glaciaxion-') && id.slice('glaciaxion-'.length);
    const m = key ? { title: 'Glaciaxion', artist: 'SunsetRay', diff: key.toUpperCase(), level: LEVELS[key][0], bpm: 140, color: '#f2d68a', artwork: $('#glaciaxionArt') }
      : listed ? {title:listed.title,artist:listed.artist,diff:communityLevel(listed),level:null,bpm:listed.bpm || 120,color:'#e2c788'}
      : local ? local.meta : TRACK_META[id];
    S.meta = m;
    if (online) liveMessage(live.pageLabel);
    if (community && library.manifest) {
      libraryMessage('第 ' + (library.page+1) + ' / ' + library.manifest.pages.length + ' 页 · 共 ' + library.manifest.total + ' 张谱面');
    }
    document.documentElement.style.setProperty('--accent', m.color);
    $('#hudTitle').textContent = m.title;
    const hudLevel = m.level == null ? m.diff : m.diff + ' Lv.' + m.level;
    $('#hudDiff').textContent = hudLevel;

    S.trackId = id;
    S.chart = null;
    S.score = 0;
    S.t = 0;

    S.usedAuto = S.auto;
    S.state = 'loading';
    show('game');
    $('#hudDiff').textContent = m.diff + ' · 载入中';
    S.load = new AbortController();
    const signal = S.load.signal;
    const meter = beginProgress('正在准备演奏', signal);
    const phira = rendererMode === 'phira' && E.PhiraChart && window.PhiPhiraRender;
    try {
      document.documentElement.setAttribute('data-renderer',phira ? 'phira' : 'classic');
      S.render = phira ? new phira.Render($('#game')) : new R.Render($('#game'));
      S.render.resize();
      S.render.particles.length = 0;
      S.render.rings.length = 0;
      S.render.judgeText = null;
      S.render.drawBg(0, m);
      S.audio = A.engine;
      if (!S.audio.ensure()) throw new Error('当前浏览器不支持 Web Audio');
      if (phira) {
        meter.show('正在载入演奏素材');
        S.audio.preparePhiraSounds?.();
        try { await phira.ready(); } catch (_) {
          if (round !== S.round) return;
          S.render = new R.Render($('#game'));
          document.documentElement.setAttribute('data-renderer','classic');
          const notice = $('#rendererStatus');
          if (notice) notice.textContent = 'Phira 贴图未加载，本局使用经典版。';
        }
        if (round !== S.round) return;
      }
      let chart, file = local && local.audioFile;
      if (key) {
        let completed = 0;
        const progress = () => meter.show('正在载入内置资源', completed, 2, 'count');
        const read = async (path,kind) => {
          const data = await getAsset(path,kind,signal);
          completed++; progress();
          return data;
        };
        progress();
        const assets = await Promise.all([read(key + '.json','text'),read('music.ogg','blob')]);
        meter.show('正在解析谱面');
        await paintProgress();
        if (round !== S.round) return;
        chart = window.PhiJSON.parse(assets[0], m);
        file = assets[1];
      } else if (online) {
        const result = await loadPackage(online,signal,meter);
        meter.show('正在解包并解析谱面');
        await paintProgress();
        if (round !== S.round) return;
        const pack = await window.PhiLivePack.readResponse(new Response(result.blob), signal);
        if (round !== S.round) return;
        if (!result.cached && window.PhiCache) meter.show('正在保存谱面缓存');
        await storePackage(online,result);
        if (round !== S.round) return;
        chart = pack.chart;
        m.bpm = chart.meta.bpm;
        file = pack.audio;
      } else if (community) {
        const read = (label,asset,limit) => {
          meter.show(label,0,asset.parts.length,'count');
          return window.PhiCommunity.readAsset(asset,limit,signal,
            (i,total) => meter.show(label,i,total,'count'));
        };
        const raw = await read('正在下载谱面分片',community.chart,24*1024*1024);
        meter.show('正在解析谱面');
        await paintProgress();
        if (round !== S.round) return;
        const source = await raw.text();
        if (round !== S.round) return;
        chart = window.PhiChartFormat.parse({format:community.format,source},
          {...m,packageOffset:community.offset ?? 0});
        m.bpm = chart.meta.bpm;
        file = await read('正在下载音乐分片',community.audio,64*1024*1024);
        if (round !== S.round) return;
      } else if(local && local.chartFile){
        meter.show('正在解析本地谱面');
        await paintProgress();
        if (round !== S.round) return;
        const source=await local.chartFile.text();
        if(round!==S.round) return;
        chart=window.PhiChartFormat.parse({source,format:local.format},m);
      } else {
        meter.show('正在准备谱面');
        await paintProgress();
        if (round !== S.round) return;
        chart = local ? local.chart : CH.make(id);
      }
      meter.show('正在准备音符');
      await paintProgress();
      if (round !== S.round) return;
      S.chart = phira && S.render instanceof phira.Render ? new E.PhiraChart(chart) : new E.Chart(chart);
      if (file) {
        meter.show('正在解码音乐');
        const decoding = S.audio.startFileTrack(file, m.bpm);
        if (document.hidden) { S.hiddenPause = true; S.audio.pause(); }
        const duration = await decoding;
        if (round !== S.round || duration === null) return;
      } else if (local) {
        S.audio.startTrack('neon', { bpm: m.bpm, bars: Math.max(1, Math.ceil(S.chart.duration * m.bpm / 240)), beatsPerBar: 4 });
      } else S.audio.startTrack(id);
      S.load = null;
      meter.finish();
      $('#hudDiff').textContent = hudLevel;
      S.state = 'playing';
      if (document.hidden) { S.hiddenPause = true; S.audio.pause(); }
      S.lastWall = performance.now();
      queueFrame();
    } catch (err) {
      if (round !== S.round) return;
      backToMenu();
      if (online?.fromCache) cacheNotice(online.title+'：'+err.message);
      else if (online) liveMessage(online.title + '：' + err.message + '。也可下载原包，在 Phira 中打开。', () => startTrack(id));
      else if (community) libraryMessage(community.title + '：' + err.message, () => startTrack(id));
      else window.alert('无法开始演奏：' + err.message);
    } finally {
      meter.finish();
    }
  }

  function show(name) {
    $$('.screen').forEach(function (s) { s.classList.remove('on'); });
    $('#screen-' + name).classList.add('on');
  }

  /* ---------- 主循环 ---------- */
  function loop(now) {
    if (S.state === 'menu' || S.state === 'result') return;
    const dts = Math.min(0.05, (now - S.lastWall) / 1000);
    S.lastWall = now;

    if (S.state === 'playing') {
      const t = S.audio.now();
      S.t = t;
      if (t < 0) {
        drawFrame(0, dts, true);
        queueFrame();
        return;
      }
      const evs = S.chart.tick(t, S.auto, dts);
      handleEvents(evs, t);
      drawFrame(t, dts, false);

      // 结束条件：音乐播完 + 留 1.5 秒余韵
      if (t > Math.max(S.audio.duration(), S.chart.duration) + 1.2) {
        finish();
        return;
      }
    } else if (S.state === 'paused') {
      drawFrame(S.t, 0, false);
    }
    queueFrame();
  }

  function drawFrame(t, dts, pre) {
    const rn = S.render, cv = rn.cv;
    rn.resize();
    rn.drawBg(pre ? 0 : t, S.meta);
    if (!pre && S.chart) {
      rn.drawLines(S.chart, t);
      rn.drawNotes(S.chart, t, S.meta);
      rn.updateFx(dts);
      rn.drawFx();
      rn.drawHud(S.chart.combo, rn.judgeText, S.score, {auto:S.auto,chart:S.chart,t,meta:S.meta});
    } else {
      // READY 倒计时
      const ctx = rn.ctx, w = rn.w, h = rn.h;
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '700 ' + Math.round(w * 0.10) + 'px "Rajdhani", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.shadowColor = S.meta.color;
      ctx.shadowBlur = 28;
      ctx.fillText('READY', w / 2, h / 2 - h * 0.02);
      ctx.restore();
    }
    // 顶部进度条
    if (!pre && S.audio) {
      const dur = Math.max(S.audio.duration(), S.chart.duration, 1);
      const k = Math.max(0, Math.min(1, t / dur));
      const ctx = rn.ctx;
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.fillRect(0, 0, rn.w, 3);
      ctx.fillStyle = rendererMode === 'phira' ? '#f4f4f4' : S.meta.color;
      ctx.fillRect(0, 0, rn.w * k, 3);
      ctx.restore();
    }
  }

  /* ---------- 判定事件 ---------- */
  const JUDGE_STYLE = {
    perfect: { text: 'PERFECT', color: '#ffe066' },
    good: { text: 'GOOD', color: '#66e0ff' },
    bad: { text: 'BAD', color: '#b08cff' },
    miss: { text: 'MISS', color: '#8b93a7' }
  };

  function handleEvents(evs, t) {
    if (!evs || !evs.length) return;
    const rn = S.render;
    for (let i = 0; i < evs.length; i++) {
      const ev = evs[i];
      const n = ev.note;
      const st = JUDGE_STYLE[ev.grade] || JUDGE_STYLE.miss;

      if ('fx' in ev) {
        if (ev.fx === 'hit' || ev.fx === 'bad') {
          const bad = ev.fx === 'bad';
          const point = R.feedbackPos(S.chart, n, ev.at, rn.view, bad);
          if (bad) rn.badFx(point.x, point.y, point.rot, n);
          else rn.hitFx(point.x, point.y, ev.grade);
        }
        if (ev.sound && !S.audio?.phiraHit?.(n.type)) {
          S.audio?.sfx?.(n.type === 4 ? 'flick' : 'tap');
        }
        continue;
      }
      // Classic feedback follows its original flight-position calculation.
      const p = R.notePos(S.chart, n, Math.max(t, n.time), rn.view);
      rn.burst(p.x, p.y, st.color, ev.grade === 'perfect');

      rn.judgeText = { text: st.text, t: 0, color: st.color };
      if (ev.grade === 'perfect' || ev.grade === 'good') rn.comboPop = 1;

      if (S.audio && S.audio.sfx) {
        if (ev.grade === 'perfect') S.audio.sfx('perfect');
        else if (ev.grade === 'good') S.audio.sfx('tap');
        else if (ev.grade === 'miss') S.audio.sfx('miss');
        else S.audio.sfx('tap');
      }
    }
    S.score = S.chart.result().score;
  }

  /* ---------- 结算 ---------- */
  function finish() {
    endRound();
    S.state = 'result';
    const res = S.chart.result();
    if (!S.usedAuto) saveScore(S.trackId, res);

    const m = S.meta;
    const box = $('#resultBox');
    box.innerHTML =
      '<div class="rs-rank rank-' + res.rank + '">' + res.rank + '</div>' +
      '<div class="rs-title"></div>' +
      '<div class="rs-detail"></div>' +
      '<div class="rs-score">' + String(res.score).padStart(7, '0') + '</div>' +
      '<div class="rs-acc">准确率 ' + (res.acc * 100).toFixed(2) + '%' +
      (res.allPerfect ? ' · <b class="ap">ALL PERFECT</b>'
        : res.fullCombo ? ' · <b class="fc">FULL COMBO</b>' : '') + '</div>' +
      '<div class="rs-grid">' +
      '<div><span>PERFECT</span><b>' + res.counts.perfect + '</b></div>' +
      '<div><span>GOOD</span><b>' + res.counts.good + '</b></div>' +
      '<div><span>BAD</span><b>' + res.counts.bad + '</b></div>' +
      '<div><span>MISS</span><b>' + res.counts.miss + '</b></div>' +
      '<div><span>MAX COMBO</span><b>' + res.maxCombo + '</b></div>' +
      '<div><span>NOTES</span><b>' + res.total + '</b></div>' +
      '</div>' +
      '<div class="rs-actions">' +
      '<button type="button" class="btn ghost" id="rsBack">返回选曲</button>' +
      '<button type="button" class="btn primary" id="rsRetry">再来一次</button>' +
      '</div>';

    $('.rs-title', box).textContent = m.title;
    if (rendererMode === 'phira') {
      const tier = res.allPerfect ? 'phi' : res.fullCombo ? 'FC' : res.rank;
      if (['phi','FC','V','S','A','B','C','F'].includes(tier)) {
        const img = document.createElement('img');
        img.alt = tier;
        const parent = $('.rs-rank',box);
        img.onload = () => { if (parent.isConnected && S.state === 'result') parent.replaceChildren(img); };
        img.src = './skins/phira-0.8.3/rank/' + tier + '.png';
      }
    }
    $('.rs-detail', box).textContent = m.diff + (S.usedAuto ? ' · AUTO（不计纪录）' : '');
    $('#rsBack').addEventListener('click', backToMenu);
    $('#rsRetry').addEventListener('click', function () { startTrack(S.trackId); });

    show('result');
  }

  function backToMenu() {
    endRound();
    S.state = 'menu';
    buildMenu();
    show('menu');
  }

  /* ---------- 输入 ---------- */
  function pauseGame() {
    if (S.state !== 'playing') return;
    S.chart?.clearHeldInputs?.();
    S.state = 'paused';
    S.audio.pause();
    $('#pauseMask').classList.add('on');
  }
  function resumeGame() {
    if (S.state !== 'paused' || document.hidden) return;
    S.hiddenPause = false;
    S.audio.resume();
    S.state = 'playing';
    S.lastWall = performance.now();
    $('#pauseMask').classList.remove('on');
    queueFrame();
  }
  function bindInput() {
    const cv = $('#game');
    const pointers = {};   // pid -> { x, y, moved }

    function pos(ev) {
      const r = cv.getBoundingClientRect();
      const v = S.render.view;
      return { x: (ev.clientX - r.left) * v.w / (r.width || v.w),
               y: (ev.clientY - r.top) * v.h / (r.height || v.h) };
    }

    cv.addEventListener('pointerdown', function (ev) {
      if (S.state !== 'playing') return;
      cv.setPointerCapture && cv.setPointerCapture(ev.pointerId);
      const p = pos(ev);
      pointers[ev.pointerId] = { x: p.x, y: p.y, moved: 0, dyUp: 0 };
      const t = S.audio.now();
      if (t < 0) return;
      handleEvents(S.chart.input('down', ev.pointerId, p.x, p.y, t, S.render.view, { moved: 0 }), t);
    });

    cv.addEventListener('pointermove', function (ev) {
      if (S.state !== 'playing') return;
      const st = pointers[ev.pointerId];
      if (!st) return;
      const p = pos(ev);
      const dx = p.x - st.x, dy = p.y - st.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      st.moved += dist;
      st.dyUp = -dy;
      st.x = p.x; st.y = p.y;
      const t = S.audio.now();
      if (t < 0) return;
      // DRAG 需要持续触发；FLICK 需要足够位移
      handleEvents(S.chart.input('move', ev.pointerId, p.x, p.y, t, S.render.view, {
        moved: st.moved, dyUp: st.dyUp
      }), t);
      st.moved = 0;   // 每帧清零，避免累积误判
    });

    function up(ev) {
      const st = pointers[ev.pointerId];
      delete pointers[ev.pointerId];
      if (S.state !== 'playing') return;
      const t = S.audio.now();
      if (t < 0) return;
      handleEvents(S.chart.input('up', ev.pointerId, 0, 0, t, S.render.view, {}), t);
    }
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', up);

    const hitCodes = new Set(['KeyD','KeyF','KeyJ','KeyK']);
    function editing(target) {
      return target?.isContentEditable || target?.closest?.('input,textarea,select,[role="textbox"]');
    }
    window.addEventListener('keydown', function (ev) {
      if (ev.defaultPrevented || ev.isComposing || ev.ctrlKey || ev.metaKey || ev.altKey || editing(ev.target)) return;
      if (hitCodes.has(ev.code)) {
        if (S.state !== 'playing' || S.auto || S.hiddenPause || document.hidden || !S.chart?.key) return;
        ev.preventDefault();
        if (ev.repeat) return;
        const t=S.audio.now();
        if (t>=0) handleEvents(S.chart.key('down',ev.code,t),t);
        return;
      }
      if (ev.repeat) return;
      if (S.state === 'playing' && (ev.code === 'Space' || ev.code === 'Escape')) {
        ev.preventDefault();
        pauseGame();
      } else if (S.state === 'paused' && (ev.code === 'Space' || ev.code === 'Escape')) {
        ev.preventDefault();
        resumeGame();
      }
      if (ev.code === 'KeyR' && (S.state === 'playing' || S.state === 'paused')) {
        $('#pauseMask').classList.remove('on');
        startTrack(S.trackId);
      }
    });
    window.addEventListener('keyup', function (ev) {
      if (!hitCodes.has(ev.code) || S.state!=='playing' || !S.chart?.key) return;
      const t=S.audio.now();
      handleEvents(S.chart.key('up',ev.code,t),t);
    });
    window.addEventListener('blur', () => S.chart?.clearHeldInputs?.());
  }

  /* ---------- 按钮 ---------- */
  function bindButtons() {
    $('#cachedLibrary').addEventListener('toggle', function () { if (this.open) listSaved(); });
    $('#keepStorage').addEventListener('click',async () => {
      try {
        const storage = window.navigator?.storage;
        const kept = await storage?.persist?.();
        cacheNotice(kept ? '浏览器已允许长期保留本站缓存' : '浏览器未授予长期保留；设备空间不足时缓存可能被清理');
      } catch (_) { cacheNotice('此浏览器无法申请长期保留'); }
    });
    $('#clearImages').addEventListener('click',async () => {
      try {
        const storage = window.caches;
        if (!storage) throw new Error();
        const keys = (await storage.keys()).filter(k=>k.startsWith('phi-web-assets-'));
        await Promise.all(keys.map(k=>storage.delete(k)));
        cacheNotice('资源缓存已清除，已保存的谱面不受影响');
      } catch (_) { cacheNotice('无法清除资源缓存'); }
    });
    if (window.isSecureContext && window.navigator?.serviceWorker) {
      window.navigator.serviceWorker.register('./sw.js').catch(() => cacheNotice('离线页面未就绪，仍可在线演奏'));
    }
    $('#liveLibrary').addEventListener('toggle', function () {
      if (this.open) {
        if (!live.loaded && !live.request) loadLivePage(live.page, live.query);
      } else if (live.request) live.request.abort();
    });
    $('#liveSearch').addEventListener('submit', ev => {
      ev.preventDefault();
      loadLivePage(1, $('#liveQuery').value.trim());
    });
    $('#livePrev').addEventListener('click', () => loadLivePage(live.page-1, live.query));
    $('#liveNext').addEventListener('click', () => loadLivePage(live.page+1, live.query));
    $('#liveRetry').addEventListener('click', () => { if (live.retry) live.retry(); });
    $('#liveCancel').addEventListener('click', () => { if (live.request) live.request.abort(); });
    $('#communityLibrary').addEventListener('toggle', function () {
      if (this.open) {
        if (library.rendered < 0) loadCommunityPage(library.page);
      } else if (library.request) library.request.abort();
    });
    $('#communityPrev').addEventListener('click', () => loadCommunityPage(library.page-1));
    $('#communityNext').addEventListener('click', () => loadCommunityPage(library.page+1));
    $('#communityRetry').addEventListener('click', () => { if (library.retry) library.retry(); });
    let muted = false;
    try { muted = localStorage.getItem('phiweb.muted') === '1'; } catch (_) {}
    function syncMute() {
      A.engine.mute(muted);
      $$('.mute-toggle').forEach(b => {
        b.textContent = muted ? '静音：开' : '静音：关';
        b.setAttribute('aria-pressed', String(muted));
      });
    }
    syncMute();
    $$('.mute-toggle').forEach(b => b.addEventListener('click', function () {
      muted = !muted;
      syncMute();
      try { localStorage.setItem('phiweb.muted', muted ? '1' : '0'); } catch (_) {}
    }));
    $$('[data-difficulty]').forEach(b => b.addEventListener('click', function () {
      difficulty = b.dataset.difficulty;
      featuredStats();
    }));
    $('#startFeatured').addEventListener('click', function () { startTrack(featuredId()); });
    $('#btnPause').addEventListener('click', pauseGame);
    $('#btnAuto').addEventListener('click', function () {
      S.chart?.clearHeldInputs?.();
      S.auto = !S.auto;
      if (S.auto) S.usedAuto = true;
      this.classList.toggle('on', S.auto);
      this.textContent = S.auto ? '自动演奏：开' : '自动演奏：关';
    });
    $('#btnQuit').addEventListener('click', function () {
      $('#pauseMask').classList.remove('on');
      backToMenu();
    });
    $('#btnResume').addEventListener('click', resumeGame);
    $('#btnRestart').addEventListener('click', function () {
      $('#pauseMask').classList.remove('on');
      startTrack(S.trackId);
    });
    $('#btnMenu').addEventListener('click', function () {
      $('#pauseMask').classList.remove('on');
      backToMenu();
    });
    const importButton = $('#importLocalFilesButton');
    const folderInput=$('#importPhiraFolder'), folderButton=$('#importPhiraFolderButton');
    if('webkitdirectory' in folderInput){
      folderButton.addEventListener('click',()=>folderInput.click());
      folderInput.addEventListener('change',async ()=>{
        const files=Array.from(folderInput.files||[]);
        folderInput.value='';
        if(!files.length) return;
        folderButton.disabled=true;
        $('#extraTracks').open=true;
        const status=$('#folderStatus'), failed=$('#folderSkipped'), reasons=$('ul',failed);
        status.hidden=false; failed.hidden=true; reasons.replaceChildren();
        status.textContent='正在检查目录…';
        const meter = beginProgress('正在检查本地谱面目录');
        try {
          await paintProgress();
          const {tracks,skipped}=await window.PhiFolder.scan(files,undefined,
            (ok,no)=>{status.textContent='正在检查目录：可用 '+ok+'，跳过 '+no;});
          const known=new Set(S.importedTracks.map(t=>t.id));
          const added=tracks.filter(t=>!known.has(t.id));
          for(const track of added) S.importedTracks.push(track);
          status.textContent='已添加 '+added.length+' 张谱面 · 已存在 '+(tracks.length-added.length)+' 张 · 跳过 '+skipped.length+' 个谱包';
          for(const {folder,reason} of skipped){
            const li=document.createElement('li'); li.textContent=folder+'：'+reason; reasons.append(li);
          }
          failed.hidden=!skipped.length;
          buildMenu();
        } catch(err){status.textContent=err.message;}
        finally {meter.finish();folderButton.disabled=false;}
      });
    }else {folderButton.hidden=true;folderInput.hidden=true;}
    const importInput = $('#importLocalFiles');
    if (importButton && importInput && window.PhiChartFormat) {
      importButton.addEventListener('click', function () { importInput.click(); });
      importInput.addEventListener('change', async function () {
        const files = Array.prototype.slice.call(importInput.files || []);
        importInput.value = '';
        if (!files.length) return;
        const meter = beginProgress('正在读取本地谱面');
        try {
          await paintProgress();
          const charts = files.filter(f => /\.(pec|txt|json)$/i.test(f.name));
          const byName = new Map(charts.map(f => [f.name, f]));
          if (byName.size !== charts.length) throw Error('有多个同名谱面候选，请只选择一张谱面');
          const choice = await window.PhiChartFormat.select([...byName.keys()],
            name => byName.get(name).text(), name => byName.get(name).size);
          const audio = files.filter(f => /\.(ogg|opus|mp3|wav|m4a|flac)$/i.test(f.name));
          if (audio.length > 1) throw Error('请选择一份与谱面对应的音频');
          const audioFile = audio[0], format = window.PhiChartFormat.labels[choice.format];
          const title = choice.name.replace(/\.(pec|txt|json)$/i, '');
          meter.show('正在解析本地谱面');
          await paintProgress();
          const chart = window.PhiChartFormat.parse(choice, { title, artist: '本地谱面' });
          const colorIndex = S.importedTracks.length % 3;
          const colors = ['#4ff0ff', '#ff5fd2', '#ffd166'];
          const id = 'pec-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
          const meta = {
            title: title,
            artist: audioFile ? audioFile.name : '本地 ' + format + ' 谱面',
            diff: format,
            level: '--',
            bpm: chart.meta.bpm,
            color: colors[colorIndex],
            desc: chart.lines.reduce(function (n, line) { return n + line.notes.length; }, 0) +
              ' 个音符 · ' + (audioFile ? '使用所选本地音频' : '合成伴奏') +
              (chart.warnings && chart.warnings.length ? ' · ' + chart.warnings.join('；') : '')
          };
          S.importedTracks.push({ id: id, meta: meta, chart: chart, audioFile: audioFile || null });
          buildMenu();
          $('#extraTracks').open = true;
        } catch (error) {
          meter.finish();
          window.alert('谱面导入失败：' + (error && error.message ? error.message : '格式无效'));
        } finally {
          meter.finish();
        }
      });
    }
  }

  /* ---------- 启动 ---------- */
  function boot() {
    const selector = $('#rendererMode');
    if (selector) {
      const applyMode = () => {
        if (document.documentElement.setAttribute) document.documentElement.setAttribute('data-renderer',rendererMode);
        selector.value = rendererMode;
      };
      applyMode();
      selector.addEventListener('change', () => {
        rendererMode = selector.value === 'classic' ? 'classic' : 'phira';
        try { localStorage.setItem(RENDER_KEY,rendererMode); } catch (_) {}
        applyMode();
        const notice = $('#rendererStatus'); if (notice) notice.textContent = '';
      });
    }
    buildMenu();
    bindInput();
    bindButtons();
    show('menu');
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        if ((S.state === 'playing' || S.state === 'loading') && !S.hiddenPause) {
          S.hiddenPause = true;
          S.chart?.clearHeldInputs?.();
          if (S.audio && S.audio.pause) S.audio.pause();
        }
        return;
      }
      if (!S.hiddenPause) return;
      S.hiddenPause = false;
      if (S.state === 'playing' || S.state === 'loading') {
        if (S.audio && S.audio.resume) S.audio.resume();
        S.lastWall = performance.now();
        queueFrame();
      }
    });
    window.addEventListener('resize', function () {
      if (S.render) S.render.resize();
    });
    // 调试钩子（仅本地）
    if (/^(127\.0\.0\.1|localhost)$/.test(location.hostname) && location.search.indexOf('test') >= 0) {
      window.__phi = {
        S: S,
        start: startTrack,
        menu: backToMenu,
        finish: finish,
        tick: function (n) {
          for (let i = 0; i < n; i++) {
            const t = S.audio.now();
            if (t > 0) handleEvents(S.chart.tick(t, S.auto, 1 / 60), t);
          }
        },
        chart: function () { return S.chart; },
        render: function () { return S.render; }
      };
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
