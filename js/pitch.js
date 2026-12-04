/* ==========================================================
   pitch.js — YIN 기반 음높이(피치) 검출 + 통계
   외부 라이브러리 없음. 85~600Hz 말소리 범위만 봅니다.
   ========================================================== */
(function () {
  'use strict';

  var AN = (window.AN = window.AN || {});
  var TARGET_SR = 11025;   // 분석용으로 낮춰서 계산량을 줄입니다
  var FMIN = 85;           // Hz
  var FMAX = 600;          // Hz
  var FRAME = 768;         // 분석 창 (샘플)
  var HOP = 128;           // 프레임 간격 (샘플)
  var YIN_THRESHOLD = 0.18;

  /* ---------- 유틸 ---------- */

  function mixdown(buffer) {
    var ch = buffer.numberOfChannels;
    var len = buffer.length;
    var out = new Float32Array(len);
    for (var c = 0; c < ch; c++) {
      var d = buffer.getChannelData(c);
      for (var i = 0; i < len; i++) out[i] += d[i];
    }
    if (ch > 1) {
      for (var j = 0; j < len; j++) out[j] /= ch;
    }
    return out;
  }

  /* 간단한 박스 평균 데시메이션 (F0 검출에는 충분) */
  function decimate(data, srcRate, targetRate) {
    if (srcRate <= targetRate) return { data: data, sr: srcRate };
    var ratio = srcRate / targetRate;
    var n = Math.floor(data.length / ratio);
    var out = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var s = Math.floor(i * ratio);
      var e = Math.min(data.length, Math.floor((i + 1) * ratio));
      var sum = 0;
      for (var j = s; j < e; j++) sum += data[j];
      out[i] = sum / Math.max(1, e - s);
    }
    return { data: out, sr: srcRate / ratio };
  }

  function dbToAmp(db) { return Math.pow(10, db / 20); }

  /* ---------- YIN ---------- */

  /* 누적 평균 정규화 차분 함수에서 기본 주기를 찾습니다. */
  function yinAt(x, offset, sr, tauMin, tauMax, out) {
    var d = out.d || (out.d = new Float32Array(tauMax + 1));
    var running = 0;
    var tau;
    for (tau = 1; tau <= tauMax; tau++) {
      var sum = 0;
      var a = offset;
      var b = offset + tau;
      for (var j = 0; j < FRAME; j++) {
        var diff = x[a + j] - x[b + j];
        sum += diff * diff;
      }
      d[tau] = sum;
      running += sum;
      // 누적 평균 정규화
      out.dp[tau] = running > 0 ? (sum * tau) / running : 1;
    }

    // 임계값 아래로 처음 내려가는 지점
    var best = -1;
    for (tau = tauMin; tau <= tauMax; tau++) {
      if (out.dp[tau] < YIN_THRESHOLD) {
        while (tau + 1 <= tauMax && out.dp[tau + 1] < out.dp[tau]) tau++;
        best = tau;
        break;
      }
    }
    if (best === -1) {
      // 임계값을 못 넘으면 가장 낮은 지점 사용 (약한 신호)
      var minV = 1e9;
      for (tau = tauMin; tau <= tauMax; tau++) {
        if (out.dp[tau] < minV) { minV = out.dp[tau]; best = tau; }
      }
      if (best === -1) return 0;
    }

    // 포물선 보간
    var t0 = best;
    var y0 = out.dp[best];
    if (best > 1 && best < tauMax) {
      var ym = out.dp[best - 1];
      var yp = out.dp[best + 1];
      var denom = 2 * (2 * y0 - ym - yp);
      if (Math.abs(denom) > 1e-9) t0 = best + (yp - ym) / denom;
    }
    var f = sr / t0;
    var conf = 1 - y0;
    if (f < FMIN || f > FMAX) return -f; // 범위 밖도 신뢰도 기록용으로 음수 반환
    return f;
  }

  /* ---------- 후처리 ---------- */

  function median(arr) {
    var a = arr.filter(function (v) { return v > 0; }).sort(function (x, y) { return x - y; });
    if (!a.length) return 0;
    return a[Math.floor(a.length / 2)];
  }

  function smoothPitch(values) {
    // values: Float32Array (0 = 무성음)
    var n = values.length;
    var out = new Float32Array(n);
    var i, k;

    // 1) 옥타브 점프 보정 — 국소 중앙값의 1.8배/0.55배면 옥타브 오검출로 보고 고칩니다
    var tmp = Float32Array.from(values);
    for (i = 0; i < n; i++) {
      if (values[i] <= 0) continue;
      var win = [];
      for (k = Math.max(0, i - 3); k <= Math.min(n - 1, i + 3); k++) {
        if (values[k] > 0) win.push(values[k]);
      }
      var m = median(win);
      if (!m) { tmp[i] = values[i]; continue; }
      var f = values[i];
      if (f > m * 1.7 && f / 2 >= FMIN) f = f / 2;
      else if (f < m * 0.58 && f * 2 <= FMAX) f = f * 2;
      tmp[i] = f;
    }

    // 2) 5프레임 중앙값 필터 (튀는 값 제거, 무성음은 그대로 둠)
    for (i = 0; i < n; i++) {
      if (tmp[i] <= 0) { out[i] = 0; continue; }
      var w = [];
      for (k = Math.max(0, i - 2); k <= Math.min(n - 1, i + 2); k++) {
        if (tmp[k] > 0) w.push(tmp[k]);
      }
      out[i] = median(w) || tmp[i];
    }
    return out;
  }

  /* ---------- 공개 API ---------- */

  function analyze(buffer, opts) {
    opts = opts || {};
    var start = opts.start || 0;     // 초
    var end = opts.end || buffer.duration;
    var mono = mixdown(buffer);

    // 구간 자르기
    var s0 = Math.max(0, Math.floor(start * buffer.sampleRate));
    var s1 = Math.min(mono.length, Math.ceil(end * buffer.sampleRate));
    var slice = mono.subarray(s0, s1);

    var dec = decimate(slice, buffer.sampleRate, TARGET_SR);
    var x = dec.data;
    var sr = dec.sr;

    var tauMin = Math.max(2, Math.floor(sr / FMAX));
    var tauMax = Math.min(Math.floor(sr / FMIN), Math.floor(FRAME - 8), Math.max(4, x.length - FRAME - 1));
    if (x.length < FRAME + tauMax + 4) {
      // 아주 짧은 클립: 창을 줄여서라도 한두 프레임은 봅니다
      return { points: [], stats: computeStats([], end - start), sampleRate: sr, hop: HOP / sr, range: [start, end], tooShort: true };
    }

    // 전체 레벨 기준으로 무음 게이트 설정
    var peak = 0, rmsAll = 0;
    for (var i = 0; i < x.length; i++) {
      var v = Math.abs(x[i]);
      if (v > peak) peak = v;
      rmsAll += x[i] * x[i];
    }
    rmsAll = Math.sqrt(rmsAll / Math.max(1, x.length));
    var gate = Math.max(peak * 0.022, dbToAmp(-52), rmsAll * 0.16);

    var frames = [];
    var scratch = { d: null, dp: new Float32Array(tauMax + 2) };
    var total = Math.max(0, x.length - FRAME - tauMax);

    for (var off = 0; off < total; off += HOP) {
      // 프레임 RMS
      var e = 0;
      for (var j = 0; j < FRAME; j++) e += x[off + j] * x[off + j];
      var rms = Math.sqrt(e / FRAME);
      var f = 0;
      if (rms >= gate) {
        var r = yinAt(x, off, sr, tauMin, tauMax, scratch);
        if (r > 0) f = r; // 음수 = 범위 밖
      }
      frames.push({ t: (s0 / buffer.sampleRate) + (off / sr), f: f });
    }

    var freqs = new Float32Array(frames.length);
    for (var k = 0; k < frames.length; k++) freqs[k] = frames[k].f;
    var smoothed = smoothPitch(freqs);

    var points = new Array(frames.length);
    for (var m = 0; m < frames.length; m++) {
      points[m] = { t: frames[m].t, f: smoothed[m] };
    }

    var stats = computeStats(points, end - start, HOP / sr);
    return { points: points, stats: stats, sampleRate: sr, hop: HOP / sr, range: [start, end] };
  }

  function computeSorted(list) {
    var arr = list.slice().sort(function (a, b) { return a - b; });
    return arr;
  }

  function pct(sorted, p) {
    if (!sorted.length) return 0;
    var idx = (sorted.length - 1) * p;
    var lo = Math.floor(idx), hi = Math.ceil(idx);
    if (lo === hi) return sorted[lo];
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
  }

  function computeStats(points, spanSeconds, hopSeconds) {
    var st = [];
    var voiced = 0;
    for (var i = 0; i < points.length; i++) {
      if (points[i].f > 0) {
        voiced++;
        st.push(12 * Math.log2(points[i].f / 440)); // 세미톤(440 기준)
      }
    }
    var out = {
      frames: points.length,
      voicedFrames: voiced,
      voicedRatio: points.length ? voiced / points.length : 0,
      spanSeconds: spanSeconds,
      meanHz: 0,
      medianHz: 0,
      lowHz: 0,
      highHz: 0,
      rangeSemitones: 0,
      voicedSeconds: 0
    };
    if (!st.length) return out;

    var sorted = computeSorted(st);
    var meanSemi = 0;
    for (var k = 0; k < st.length; k++) meanSemi += st[k];
    meanSemi /= st.length;

    var lowSemi = pct(sorted, 0.10);
    var highSemi = pct(sorted, 0.90);
    var medSemi = pct(sorted, 0.5);

    out.meanHz = 440 * Math.pow(2, meanSemi / 12);
    out.medianHz = 440 * Math.pow(2, medSemi / 12);
    out.lowHz = 440 * Math.pow(2, lowSemi / 12);
    out.highHz = 440 * Math.pow(2, highSemi / 12);
    out.rangeSemitones = highSemi - lowSemi;
    out.voicedSeconds = voiced * (hopSeconds || (points.length ? spanSeconds / points.length : 0));
    return out;
  }

  AN.pitch = {
    analyze: analyze,
    computeStats: computeStats,
    mixdown: mixdown,
    FMIN: FMIN,
    FMAX: FMAX
  };
})();
