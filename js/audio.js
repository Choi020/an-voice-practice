/* ==========================================================
   audio.js — 오디오 디코딩 · 무음 자르기 · WAV 변환 · 녹음 · 저장(IndexedDB)
   외부 라이브러리 없음. iOS Safari(MediaRecorder MP4) 대응.
   ========================================================== */
(function () {
  'use strict';

  var AN = (window.AN = window.AN || {});

  var ctx = null;
  function getCtx() {
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
    }
    return ctx;
  }
  function resumeCtx() {
    var c = getCtx();
    if (c.state === 'suspended' && c.resume) return c.resume();
    return Promise.resolve();
  }

  /* ---------------- 파일 → ArrayBuffer ---------------- */
  function blobToArrayBuffer(blob) {
    if (blob.arrayBuffer) return blob.arrayBuffer();
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () { res(fr.result); };
      fr.onerror = function () { rej(fr.error || new Error('파일을 읽지 못했어요')); };
      fr.readAsArrayBuffer(blob);
    });
  }

  function decodeArrayBuffer(ab) {
    var c = getCtx();
    return new Promise(function (res, rej) {
      var done = false;
      function ok(buf) { if (!done) { done = true; res(buf); } }
      function fail(err) { if (!done) { done = true; rej(err || new Error('디코딩 실패')); } }
      var ret;
      try {
        ret = c.decodeAudioData(ab, ok, fail);
      } catch (e) {
        fail(e);
        return;
      }
      if (ret && typeof ret.then === 'function') ret.then(ok, fail);
    });
  }

  /* 비디오/오디오 엘리먼트로 재생하면서 소리를 PCM으로 캡처 (decodeAudioData 실패 시) */
  function captureFromMediaElement(file, onProgress) {
    return new Promise(function (resolve, reject) {
      var c = getCtx();
      var url = URL.createObjectURL(file);
      var isVideo = /^video\//.test(file.type) || /\.(mp4|mov|m4v)$/i.test(file.name || '');
      var el = document.createElement(isVideo ? 'video' : 'audio');
      el.preload = 'auto';
      el.playsInline = true;
      el.setAttribute('playsinline', '');
      el.src = url;
      el.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0';

      var sp = null, src = null, silent = null, chunks = [], closed = false;

      function cleanup() {
        if (closed) return;
        closed = true;
        try { sp && sp.disconnect(); } catch (e) {}
        try { src && src.disconnect(); } catch (e) {}
        try { silent && silent.disconnect(); } catch (e) {}
        try { el.pause(); } catch (e) {}
        el.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 500);
      }

      el.addEventListener('error', function () {
        cleanup();
        reject(new Error('이 파일의 소리를 읽지 못했어요'));
      });

      el.addEventListener('loadedmetadata', function () {
        document.body.appendChild(el);
        try {
          src = c.createMediaElementSource(el);
          sp = c.createScriptProcessor(4096, 1, 1);
          silent = c.createGain();
          silent.gain.value = 0;
          src.connect(sp);
          sp.connect(silent);
          silent.connect(c.destination);
          sp.onaudioprocess = function (e) {
            chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
            if (onProgress && el.duration) {
              onProgress(Math.min(1, el.currentTime / el.duration));
            }
          };
        } catch (err) {
          cleanup();
          reject(err);
          return;
        }

        var t0 = Date.now();
        var guard = setInterval(function () {
          if (Date.now() - t0 > 15 * 60 * 1000) {
            clearInterval(guard);
            cleanup();
            reject(new Error('캡처 시간이 너무 길어요'));
          }
        }, 2000);

        el.addEventListener('ended', function () {
          clearInterval(guard);
          var total = 0;
          for (var i = 0; i < chunks.length; i++) total += chunks[i].length;
          if (!total) { cleanup(); reject(new Error('캡처된 소리가 없어요')); return; }
          var buf = c.createBuffer(1, total, c.sampleRate);
          var data = buf.getChannelData(0);
          var off = 0;
          for (var k = 0; k < chunks.length; k++) {
            data.set(chunks[k], off);
            off += chunks[k].length;
          }
          cleanup();
          resolve(buf);
        }, { once: true });

        c.resume && c.resume();
        var p = el.play();
        if (p && p.catch) p.catch(function () { clearInterval(guard); cleanup(); reject(new Error('재생이 막혔어요')); });
      }, { once: true });
    });
  }

  async function decodeFile(file, onProgress) {
    var ab = await blobToArrayBuffer(file);
    try {
      return await decodeArrayBuffer(ab.slice(0));
    } catch (err) {
      // MP4/MOV 처럼 바로 디코딩이 안 되는 파일은 재생 캡처로 시도
      return await captureFromMediaElement(file, onProgress);
    }
  }

  /* ---------------- 무음 자르기 ---------------- */
  function trimSilence(buffer, opts) {
    opts = opts || {};
    var lead = opts.lead != null ? opts.lead : 0.08;   // 목소리 시작 앞 여유
    var tail = opts.tail != null ? opts.tail : 0.18;   // 끝 뒤 여유
    var sr = buffer.sampleRate;
    var mono = AN.pitch.mixdown(buffer);
    var win = Math.max(1, Math.round(sr * 0.02));
    var n = Math.floor(mono.length / win);
    if (n < 3) return { buffer: buffer, trimmed: false, start: 0, end: buffer.duration };

    var rms = new Float32Array(n);
    var peak = 0;
    for (var i = 0; i < n; i++) {
      var s = 0;
      for (var j = 0; j < win; j++) {
        var v = mono[i * win + j];
        s += v * v;
      }
      rms[i] = Math.sqrt(s / win);
      if (rms[i] > peak) peak = rms[i];
    }
    if (peak < 0.002) return { buffer: buffer, trimmed: false, start: 0, end: buffer.duration };

    var th = Math.max(peak * 0.045, 0.0035);
    var first = -1, last = -1;
    for (i = 0; i < n; i++) { if (rms[i] >= th) { first = i; break; } }
    for (i = n - 1; i >= 0; i--) { if (rms[i] >= th) { last = i; break; } }
    if (first < 0 || last < first) return { buffer: buffer, trimmed: false, start: 0, end: buffer.duration };

    var startS = Math.max(0, first * win - Math.round(lead * sr));
    var endS = Math.min(mono.length, (last + 1) * win + Math.round(tail * sr));
    if (endS - startS < sr * 0.1) return { buffer: buffer, trimmed: false, start: 0, end: buffer.duration };
    if (startS <= 0 && endS >= mono.length) {
      return { buffer: buffer, trimmed: false, start: 0, end: buffer.duration };
    }

    var c = buffer.context || getCtx();
    var out = c.createBuffer(buffer.numberOfChannels, endS - startS, sr);
    for (var ch = 0; ch < buffer.numberOfChannels; ch++) {
      out.copyToChannel(buffer.getChannelData(ch).subarray(startS, endS), ch);
    }
    return { buffer: out, trimmed: true, start: startS / sr, end: endS / sr };
  }

  /* ---------------- WAV 인코딩 (16bit PCM 모노) ---------------- */
  function toWav(buffer) {
    var mono = AN.pitch.mixdown(buffer);
    var len = mono.length;
    var sr = Math.round(buffer.sampleRate);
    var bytes = 44 + len * 2;
    var ab = new ArrayBuffer(bytes);
    var view = new DataView(ab);
    function str(o, s) { for (var i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); }
    str(0, 'RIFF');
    view.setUint32(4, bytes - 8, true);
    str(8, 'WAVE');
    str(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sr, true);
    view.setUint32(28, sr * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    str(36, 'data');
    view.setUint32(40, len * 2, true);
    var off = 44;
    for (var i = 0; i < len; i++) {
      var s = Math.max(-1, Math.min(1, mono[i]));
      view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      off += 2;
    }
    return new Blob([ab], { type: 'audio/wav' });
  }

  /* ---------------- 녹음 ---------------- */
  var MIME_CANDIDATES = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/ogg;codecs=opus'
  ];

  function pickMime() {
    if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return '';
    for (var i = 0; i < MIME_CANDIDATES.length; i++) {
      if (MediaRecorder.isTypeSupported(MIME_CANDIDATES[i])) return MIME_CANDIDATES[i];
    }
    return '';
  }

  async function startRecording(onLevel, onTick) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('이 브라우저에서는 마이크 녹음을 쓸 수 없어요. 파일을 올려 주세요.');
    }
    var stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1
        },
        video: false
      });
    } catch (e) {
      // 제약을 못 맞추면 기본값으로 한 번 더
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    }

    var c = getCtx();
    await resumeCtx();

    var src = c.createMediaStreamSource(stream);
    var analyser = c.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.6;
    src.connect(analyser);
    var timeBuf = new Float32Array(analyser.fftSize);

    var mime = pickMime();
    var mode = 'mediarecorder';
    var mr = null;
    var chunks = [];
    var wavChunks = [];
    var wavLength = 0;
    var stopped = false;
    var startedAt = Date.now();
    var stopResolvers = [];
    var stoppedPromise = new Promise(function (res) { stopResolvers.push(res); });

    // 항상 WAV 백업으로도 동시에 받아 둡니다.
    // (MediaRecorder가 빈 결과를 주거나, iOS에서 만든 mp4를 디코딩하지 못할 때 구제)
    var sp = c.createScriptProcessor(4096, 1, 1);
    var silentGain = c.createGain();
    silentGain.gain.value = 0;
    src.connect(sp);
    sp.connect(silentGain);
    silentGain.connect(c.destination);
    sp.onaudioprocess = function (e) {
      var d = new Float32Array(e.inputBuffer.getChannelData(0));
      wavChunks.push(d);
      wavLength += d.length;
    };

    if (window.MediaRecorder) {
      try {
        mr = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
        mr.ondataavailable = function (e) {
          if (e.data && e.data.size > 0) chunks.push(e.data);
        };
        // Safari의 mp4 녹음은 조각(timeslice)을 합쳐도 재생이 안 되는 경우가 있어
        // mp4일 때는 한 번에 받습니다.
        if (/mp4/i.test(mr.mimeType || mime || '')) mr.start();
        else mr.start(200);
      } catch (e) {
        mr = null;
      }
    }
    if (!mr) mode = 'wav';

    // 레벨 미터 + 타이머
    var rafId = 0, tickId = 0;
    function loop() {
      analyser.getFloatTimeDomainData(timeBuf);
      var sum = 0;
      for (var i = 0; i < timeBuf.length; i++) sum += timeBuf[i] * timeBuf[i];
      var rms = Math.sqrt(sum / timeBuf.length);
      var db = 20 * Math.log10(rms || 1e-6);
      var level = Math.max(0, Math.min(1, (db + 55) / 50));
      if (onLevel) onLevel(level, db);
      if (!stopped) rafId = requestAnimationFrame(loop);
    }

    if (onTick) {
      tickId = setInterval(function () {
        if (stopped) return;
        onTick((Date.now() - startedAt) / 1000);
      }, 100);
    }

    function cleanupStream() {
      try { src.disconnect(); } catch (e) {}
      try { analyser.disconnect(); } catch (e) {}
      try { sp.disconnect(); } catch (e) {}
      try { silentGain.disconnect(); } catch (e) {}
      if (stream && stream.getTracks) {
        stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
      }
      if (rafId) cancelAnimationFrame(rafId);
      if (tickId) clearInterval(tickId);
    }

    function buildWavBlob() {
      if (!wavLength) return null;
      try {
        var c2 = getCtx();
        var buf = c2.createBuffer(1, wavLength, c2.sampleRate);
        var data = buf.getChannelData(0);
        var off = 0;
        for (var i = 0; i < wavChunks.length; i++) {
          data.set(wavChunks[i], off);
          off += wavChunks[i].length;
        }
        return toWav(buf);
      } catch (e) {
        return null;
      }
    }

    function finish(blob, actualMime, wavBlob) {
      cleanupStream();
      stopped = true;
      var duration = (Date.now() - startedAt) / 1000;
      var result = {
        blob: blob,
        mime: actualMime || (blob && blob.type) || 'audio/wav',
        duration: duration,
        mode: mode,
        wavBlob: wavBlob || null
      };
      stopResolvers.forEach(function (r) { r(result); });
      stopResolvers = [];
    }

    function stop() {
      if (stopped) return stoppedPromise;
      stopped = true;

      if (mr && mr.state !== 'inactive') {
        return new Promise(function (resolve) {
          mr.addEventListener('stop', function onStop() {
            mr.removeEventListener('stop', onStop);
            var type = mr.mimeType || mime || 'audio/mp4';
            var wav = buildWavBlob();
            if (chunks.length) {
              finish(new Blob(chunks, { type: type }), type, wav);
            } else if (wav) {
              mode = 'wav';
              finish(wav, 'audio/wav', null);
            } else {
              finish(new Blob([], { type: type }), type, null);
            }
            resolve();
          }, { once: true });
          try {
            mr.stop();
          } catch (e) {
            var w = buildWavBlob();
            if (w) { mode = 'wav'; finish(w, 'audio/wav', null); }
            else finish(new Blob([], { type: 'audio/mp4' }), 'audio/mp4', null);
            resolve();
          }
        }).then(function () { return stoppedPromise; });
      }

      var wavOnly = buildWavBlob();
      if (wavOnly) {
        mode = 'wav';
        finish(wavOnly, 'audio/wav', null);
        return stoppedPromise;
      }
      finish(new Blob([], { type: 'audio/wav' }), 'audio/wav', null);
      return stoppedPromise;
    }

    function cancel() {
      stopped = true;
      try { if (mr && mr.state !== 'inactive') mr.stop(); } catch (e) {}
      cleanupStream();
      stopResolvers.forEach(function (r) { r(null); });
      stopResolvers = [];
    }

    loop();

    return {
      mode: mode,
      mime: mr ? (mr.mimeType || mime) : 'audio/wav',
      stop: stop,
      cancel: cancel,
      getElapsed: function () { return (Date.now() - startedAt) / 1000; }
    };
  }

  /* ---------------- IndexedDB ---------------- */
  var DB_NAME = 'an-voice-studio';
  var STORE = 'clips';
  var dbPromise = null;
  var memStore = new Map();
  var useMemory = false;

  function openDB() {
    if (useMemory) return Promise.reject(new Error('memory mode'));
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (res, rej) {
      var req;
      try {
        req = indexedDB.open(DB_NAME, 1);
      } catch (e) {
        rej(e);
        return;
      }
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          var s = db.createObjectStore(STORE, { keyPath: 'id' });
          s.createIndex('kind', 'kind', { unique: false });
          s.createIndex('createdAt', 'createdAt', { unique: false });
        }
      };
      req.onsuccess = function () { res(req.result); };
      req.onerror = function () { rej(req.error || new Error('저장소를 열지 못했어요')); };
      req.onblocked = function () { rej(new Error('저장소가 다른 탭에서 사용 중이에요')); };
    }).catch(function (err) {
      useMemory = true;
      return null;
    });
    return dbPromise;
  }

  function tx(mode) {
    return openDB().then(function (db) {
      return db.transaction(STORE, mode).objectStore(STORE);
    });
  }

  function reqToPromise(req) {
    return new Promise(function (res, rej) {
      req.onsuccess = function () { res(req.result); };
      req.onerror = function () { rej(req.error); };
    });
  }

  var db = {
    async put(clip) {
      if (useMemory) { memStore.set(clip.id, clip); return clip; }
      try {
        var store = await tx('readwrite');
        await reqToPromise(store.put(clip));
        return clip;
      } catch (e) {
        useMemory = true;
        memStore.set(clip.id, clip);
        return clip;
      }
    },
    async all() {
      if (useMemory) return Array.from(memStore.values());
      try {
        var store = await tx('readonly');
        var list = await reqToPromise(store.getAll());
        return list || [];
      } catch (e) {
        useMemory = true;
        return Array.from(memStore.values());
      }
    },
    async get(id) {
      if (useMemory) return memStore.get(id) || null;
      try {
        var store = await tx('readonly');
        return (await reqToPromise(store.get(id))) || null;
      } catch (e) {
        return memStore.get(id) || null;
      }
    },
    async remove(id) {
      memStore.delete(id);
      if (useMemory) return;
      try {
        var store = await tx('readwrite');
        await reqToPromise(store.delete(id));
      } catch (e) {}
    },
    async clearKind(kind) {
      var list = await db.all();
      for (var i = 0; i < list.length; i++) {
        if (list[i].kind === kind) await db.remove(list[i].id);
      }
    },
    isMemory: function () { return useMemory; }
  };

  function uid() {
    return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function fmtTime(sec) {
    sec = Math.max(0, sec || 0);
    var m = Math.floor(sec / 60);
    var s = Math.floor(sec % 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  AN.audio = {
    getCtx: getCtx,
    resume: resumeCtx,
    decodeFile: decodeFile,
    decodeArrayBuffer: decodeArrayBuffer,
    captureFromMediaElement: captureFromMediaElement,
    trimSilence: trimSilence,
    toWav: toWav,
    startRecording: startRecording,
    blobToArrayBuffer: blobToArrayBuffer
  };
  AN.db = db;
  AN.uid = uid;
  AN.fmtTime = fmtTime;
})();
