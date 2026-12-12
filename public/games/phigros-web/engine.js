/* ============================================================
 * Phigros Web · engine.js
 * 谱面数据模型 + 判定核心（无渲染、无音频，便于单测）
 *
 * 坐标规范（与 Phigros 官方一致）
 *  · 「宽度单位」= 0.05625 × 渲染宽度  → positionX=±8 约到屏幕边缘
 *  · 「高度单位」= 0.6    × 渲染高度
 *  · 判定线自带 (x, y, rotate, alpha)，x/y ∈ [-1, 1] 为半屏比例
 *
 * 判定思路：把指针坐标反变换到判定线局部系，
 *   横向 → positionX，纵向 → 时间差，于是「点了哪个 Note」纯属几何问题，
 *   与 Note 是否已经渲染过、渲染在几帧上完全无关（不会因掉帧误判）。
 * ============================================================ */
(function (root) {
  'use strict';

  /* ---------- 常量 ---------- */
  const C = {
    PERFECT: 0.080,     // ±80ms
    GOOD: 0.160,        // ±160ms
    BAD: 0.180,         // ±180ms（不给分、断连）
    HIT_WIDTH: 0.90,    // 横向判定半径（宽度单位）
    SPEED_K: 0.52,      // 高度单位 → 每秒下落比例的系数
    W_UNIT: 0.05625,
    H_UNIT: 0.6,
    HOLD_TAIL_GRACE: 0.12,  // 长条尾判宽限
    NOTE: { TAP: 1, DRAG: 2, HOLD: 3, FLICK: 4 }
  };

  /* ---------- Note ---------- */
  function Note(o) {
    this.type = o.type | 0;
    this.time = +o.time;                       // 秒
    this.holdTime = +(o.holdTime || 0);        // 秒（仅 hold）
    this.positionX = +o.positionX;
    this.speed = o.speed == null ? 1 : +o.speed;
    this.floorPosition = Number.isFinite(o.floorPosition) ? o.floorPosition : null;
    this.above = o.above !== false;
    this.line = o.line | 0;
    this.state = 0;      // 0 待打 / 1 命中 / 2 已判失败
    this.judge = '';     // perfect / good / bad / miss
    this.holdActive = false;
    this.holdStart = 0;
    this.holdDone = 0;   // 已按住的秒数
    this.holdKey = 0;    // 按住它的指针 id
  }
  Note.prototype.endTime = function () {
    return this.time + this.holdTime;
  };

  /* ---------- JudgeLine ---------- */
  function JudgeLine(o, idx, chartOffset) {
    this.idx = idx;
    this.bpm = +o.bpm || 120;
    // 保留谱面构建器塞进来的 Note（早期版本这里直接置空，导致整张谱面 0 音符）
    this.notes = (o.notes || []).map(function (n) {
      if (n instanceof Note) { n.line = idx; return n; }
      const nn = new Note(n);
      nn.line = idx;
      return nn;
    });
    this.moves = sortEvents(o.moves);
    this.rotates = sortEvents(o.rotates);
    this.alphas = sortEvents(o.alphas);
    this.scroll = Array.isArray(o.scrollEvents) ? sortEvents(o.scrollEvents) : null;
    if (this.scroll) {
      let floor = 0;
      const origin = Number.isFinite(chartOffset) ? chartOffset : 0;
      this.scroll = this.scroll.filter(e => e.endTime >= origin).map(e => {
        const segment = { ...e, startTime: Math.max(e.startTime, origin), floor };
        floor = Math.fround(floor + (segment.endTime - segment.startTime) * segment.value);
        return segment;
      });
    }
    // 运行态
    this.x = 0; this.y = 0; this.rot = 0; this.alpha = 1;
    this._applyAt(0);
  }

  function sortEvents(list) {
    return (list || []).slice().sort((a, b) => a.startTime - b.startTime);
  }
  function eventIndex(list, t) {
    let lo = 0, hi = list.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (list[mid].startTime <= t) lo = mid + 1;
      else hi = mid;
    }
    return lo - 1;
  }
  function eventProgress(e, t) {
    if (t < e.startTime) return 0;
    if (t >= e.endTime) return 1;
    return (t - e.startTime) / (e.endTime - e.startTime);
  }
  function lerp(from, to, t) {
    return t === 0 ? from : t === 1 ? to : from + (to - from) * t;
  }

  JudgeLine.prototype._applyAt = function (t) {
    const mv = this.moves, rt = this.rotates, al = this.alphas;
    if (mv.length) {
      const e = mv[Math.max(0, eventIndex(mv, t))];
      const k = eventProgress(e, t);
      this.x = lerp(e.x0, e.x1, k);
      this.y = lerp(e.y0, e.y1, k);
    }
    if (rt.length) {
      const e = rt[Math.max(0, eventIndex(rt, t))];
      this.rot = lerp(e.from, e.to, eventProgress(e, t));
    }
    if (al.length) {
      const e = al[Math.max(0, eventIndex(al, t))];
      this.alpha = lerp(e.from, e.to, eventProgress(e, t));
    }
  };
  JudgeLine.prototype.update = function (t) { this._applyAt(t); };

  JudgeLine.prototype.floorAt = function (t) {
    if (!this.scroll) return 0;
    const i = eventIndex(this.scroll, t);
    if (i < 0) return 0;
    const e = this.scroll[i];
    return e.floor + (Math.min(t, e.endTime) - e.startTime) * e.value;
  };

  JudgeLine.prototype.noteOffset = function (n, t, floor) {
    const hold = n.type === C.NOTE.HOLD;
    if (hold && t >= n.time) return 0;
    if (!this.scroll) return (n.time - t) * Math.max(0.35, n.speed) * C.SPEED_K;
    const noteFloor = n.floorPosition === null ? this.floorAt(n.time) : n.floorPosition;
    const dist = noteFloor - (floor === undefined ? this.floorAt(t) : floor);
    return hold ? dist : dist * n.speed;
  };

  JudgeLine.prototype.holdLength = function (n, t) {
    const remaining = Math.max(0, n.endTime() - Math.max(t, n.time));
    return remaining * (this.scroll ? n.speed : Math.max(0.35, n.speed) * C.SPEED_K);
  };

  /* ---------- Chart ---------- */
  function Chart(def) {
    this.meta = def.meta || {};
    const offset = this.meta.offset;
    this.lines = (def.lines || []).map(function (l, i) { return new JudgeLine(l, i, offset); });
    this.duration = +def.duration || 0;
    this.notes = [];
    const self = this;
    this.lines.forEach(function (line, li) {
      line.notes.forEach(function (n) { self.notes.push(n); });
    });
    this.notes.sort(function (a, b) { return a.time - b.time || a.positionX - b.positionX; });
    this.total = this.notes.length;
    this.reset();
  }

  Chart.prototype.reset = function () {
    this.combo = 0;
    this.maxCombo = 0;
    this.counts = { perfect: 0, good: 0, bad: 0, miss: 0 };
    this.judged = 0;
    this.pointer = 0;      // 早退指针：下一个待判定 note 的下标（用于快速 miss 检测）
    this.notes.forEach(function (n) {
      n.state = 0; n.judge = ''; n.holdActive = false; n.holdDone = 0; n.holdKey = 0;
    });
    this.lines.forEach(function (l) { l.update(0); });
  };

  /* ---------- 几何：屏幕坐标 ↔ 判定线局部系 ---------- */
  // 返回 { u: 横向偏移(宽度单位), v: 纵向偏移(高度单位), ok }
  Chart.prototype.toLocal = function (line, px, py, view) {
    const cx = view.cx + line.x * view.halfW;
    const cy = view.cy + line.y * view.halfH;
    const dx = px - cx, dy = py - cy;
    const a = -line.rot * Math.PI / 180;
    const ca = Math.cos(a), sa = Math.sin(a);
    const lx = dx * ca - dy * sa;
    const ly = dx * sa + dy * ca;     // 屏幕向下为正
    return {
      u: lx / (C.W_UNIT * view.w),
      v: -ly / (C.H_UNIT * view.h),   // 向上为正 = above 方向
      dist: Math.abs(ly)
    };
  };

  /* ---------- 判定窗口 ---------- */
  function gradeOf(dt) {
    const ad = Math.abs(dt);
    if (ad <= C.PERFECT) return 'perfect';
    if (ad <= C.GOOD) return 'good';
    if (ad <= C.BAD) return 'bad';
    return 'miss';
  }
  Chart.prototype.grade = gradeOf;
  Chart.prototype.GRADE = C;

  /* ---------- 击中一个 Note ---------- */
  Chart.prototype._applyJudge = function (n, g, out) {
    n.judge = g;
    n.state = (g === 'miss' || g === 'bad') ? 2 : 1;
    if (g === 'perfect' || g === 'good') {
      this.combo++;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
      this.counts[g]++;
    } else {
      this.combo = 0;
      this.counts[g]++;
    }
    this.judged++;
    if (out) out.push({ note: n, grade: g, combo: this.combo });
  };

  /* ---------- 指针按下 / 移动 ---------- */
  /**
   * @param {string} phase 'down' | 'move' | 'up'
   * @param {number} pid   指针 id
   * @param {number} px,py 屏幕坐标（CSS 像素）
   * @param {number} t     当前曲内时间（秒）
   * @param {object} view  { w, h, cx, cy, halfW, halfH }
   * @param {object} opt   { moved: 本次移动的屏幕距离, dyUp: 向上分量 }
   */
  Chart.prototype.input = function (phase, pid, px, py, t, view, opt) {
    const events = [];
    opt = opt || {};
    const notes = this.notes;

    if (phase === 'up') {
      const releasedAt = Number.isFinite(t) ? t : 0;
      // 松手：检查是否打断了正在按的 hold
      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        if (n.type === C.NOTE.HOLD && n.state === 1 && n.holdActive && n.holdKey === pid) {
          n.holdActive = false;
          n.holdKey = 0;
          n.holdDone = Math.max(0, releasedAt - n.holdStart);
          // 松手时用事件时间结算，避免漏掉尾判帧；尾判宽限内完成，否则只记一次 Bad。
          this._applyJudge(n, n.holdDone >= n.holdTime - C.HOLD_TAIL_GRACE ? 'perfect' : 'bad', events);
        }
      }
      return events;
    }

    // 找到所有候选（该线、横向命中、时间窗内）
    let best = null, bestScore = 1e9;
    for (let li = 0; li < this.lines.length; li++) {
      const line = this.lines[li];
      if (!line.scroll && line.alpha < 0.05) continue;
      const loc = this.toLocal(line, px, py, view);
      // 只跳过明显在谱面外的点击（±8 是谱面横向范围）；精确命中由下方 du 判断
      if (Math.abs(loc.u) > 9) continue;
      // 纵向：note 的高度 → 时间差
      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        // 已判定的 TAP / DRAG / FLICK 不能因连续 pointermove 再次计分。
        if (n.line !== li || n.state !== 0) continue;
        const dt = n.time - t;
        // 用真实时间判分（更稳定），屏幕位置只做「选哪个」的权重
        const ad = Math.abs(dt);
        if (ad > C.BAD) continue;
        if (!line.scroll && loc.v * (n.above ? 1 : -1) < -1e-6) continue;
        const du = Math.abs(n.positionX - loc.u);
        if (du > C.HIT_WIDTH) continue;
        // 综合分：时间为主、横向为辅
        const score = ad * 10 + du;
        if (score < bestScore) { bestScore = score; best = n; }
      }
    }

    if (!best) return events;

    // 类型特化
    if (best.type === C.NOTE.FLICK) {
      if (phase !== 'move' || (opt.moved || 0) < 24) return events;
    } else if (best.type === C.NOTE.HOLD) {
      if (phase !== 'down') return events;
      best.holdActive = true;
      best.holdKey = pid;
      best.holdStart = t;
      best.judge = 'perfect';
      best.state = 1;
      // Hold 只在尾判完成时计为一个音符，开头按下不提前给分。
      events.push({ note: best, grade: 'perfect', combo: this.combo, holdStart: true });
      return events;
    } else if (best.type === C.NOTE.DRAG) {
      // 拖动音符：命中窗口放宽
      const g = Math.abs(best.time - t) <= C.GOOD ? 'perfect' : 'good';
      this._applyJudge(best, g, events);
      return events;
    }

    const g = gradeOf(best.time - t);
    if (g === 'miss') return events;   // 不在窗内不处理
    this._applyJudge(best, g, events);
    return events;
  };

  /* ---------- 每帧推进 ---------- */
  /**
   * @param {number} t 当前曲内时间
   * @param {boolean} auto 自动模式（演示/挂机）
   * @param {number} dts 距上一帧的秒数
   */
  Chart.prototype.tick = function (t, auto, dts) {
    const events = [];
    const notes = this.notes;
    dts = dts || 0;

    for (let li = 0; li < this.lines.length; li++) this.lines[li].update(t);

    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];

      // 长条：结算按住进度
      if (n.type === C.NOTE.HOLD && n.state === 1 && n.holdActive) {
        n.holdDone = t - n.holdStart;
        if (n.holdDone >= n.holdTime - C.HOLD_TAIL_GRACE) {
          n.holdActive = false;
          n.holdKey = 0;
          this._applyJudge(n, 'perfect', events);
          events[events.length - 1].holdEnd = true;
        }
        continue;
      }

      if (n.state !== 0) continue;

      // 自动模式：到点直接 perfect
      if (auto) {
        if (t >= n.time) {
          if (n.type === C.NOTE.HOLD) {
            n.state = 1; n.holdActive = true; n.holdStart = t; n.holdKey = -1;
            events.push({ note: n, grade: 'perfect', combo: this.combo, holdStart: true });
          } else {
            this._applyJudge(n, 'perfect', events);
          }
        }
        continue;
      }

      // 超时未打 → miss
      const limit = n.time + C.BAD;
      if (t > limit) {
        this._applyJudge(n, 'miss', events);
      }
    }
    return events;
  };

  /* ---------- 分数（Phigros 100 万制）---------- */
  Chart.prototype.result = function () {
    const total = this.total || 1;
    const acc = (this.counts.perfect + this.counts.good * 0.65) / total;
    const base = 900000 * acc;
    const comboPart = 100000 * (this.maxCombo / total);
    const score = Math.round(Math.max(0, Math.min(1000000, base + comboPart)));
    let rank = 'F';
    if (score >= 1000000) rank = 'Phi';
    else if (score >= 960000) rank = 'V';
    else if (score >= 920000) rank = 'S';
    else if (score >= 880000) rank = 'A';
    else if (score >= 820000) rank = 'B';
    else if (score >= 700000) rank = 'C';
    return {
      score: score,
      rank: rank,
      acc: acc,
      maxCombo: this.maxCombo,
      counts: this.counts,
      total: this.total,
      fullCombo: this.counts.miss === 0 && this.counts.bad === 0,
      allPerfect: this.counts.perfect === this.total
    };
  };

  /* ---------- 谱面构建工具（供 charts.js 使用）---------- */
  const Builder = {
    note: function (type, time, positionX, opt) {
      opt = opt || {};
      return new Note({
        type: type, time: time, positionX: positionX,
        holdTime: opt.holdTime || 0,
        speed: opt.speed == null ? 1 : opt.speed,
        above: opt.above !== false,
        line: opt.line | 0
      });
    },
    line: function (o) {
      o = o || {};
      return {
        bpm: o.bpm || 120,
        notes: [],
        moves: o.moves || [],
        rotates: o.rotates || [],
        alphas: o.alphas || []
      };
    },
    // 便捷事件构造
    mv: function (t0, t1, x0, y0, x1, y1) {
      return { startTime: t0, endTime: t1, x0: x0, y0: y0, x1: x1, y1: y1 };
    },
    rt: function (t0, t1, a0, a1) {
      return { startTime: t0, endTime: t1, from: a0, to: a1 };
    },
    al: function (t0, t1, a0, a1) {
      return { startTime: t0, endTime: t1, from: a0, to: a1 };
    }
  };

  /* ---------- 导出 ---------- */
  root.PhiEngine = {
    Chart: Chart,
    JudgeLine: JudgeLine,
    Note: Note,
    Builder: Builder,
    CONST: C,
    gradeOf: gradeOf
  };
})(typeof window !== 'undefined' ? window : globalThis);
