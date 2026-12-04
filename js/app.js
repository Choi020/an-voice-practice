/* ==========================================================
   app.js — 시라이시 안 보이스 스튜디오 UI
   ========================================================== */
(function () {
  'use strict';

  var AN = window.AN;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var errors = (window.__anErrors = []);

  window.addEventListener('error', function (e) {
    errors.push(String(e.message || e.error || e));
  });
  window.addEventListener('unhandledrejection', function (e) {
    errors.push('rejection: ' + String((e.reason && e.reason.message) || e.reason));
  });

  /* ---------------- 저장 키 ---------------- */
  var LS = {
    lines: 'anvs.customLines.v1',
    line: 'anvs.currentLine.v1',
    speed: 'anvs.speed.v1',
    trim: 'anvs.trim.v1',
    graph: 'anvs.graph.v1',
    tab: 'anvs.tab.v1',
    intro: 'anvs.intro.v1'
  };

  function lsGet(k, d) {
    try {
      var v = localStorage.getItem(k);
      return v === null ? d : JSON.parse(v);
    } catch (e) { return d; }
  }
  function lsSet(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
  }

  /* ---------------- 상태 ---------------- */
  var state = {
    refs: [],
    takes: [],
    refId: null,
    takeId: null,
    buffers: Object.create(null),
    analyses: Object.create(null),
    urlCache: Object.create(null),
    trim: lsGet(LS.trim, true) !== false,
    speed: Number(lsGet(LS.speed, 1)) || 1,
    graphMode: lsGet(LS.graph, 'align') === 'time' ? 'time' : 'align',
    tab: 'studio',
    sel: lsGet('anvs.sel.v1', null) || {},
    recording: null,
    recStart: 0,
    recTimer: 0,
    playToken: 0,
    playhead: null,
    playing: false,
    currentLineId: lsGet(LS.line, null),
    customLines: lsGet(LS.lines, []) || []
  };

  /* ---------------- 기본 대사 ---------------- */
  var BASE_LINES = [
    {
      id: 'an-01',
      cat: '인사',
      jp: 'やっほー！',
      kr: '얏호-!',
      tip: '밝게 튀기듯. ‘얏’은 짧고 힘 있게, ‘호-’는 숨을 얹어 부드럽게 늘여요. 끝을 흘리지 말고 살짝 올려 마무리.'
    },
    {
      id: 'an-02',
      cat: '감탄',
      jp: 'マジで！？',
      kr: '마지데!?',
      tip: '놀람은 높이보다 속도. ‘마지’를 빠르게 붙이고 ‘데’에서 반 음 올린 뒤 살짝 멈칫. 목에 힘 빼고 숨으로 밀어요.'
    },
    {
      id: 'an-03',
      cat: '감탄',
      jp: 'よっしゃ！',
      kr: '욧샤!',
      tip: '단단한 어미. ‘욧’에서 배에 짧게 힘을 주고 ‘샤’는 터뜨리듯 짧게. 어미를 올리지 말고 아래로 앉히면 안답게 들려요.'
    },
    {
      id: 'an-04',
      cat: '긴 대사',
      jp: 'やっほー！ Vivid BAD SQUADの白石杏だよ！今日も最高の音楽、届けにきたからさ、みんな最後まで楽しんでってよね！',
      kr: '얏호-! 비비드 배드 스쿼드노 시라이시 안 다요! 쿄-모 사이코-노 온가쿠, 토도케니 키타카라사, 민나 사이고마데 타노신데 잇테요네!',
      tip: '긴 호흡이 관건. 첫 ‘やっほー’는 가볍게, ‘白石杏だよ！’에서 이름만 또렷하게 강조. ‘楽しんでってよね！’는 템포를 올려 경쾌하게. 숨은 ‘音楽’ 앞에서 한 번만 쉬어요.'
    },
    {
      id: 'an-05',
      cat: '결의',
      jp: 'こはねが信じてくれてる白石杏は、もっともっと前に進めるはずなんだ！',
      kr: '코하네가 신지테 쿠레테루 시라이시 안와, 못토 못토 마에니 스스메루 하즈난다!',
      tip: '결의 담긴 톤. ‘白石杏’에서 무게 중심을 반 톤 아래로 내리고, ‘もっともっと’는 리듬을 끊어 강조. 마지막 ‘はずなんだ’는 힘 빼고 단단하게 말아 올려요.'
    },
    {
      id: 'an-06',
      cat: '결의',
      jp: '私達なら、きっと最高のイベントをやれるよ！絶対に、伝説を超えてみせる！',
      kr: '와타시타치나라, 키토 사이코-노 이벤토오 야레루요! 젯타이니, 덴세츠오 코에테 미세루!',
      tip: '두 문장의 온도차. 앞은 웃는 얼굴로 밝게, ‘絶対に’에서 반 톤 올려 확신을 주고, ‘伝説を超えてみせる’는 또렷하고 짧게 끊어 마무리. 어미는 올리되 새되게 하지 않기.'
    }
  ];

  /* ---------------- DOM ---------------- */
  var el = {};
  function cacheDom() {
    [
      'ref-drop', 'ref-current', 'ref-name', 'ref-dur', 'ref-list', 'ref-list-block', 'ref-count', 'ref-delete',
      'take-current', 'take-name', 'take-dur', 'take-list', 'take-list-block', 'take-count', 'take-delete',
      'rec-btn', 'rec-stop', 'rec-timer', 'rec-hint', 'meter-fill',
      'go-analyze', 'analyze-empty', 'analyze-body',
      'ab-ref-name', 'ab-ref-dur', 'ab-take-name', 'ab-take-dur',
      'btn-ab', 'btn-ref-only', 'btn-take-only', 'btn-stop-ab', 'ab-status',
      'trim-toggle', 'stats', 'pitch-canvas', 'graph-empty', 'btn-reanalyze',
      'deck-list', 'deck-count', 'btn-add-line', 'line-form', 'line-jp', 'line-kr', 'line-tip', 'line-cancel',
      'now-line', 'now-line-jp', 'now-line-kr', 'now-line-clear',
      'intro-card', 'intro-close', 'btn-help', 'help-sheet', 'toast', 'busy', 'busy-text',
      'file-ref', 'file-take'
    ].forEach(function (id) { el[id] = document.getElementById(id); });
  }

  /* ---------------- 토스트 / 로딩 ---------------- */
  var toastTimer = 0;
  function toast(msg, ms) {
    var t = el.toast;
    t.textContent = msg;
    t.hidden = false;
    requestAnimationFrame(function () { t.classList.add('show'); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      t.classList.remove('show');
      setTimeout(function () { t.hidden = true; }, 220);
    }, ms || 2600);
  }

  function showBusy(text) {
    el['busy-text'].textContent = text || '불러오는 중…';
    el.busy.hidden = false;
  }
  function setBusyText(text) { el['busy-text'].textContent = text; }
  function hideBusy() { el.busy.hidden = true; }

  /* ---------------- 클립 헬퍼 ---------------- */
  function findClip(id) {
    if (!id) return null;
    var i;
    for (i = 0; i < state.refs.length; i++) if (state.refs[i].id === id) return state.refs[i];
    for (i = 0; i < state.takes.length; i++) if (state.takes[i].id === id) return state.takes[i];
    return null;
  }

  async function getBuffer(id) {
    if (state.buffers[id]) return state.buffers[id];
    var clip = findClip(id);
    if (!clip) throw new Error('클립을 찾을 수 없어요');
    var buf;
    try {
      buf = await AN.audio.decodeArrayBuffer(await AN.audio.blobToArrayBuffer(clip.blob));
    } catch (e) {
      // 저장된 blob을 파일처럼 다시 시도 (MP4 캡처 경로)
      var file = new File([clip.blob], clip.name || 'clip', { type: clip.mime || 'audio/mp4' });
      buf = await AN.audio.decodeFile(file);
    }
    state.buffers[id] = buf;
    return buf;
  }

  function analysisKey(id) {
    return id + '|' + (state.trim ? 't' : 'o');
  }

  async function analyzeClip(id) {
    var key = analysisKey(id);
    if (state.analyses[key]) return state.analyses[key];
    var buf = await getBuffer(id);
    var res;
    if (state.trim) {
      var tr = AN.audio.trimSilence(buf);
      res = AN.pitch.analyze(tr.buffer, { start: 0, end: tr.buffer.duration });
      res.trimmed = tr.trimmed;
    } else {
      res = AN.pitch.analyze(buf, { start: 0, end: buf.duration });
      res.trimmed = false;
    }
    state.analyses[key] = res;
    return res;
  }

  async function playUrlFor(id) {
    var key = id + '|' + (state.trim ? 't' : 'o');
    if (state.urlCache[key]) return state.urlCache[key];
    var buf = await getBuffer(id);
    var target = buf;
    if (state.trim) target = AN.audio.trimSilence(buf).buffer;
    var url = URL.createObjectURL(AN.audio.toWav(target));
    state.urlCache[key] = url;
    return url;
  }

  function clearUrlCache(id) {
    var t = '|t', o = '|o';
    [t, o].forEach(function (suffix) {
      var k = id + suffix;
      if (state.urlCache[k]) {
        try { URL.revokeObjectURL(state.urlCache[k]); } catch (e) {}
        delete state.urlCache[k];
      }
    });
    delete state.buffers[id];
    Object.keys(state.analyses).forEach(function (k) {
      if (k.indexOf(id + '|') === 0) delete state.analyses[k];
    });
  }

  /* ---------------- 렌더: 스튜디오 ---------------- */
  function renderRefs() {
    var clip = findClip(state.refId);
    if (clip) {
      el['ref-drop'].hidden = true;
      el['ref-current'].hidden = false;
      el['ref-name'].textContent = clip.name;
      el['ref-dur'].textContent = AN.fmtTime(clip.duration);
    } else {
      el['ref-drop'].hidden = false;
      el['ref-current'].hidden = true;
    }

    var list = state.refs;
    el['ref-list-block'].hidden = list.length < 2;
    el['ref-count'].textContent = list.length;
    el['ref-list'].textContent = '';
    list.forEach(function (c) {
      var li = document.createElement('li');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'clip-item' + (c.id === state.refId ? ' on' : '');
      btn.setAttribute('aria-pressed', c.id === state.refId ? 'true' : 'false');
      var nm = document.createElement('span');
      nm.className = 'ci-name';
      nm.textContent = c.name;
      var du = document.createElement('span');
      du.className = 'ci-dur';
      du.textContent = AN.fmtTime(c.duration);
      btn.appendChild(nm);
      btn.appendChild(du);
      btn.addEventListener('click', function () { selectRef(c.id); });

      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'ci-del';
      del.setAttribute('aria-label', c.name + ' 삭제');
      del.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
      del.addEventListener('click', function (e) {
        e.stopPropagation();
        removeClip(c.id);
      });

      li.appendChild(btn);
      li.appendChild(del);
      el['ref-list'].appendChild(li);
    });
  }

  function renderTakes() {
    var clip = findClip(state.takeId);
    if (clip) {
      el['take-current'].hidden = false;
      el['take-name'].textContent = clip.name;
      el['take-dur'].textContent = AN.fmtTime(clip.duration);
    } else {
      el['take-current'].hidden = true;
    }

    el['take-list-block'].hidden = state.takes.length < 2;
    el['take-count'].textContent = state.takes.length;
    el['take-list'].textContent = '';
    state.takes.forEach(function (c) {
      var li = document.createElement('li');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'clip-item take' + (c.id === state.takeId ? ' on' : '');
      var nm = document.createElement('span');
      nm.className = 'ci-name';
      nm.textContent = c.name;
      var du = document.createElement('span');
      du.className = 'ci-dur';
      du.textContent = AN.fmtTime(c.duration);
      btn.appendChild(nm);
      btn.appendChild(du);
      btn.addEventListener('click', function () { selectTake(c.id); });

      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'ci-del';
      del.setAttribute('aria-label', c.name + ' 삭제');
      del.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
      del.addEventListener('click', function (e) {
        e.stopPropagation();
        removeClip(c.id);
      });
      li.appendChild(btn);
      li.appendChild(del);
      el['take-list'].appendChild(li);
    });
  }

  function renderNowLine() {
    var line = allLines().filter(function (l) { return l.id === state.currentLineId; })[0];
    if (!line) {
      el['now-line'].hidden = true;
      return;
    }
    el['now-line'].hidden = false;
    el['now-line-jp'].textContent = line.jp;
    el['now-line-kr'].textContent = line.kr || '한국어 발음은 대사 노트에서 볼 수 있어요';
  }

  /* ---------------- 선택 ---------------- */
  function selectRef(id) {
    if (state.refId === id) return;
    state.refId = id;
    state.sel = { ref: state.refId, take: state.takeId };
    lsSet('anvs.sel.v1', state.sel);
    renderRefs();
    onPairChanged();
  }
  function selectTake(id) {
    if (state.takeId === id) return;
    state.takeId = id;
    state.sel = { ref: state.refId, take: state.takeId };
    lsSet('anvs.sel.v1', state.sel);
    renderTakes();
    onPairChanged();
  }

  function onPairChanged() {
    stopAll(true);
    updateABHeader();
    if (state.tab === 'analyze') refreshAnalysis();
  }

  function updateABHeader() {
    var r = findClip(state.refId), t = findClip(state.takeId);
    el['ab-ref-name'].textContent = r ? r.name : '원본 없음';
    el['ab-ref-dur'].textContent = r ? AN.fmtTime(r.duration) : '—';
    el['ab-take-name'].textContent = t ? t.name : '녹음 없음';
    el['ab-take-dur'].textContent = t ? AN.fmtTime(t.duration) : '—';
  }

  async function removeClip(id) {    var clip = findClip(id);
    if (!clip) return;
    if (!window.confirm('‘' + clip.name + '’을(를) 삭제할까요? 이 기기에서 지워져요.')) return;
    await AN.db.remove(id);
    state.refs = state.refs.filter(function (c) { return c.id !== id; });
    state.takes = state.takes.filter(function (c) { return c.id !== id; });
    if (state.refId === id) state.refId = state.refs[0] ? state.refs[0].id : null;
    if (state.takeId === id) state.takeId = state.takes[0] ? state.takes[0].id : null;
    clearUrlCache(id);
    renderRefs();
    renderTakes();
    onPairChanged();
    toast('삭제했어요');
  }

  async function renameClip(id) {
    var clip = findClip(id);
    if (!clip) return;
    var v = window.prompt('클립 이름을 정해 주세요', clip.name);
    if (v === null) return;
    var name = v.trim().slice(0, 40);
    if (!name) return;
    clip.name = name;
    try { await AN.db.put(clip); } catch (e) {}
    renderRefs();
    renderTakes();
    updateABHeader();
    toast('이름을 ‘' + name + '’(으)로 바꿨어요', 1800);
  }

  /* ---------------- 파일 올리기 ---------------- */
  async function handleFile(file, kind) {
    if (!file) return;
    var label = kind === 'ref' ? '원본' : '녹음';
    showBusy(label + ' 불러오는 중…');

    var buffer = null;
    try {
      await AN.audio.resume();
      buffer = await AN.audio.decodeFile(file, function (p) {
        setBusyText(label + ' 불러오는 중… ' + Math.round(p * 100) + '%');
      });
    } catch (e) {
      buffer = null;
    }

    // mp4/mov처럼 바로 디코딩이 안 되는 파일: 사용자가 한 번 눌러 주면 재생하며 소리를 캡처
    if (!buffer) {
      var retry = false;
      try {
        retry = window.confirm('이 파일의 소리를 바로 읽지 못했어요.\n재생하면서 소리를 캡처해 볼까요? (소리는 나지 않아요)');
      } catch (e) {}
      if (retry) {
        setBusyText('소리를 캡처하는 중…');
        try {
          buffer = await AN.audio.captureFromMediaElement(file, function (p) {
            setBusyText('소리를 캡처하는 중… ' + Math.round(p * 100) + '%');
          });
        } catch (e) {
          buffer = null;
        }
      }
    }

    if (!buffer || !buffer.duration) {
      hideBusy();
      toast('이 파일의 소리를 읽지 못했어요. 다른 파일로 시도해 주세요.', 4000);
      return;
    }

    try {
      var baseName = (file.name || label).replace(/\.[^.]+$/, '').slice(0, 40) || label;
      var name = baseName;
      if (kind === 'take') {
        name = nextTakeName();
      } else {
        var exists = state.refs.some(function (c) { return c.name === baseName; });
        if (exists) name = baseName + ' 2';
      }

      var clip = {
        id: AN.uid(),
        kind: kind,
        name: name,
        mime: file.type || 'audio/mp4',
        blob: file,
        duration: buffer.duration,
        sampleRate: buffer.sampleRate,
        createdAt: Date.now()
      };
      await AN.db.put(clip);
      state.buffers[clip.id] = buffer;
      if (kind === 'ref') {
        state.refs.unshift(clip);
        state.refId = clip.id;
      } else {
        state.takes.unshift(clip);
        state.takeId = clip.id;
      }
      state.sel = { ref: state.refId, take: state.takeId };
      lsSet('anvs.sel.v1', state.sel);
      renderRefs();
      renderTakes();
      onPairChanged();
      hideBusy();
      toast(kind === 'ref' ? '원본을 저장했어요 (' + AN.fmtTime(clip.duration) + ')' : '녹음을 저장했어요 (' + AN.fmtTime(clip.duration) + ')');
      warmUrls();
    } catch (e) {
      hideBusy();
      toast('파일을 저장하지 못했어요. 다시 시도해 주세요.', 3800);
      if (window.console) console.error(e);
    }
  }

  function nextTakeName() {
    var n = state.takes.length + 1;
    var names = {};
    state.takes.forEach(function (c) { names[c.name] = 1; });
    while (names['테이크 ' + n]) n++;
    return '테이크 ' + n;
  }

  function warmUrls() {
    [state.refId, state.takeId].forEach(function (id) {
      if (!id) return;
      playUrlFor(id).catch(function () {});
    });
  }

  /* ---------------- 녹음 ---------------- */
  function setRecordingUI(on) {
    el['rec-btn'].classList.toggle('recording', on);
    el['rec-btn'].setAttribute('aria-label', on ? '녹음 중' : '녹음 시작');
    el['rec-stop'].hidden = !on;
    el['rec-timer'].textContent = on ? '00:00.0' : '00:00.0';
    el['rec-hint'].textContent = on ? '녹음 중이에요 · 끝나면 정지' : '마이크로 바로 녹음해요';
    el['meter-fill'].style.width = '0%';
  }

  async function startRecording() {
    if (state.recording) return;
    try {
      await AN.audio.resume();
      var started = await AN.audio.startRecording(
        function (level) {
          el['meter-fill'].style.width = Math.round(level * 100) + '%';
        },
        function (sec) {
          el['rec-timer'].textContent = fmtTimer(sec);
        }
      );
      state.recording = started;
      state.recStart = Date.now();
      setRecordingUI(true);
      el['rec-timer'].textContent = '00:00.0';
      if (started.mode === 'wav') toast('이 브라우저는 WAV로 녹음해요', 1600);
    } catch (e) {
      var msg = '마이크를 켤 수 없어요.';
      if (e && /denied|NotAllowed|Permission/i.test(e.name + ' ' + e.message)) {
        msg = '마이크 권한이 꺼져 있어요. 사파리 주소창의 ‘aA’ → 웹사이트 설정에서 마이크를 허용해 주세요.';
      } else if (e && /NotFound|Devices/i.test(e.name + ' ' + e.message)) {
        msg = '마이크를 찾지 못했어요. 파일을 올려서 비교해도 돼요.';
      }
      toast(msg, 5000);
    }
  }

  async function stopRecording() {
    var rec = state.recording;
    if (!rec) return;
    state.recording = null;
    el['rec-hint'].textContent = '저장하는 중…';
    el['rec-stop'].disabled = true;
    try {
      var result = await rec.stop();
      setRecordingUI(false);
      el['rec-stop'].disabled = false;
      if (!result || (!(result.blob && result.blob.size) && !result.wavBlob)) {
        toast('녹음된 소리가 없어요. 다시 시도해 주세요.');
        return;
      }
      showBusy('녹음 저장 중…');
      var srcBlob = result.blob, srcMime = result.mime || 'audio/mp4';
      var buffer = null, usedWav = false;

      if (srcBlob && srcBlob.size) {
        var ext = /mp4/.test(srcMime) ? 'm4a' : (/webm/.test(srcMime) ? 'webm' : (/ogg/.test(srcMime) ? 'ogg' : 'wav'));
        try {
          buffer = await AN.audio.decodeFile(new File([srcBlob], 'take.' + ext, { type: srcMime }));
        } catch (e) { buffer = null; }
      }
      // mp4/웹엠 결과를 디코딩하지 못했으면 같은 녹음의 WAV 백업으로
      if (!buffer && result.wavBlob) {
        srcBlob = result.wavBlob;
        srcMime = 'audio/wav';
        usedWav = true;
        try {
          buffer = await AN.audio.decodeFile(new File([srcBlob], 'take.wav', { type: 'audio/wav' }));
        } catch (e) { buffer = null; }
      }
      if (!buffer) {
        hideBusy();
        toast('녹음은 됐지만 분석을 못 했어요. 파일로 올려서 시도해 주세요.', 4200);
        return;
      }
      var file = new File([srcBlob], 'take.' + (/wav/.test(srcMime) ? 'wav' : 'm4a'), { type: srcMime });
      var clip = {
        id: AN.uid(),
        kind: 'take',
        name: nextTakeName(),
        mime: srcMime,
        blob: file,
        duration: buffer.duration,
        sampleRate: buffer.sampleRate,
        createdAt: Date.now(),
        source: usedWav ? 'wav' : result.mode
      };
      await AN.db.put(clip);
      state.buffers[clip.id] = buffer;
      state.takes.unshift(clip);
      state.takeId = clip.id;
      state.sel = { ref: state.refId, take: state.takeId };
      lsSet('anvs.sel.v1', state.sel);
      renderTakes();
      onPairChanged();
      hideBusy();
      toast('‘' + clip.name + '’ 저장했어요 (' + AN.fmtTime(clip.duration) + ')');
      warmUrls();
    } catch (e) {
      setRecordingUI(false);
      el['rec-stop'].disabled = false;
      hideBusy();
      toast('녹음을 저장하지 못했어요. 다시 시도해 주세요.');
      if (window.console) console.error(e);
    }
  }

  function fmtTimer(sec) {
    var m = Math.floor(sec / 60);
    var s = sec - m * 60;
    var whole = Math.floor(s);
    var tenth = Math.floor((s - whole) * 10);
    return (m < 10 ? '0' : '') + m + ':' + (whole < 10 ? '0' : '') + whole + '.' + tenth;
  }

  /* ---------------- 재생 ---------------- */
  var players = null;
  function initPlayers() {
    if (players) return;
    players = { ref: new Audio(), take: new Audio() };
    ['ref', 'take'].forEach(function (k) {
      var a = players[k];
      a.preload = 'auto';
      a.setAttribute('playsinline', '');
      a.playsInline = true;
      try {
        a.preservesPitch = true;
        a.webkitPreservesPitch = true;
        a.mozPreservesPitch = true;
      } catch (e) {}
    });
  }

  function applyRate(a) {
    try { a.playbackRate = state.speed; } catch (e) {}
    try { a.defaultPlaybackRate = state.speed; } catch (e) {}
    if ('preservesPitch' in a) a.preservesPitch = true;
  }

  function setStatus(msg, playing) {
    el['ab-status'].textContent = msg;
    el['ab-status'].classList.toggle('playing', !!playing);
    el['btn-ab'].classList.toggle('live', !!playing);
    el['btn-stop-ab'].disabled = !playing;
  }

  var playResolvers = {};

  function stopAll(silent) {
    state.playToken++;
    state.playhead = null;
    state.playing = false;
    if (players) {
      ['ref', 'take'].forEach(function (k) {
        try { players[k].pause(); players[k].currentTime = 0; } catch (e) {}
        if (playResolvers[k]) {
          var d = playResolvers[k];
          playResolvers[k] = null;
          d();
        }
      });
    }
    setStatus('원본 → 0.3초 쉼 → 내 녹음 순서로 재생돼요', false);
    if (!silent) drawGraph();
  }

  function playEl(which, token) {
    return new Promise(function (resolve) {
      var id = which === 'ref' ? state.refId : state.takeId;
      if (!id) { resolve(); return; }
      playUrlFor(id).then(function (url) {
        if (token !== state.playToken) { resolve(); return; }
        var a = players[which];
        a.src = url;
        applyRate(a);
        function done() {
          playResolvers[which] = null;
          a.onended = null;
          a.onerror = null;
          resolve();
        }
        playResolvers[which] = done;
        a.onended = done;
        a.onerror = done;
        var p = a.play();
        if (p && p.catch) {
          p.catch(function () {
            toast('재생이 막혔어요. 한 번 더 눌러 주세요.', 2600);
            done();
          });
        }
      }).catch(function () { resolve(); });
    });
  }

  async function playAB() {
    if (!state.refId || !state.takeId) {
      toast('원본과 내 녹음이 모두 필요해요');
      setTab('studio');
      return;
    }
    initPlayers();
    await AN.audio.resume();
    stopAll(true);
    var token = ++state.playToken;
    state.playing = true;
    setStatus('원본 재생 중…', true);
    startPlayheadLoop();
    await playEl('ref', token);
    if (token !== state.playToken) return;
    setStatus('0.3초 쉼…', true);
    await new Promise(function (r) { setTimeout(r, 300); });
    if (token !== state.playToken) return;
    setStatus('내 녹음 재생 중…', true);
    await playEl('take', token);
    if (token !== state.playToken) return;
    state.playing = false;
    setStatus('다시 들으려면 ‘번갈아 듣기’를 눌러요', false);
    el['btn-stop-ab'].disabled = true;
    el['btn-ab'].classList.remove('live');
    drawGraph();
  }

  var rafPlayhead = 0;
  function startPlayheadLoop() {
    if (rafPlayhead) return;
    var last = 0;
    function tick(ts) {
      if (ts - last > 60) {
        last = ts;
        drawGraph();
      }
      if (state.playToken && (isPlaying('ref') || isPlaying('take'))) {
        rafPlayhead = requestAnimationFrame(tick);
      } else {
        rafPlayhead = 0;
      }
    }
    rafPlayhead = requestAnimationFrame(tick);
  }
  function isPlaying(k) {
    return players && players[k] && !players[k].paused && !players[k].ended;
  }
  function currentPlayhead() {
    if (!players) return null;
    var ref = state.analyses[analysisKey(state.refId)];
    var take = state.analyses[analysisKey(state.takeId)];
    if (isPlaying('ref')) return { which: 'ref', t: players.ref.currentTime, dur: ref ? ref.stats.spanSeconds : 0 };
    if (isPlaying('take')) return { which: 'take', t: players.take.currentTime, dur: take ? take.stats.spanSeconds : 0 };
    return null;
  }

  /* ---------------- 분석 & 그래프 ---------------- */
  var refreshSeq = 0;
  async function refreshAnalysis() {
    updateABHeader();
    var hasBoth = !!(state.refId && state.takeId);
    el['analyze-empty'].hidden = hasBoth;
    el['analyze-body'].hidden = !hasBoth;
    if (!hasBoth) return;

    var seq = ++refreshSeq;
    el.stats.textContent = '';
    var sk = document.createElement('div');
    sk.className = 'stat-skeleton';
    sk.textContent = '목소리를 분석하는 중…';
    el.stats.appendChild(sk);
    el['graph-empty'].hidden = true;

    try {
      var refA = await analyzeClip(state.refId);
      var takeA = await analyzeClip(state.takeId);
      if (seq !== refreshSeq) return;
      renderStats(refA.stats, takeA.stats);
      drawGraph();
    } catch (e) {
      if (seq !== refreshSeq) return;
      el.stats.textContent = '';
      var err = document.createElement('div');
      err.className = 'stat-skeleton';
      err.textContent = '분석하지 못했어요. 소리가 들어 있는 파일인지 확인해 주세요.';
      el.stats.appendChild(err);
      el['graph-empty'].hidden = false;
      if (window.console) console.error(e);
    }
  }

  function hzText(hz) { return hz ? Math.round(hz) + 'Hz' : '—'; }

  function renderStats(ref, take) {
    el.stats.textContent = '';
    if (!ref.voicedFrames || !take.voicedFrames) {
      var d = document.createElement('div');
      d.className = 'stat-skeleton';
      d.textContent = '목소리를 충분히 찾지 못했어요. 무음이 많거나 너무 짧은 클립이면 수치가 비어 있을 수 있어요.';
      el.stats.appendChild(d);
      return;
    }

    /* 1) 평균 음높이 */
    var semi = 12 * Math.log2(take.meanHz / ref.meanHz);
    var semiAbs = Math.abs(semi);
    var pitchNote;
    if (semiAbs < 0.6) pitchNote = '원본과 <strong>거의 같은 높이</strong>로 말했어요. 이 높이를 몸에 익혀 두면 좋아요.';
    else if (semi > 0) pitchNote = '원본보다 <strong>' + semiAbs.toFixed(1) + '반음 높아요</strong>. 목소리 무게 중심을 살짝 아래로 내려 보세요.';
    else pitchNote = '원본보다 <strong>' + semiAbs.toFixed(1) + '반음 낮아요</strong>. 조금 더 밝게, 앞으로 던지듯 말해 보세요.';

    el.stats.appendChild(statCard({
      title: '평균 음높이',
      refVal: hzText(ref.meanHz), takeVal: hzText(take.meanHz),
      refRaw: ref.meanHz, takeRaw: take.meanHz,
      note: pitchNote
    }));

    /* 2) 목소리 구간 길이 */
    var rs = ref.spanSeconds || 0, ts = take.spanSeconds || 0;
    var ratio = rs > 0 ? ts / rs : 1;
    var lenNote;
    if (ratio > 1.12) lenNote = '원본보다 <strong>' + ratio.toFixed(2) + '배 길게</strong> 말했어요. 조금 더 붙여서, 끝을 살짝 끊어 보세요.';
    else if (ratio < 0.88) lenNote = '원본보다 <strong>' + ratio.toFixed(2) + '배 짧게</strong> 말했어요. 여유를 두고 끝까지 늘여 보세요.';
    else lenNote = '원본과 <strong>비슷한 길이</strong>로 말했어요 (' + ratio.toFixed(2) + '배).';

    el.stats.appendChild(statCard({
      title: '목소리 구간 길이',
      refVal: rs.toFixed(1) + '초', takeVal: ts.toFixed(1) + '초',
      refRaw: rs, takeRaw: ts,
      note: lenNote
    }));

    /* 3) 억양 폭 */
    var rRange = ref.rangeSemitones, tRange = take.rangeSemitones;
    var dRange = tRange - rRange;
    var rangeNote;
    if (dRange < -1.5) rangeNote = '원본보다 <strong>억양 변화가 잔잔해요</strong>. 중요한 단어에서 반 음씩 더 오르내려 보세요.';
    else if (dRange > 1.5) rangeNote = '원본보다 <strong>기복이 커요</strong>. 감정이 과하게 들릴 수 있으니 조금 눌러 보세요.';
    else rangeNote = '원본과 <strong>비슷한 폭으로 오르내려요</strong>. 좋아요, 이대로 유지해 봐요.';

    el.stats.appendChild(statCard({
      title: '억양 폭 (10~90%)',
      refVal: rRange.toFixed(1) + '반음', takeVal: tRange.toFixed(1) + '반음',
      refRaw: rRange, takeRaw: tRange,
      note: rangeNote
    }));
  }

  function statCard(o) {
    var wrap = document.createElement('div');
    wrap.className = 'stat';

    var head = document.createElement('div');
    head.className = 'stat-head';
    var badge = document.createElement('span');
    badge.className = 'dot dot-cyan';
    var t = document.createElement('span');
    t.className = 'stat-title';
    t.textContent = o.title;
    head.appendChild(badge);
    head.appendChild(t);

    var nums = document.createElement('div');
    nums.className = 'stat-nums';
    var v1 = document.createElement('span');
    v1.className = 'stat-val cyan';
    v1.textContent = o.refVal;
    var vs = document.createElement('span');
    vs.className = 'stat-vs';
    vs.textContent = 'vs';
    var v2 = document.createElement('span');
    v2.className = 'stat-val pink';
    v2.textContent = o.takeVal;
    nums.appendChild(v1);
    nums.appendChild(vs);
    nums.appendChild(v2);

    var bar = document.createElement('div');
    bar.className = 'stat-bar';
    var max = Math.max(o.refRaw || 0, o.takeRaw || 0) || 1;
    var w1 = pctWidth(o.refRaw, max), w2 = pctWidth(o.takeRaw, max);
    var b1 = document.createElement('i');
    b1.className = 'b-cyan';
    b1.style.width = w1 + '%';
    var b2 = document.createElement('i');
    b2.className = 'b-pink';
    b2.style.width = w2 + '%';
    bar.appendChild(b1);
    bar.appendChild(b2);

    var note = document.createElement('p');
    note.className = 'stat-note';
    note.innerHTML = o.note;

    wrap.appendChild(head);
    wrap.appendChild(nums);
    wrap.appendChild(note);
    wrap.appendChild(bar);
    return wrap;
  }
  function pctWidth(v, max) { return Math.max(2, Math.min(100, (v / max) * 100)); }

  /* ----- 캔버스 그래프 ----- */
  function drawGraph() {
    var canvas = el['pitch-canvas'];
    if (!canvas || el['analyze-body'].hidden) return;
    var box = canvas.parentElement;
    var W = box.clientWidth;
    if (!W) return;
    var H = 200;
    var dpr = Math.min(window.devicePixelRatio || 1, 3);
    var pw = Math.round(W * dpr), ph2 = Math.round(H * dpr);
    if (canvas.width !== pw || canvas.height !== ph2) {
      canvas.width = pw;
      canvas.height = ph2;
    }
    var g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);

    var refA = state.analyses[analysisKey(state.refId)];
    var takeA = state.analyses[analysisKey(state.takeId)];
    if (!refA || !takeA) return;

    var hasData = (refA.stats.voicedFrames > 2) || (takeA.stats.voicedFrames > 2);
    el['graph-empty'].hidden = hasData;
    if (!hasData) return;

    var padL = 34, padR = 10, padT = 12, padB = 20;
    var plotW = Math.max(10, W - padL - padR);
    var plotH = Math.max(10, H - padT - padB);
    var yMin = 75, yMax = 700;

    function yOf(f) {
      var v = Math.log(Math.max(yMin, Math.min(yMax, f)) / yMin) / Math.log(yMax / yMin);
      return padT + (1 - v) * plotH;
    }

    // 배경 그리드 (Hz)
    var hzLines = [100, 150, 200, 300, 400, 600];
    g.lineWidth = 1;
    g.font = '9px -apple-system, system-ui, sans-serif';
    g.textAlign = 'right';
    g.textBaseline = 'middle';
    hzLines.forEach(function (hz) {
      var y = yOf(hz);
      if (y < padT - 1 || y > padT + plotH + 1) return;
      g.strokeStyle = hz === 200 || hz === 400 ? 'rgba(255,255,255,.10)' : 'rgba(255,255,255,.055)';
      g.beginPath();
      g.moveTo(padL, Math.round(y) + .5);
      g.lineTo(padL + plotW, Math.round(y) + .5);
      g.stroke();
      g.fillStyle = 'rgba(150,168,190,.62)';
      g.fillText(hz + '', padL - 6, y);
    });

    var maxDur = Math.max(refA.stats.spanSeconds || 0, takeA.stats.spanSeconds || 0) || 1;
    function xOfAlign(points, i) {
      var n = points.length;
      return padL + (n <= 1 ? 0 : (i / (n - 1)) * plotW);
    }
    function xOfTime(t) {
      return padL + Math.max(0, Math.min(1, t / maxDur)) * plotW;
    }

    // 시간축 눈금
    g.strokeStyle = 'rgba(255,255,255,.05)';
    g.fillStyle = 'rgba(150,168,190,.55)';
    g.textAlign = 'center';
    g.textBaseline = 'top';
    if (state.graphMode === 'align') {
      [0, 0.5, 1].forEach(function (p) {
        var x = padL + p * plotW;
        g.beginPath();
        g.moveTo(x, padT);
        g.lineTo(x, padT + plotH);
        g.stroke();
        g.fillText(p === 0 ? '시작' : (p === 1 ? '끝' : '중간'), x, padT + plotH + 5);
      });
    } else {
      var step = maxDur <= 4 ? 1 : (maxDur <= 12 ? 2 : 5);
      for (var s = 0; s <= maxDur; s += step) {
        var x2 = xOfTime(s);
        g.beginPath();
        g.moveTo(x2, padT);
        g.lineTo(x2, padT + plotH);
        g.stroke();
        g.fillText(s + '초', x2, padT + plotH + 5);
      }
    }

    function pathFor(points, color) {
      g.strokeStyle = color;
      g.lineJoin = 'round';
      g.lineCap = 'round';
      var open = false;
      for (var i = 0; i < points.length; i++) {
        var p = points[i];
        if (!(p.f > 0)) { open = false; continue; }
        var x = state.graphMode === 'align' ? xOfAlign(points, i) : xOfTime(p.t);
        var y = yOf(p.f);
        if (!open) { g.beginPath(); g.moveTo(x, y); open = true; }
        else g.lineTo(x, y);
        // 다음 점이 무성음이면 여기서 끊어 스트로크
        var next = points[i + 1];
        if (!next || !(next.f > 0)) { g.stroke(); open = false; }
      }
      if (open) g.stroke();
    }

    // 평균선
    function meanLine(stats, color) {
      if (!stats.meanHz) return;
      var y = yOf(stats.meanHz);
      g.save();
      g.setLineDash([4, 4]);
      g.strokeStyle = color;
      g.globalAlpha = .5;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(padL, y);
      g.lineTo(padL + plotW, y);
      g.stroke();
      g.restore();
    }

    // 글로우 + 본선
    g.save();
    g.shadowColor = 'rgba(0,187,220,.55)';
    g.shadowBlur = 8;
    g.lineWidth = 3.4;
    g.globalAlpha = .35;
    pathFor(refA.points, '#00BBDC');
    g.restore();

    g.save();
    g.shadowColor = 'rgba(255,90,138,.5)';
    g.shadowBlur = 8;
    g.lineWidth = 3.4;
    g.globalAlpha = .32;
    pathFor(takeA.points, '#FF5A8A');
    g.restore();

    g.lineWidth = 1.9;
    pathFor(refA.points, '#28D7F2');
    pathFor(takeA.points, '#FF7BA2');

    meanLine(refA.stats, '#00BBDC');
    meanLine(takeA.stats, '#FF5A8A');

    // 재생 위치
    var ph = currentPlayhead();
    if (ph) {
      var a = ph.which === 'ref' ? refA : takeA;
      var x3;
      if (state.graphMode === 'align') {
        var frac = a.stats.spanSeconds ? Math.min(1, ph.t / a.stats.spanSeconds) : 0;
        x3 = padL + frac * plotW;
      } else {
        x3 = xOfTime(ph.t);
      }
      g.strokeStyle = ph.which === 'ref' ? 'rgba(0,187,220,.9)' : 'rgba(255,90,138,.9)';
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(x3, padT);
      g.lineTo(x3, padT + plotH);
      g.stroke();
      g.beginPath();
      g.arc(x3, padT, 3, 0, Math.PI * 2);
      g.fillStyle = ph.which === 'ref' ? '#00BBDC' : '#FF5A8A';
      g.fill();
    }
  }

  /* ---------------- 대사 노트 ---------------- */
  function allLines() {
    return BASE_LINES.concat(state.customLines);
  }

  function renderDeck() {
    el['deck-list'].textContent = '';
    var lines = allLines();
    el['deck-count'].textContent = lines.length;
    lines.forEach(function (line) {
      var card = document.createElement('article');
      card.className = 'line-card' + (line.id === state.currentLineId ? ' active' : '');

      var top = document.createElement('div');
      top.className = 'line-top';
      var jp = document.createElement('p');
      jp.className = 'line-jp';
      jp.setAttribute('lang', 'ja');
      jp.textContent = line.jp;
      var cat = document.createElement('span');
      cat.className = 'line-cat';
      cat.textContent = line.cat || '내 대사';
      top.appendChild(jp);
      top.appendChild(cat);

      var kr = document.createElement('p');
      kr.className = 'line-kr' + (line.kr ? '' : ' muted');
      kr.textContent = line.kr || '발음 메모 없음';

      card.appendChild(top);
      card.appendChild(kr);

      if (line.tip) {
        var tip = document.createElement('p');
        tip.className = 'line-tip';
        tip.textContent = line.tip;
        card.appendChild(tip);
      }

      var acts = document.createElement('div');
      acts.className = 'line-actions';
      var use = document.createElement('button');
      use.type = 'button';
      use.className = 'btn btn-outline btn-small';
      use.textContent = line.id === state.currentLineId ? '연습 중' : '이 대사로 연습';
      use.addEventListener('click', function () { pickLine(line); });
      acts.appendChild(use);

      if (String(line.id).indexOf('my-') === 0) {
        var del = document.createElement('button');
        del.type = 'button';
        del.className = 'btn btn-ghost btn-small';
        del.textContent = '삭제';
        del.addEventListener('click', function () { deleteLine(line.id); });
        acts.appendChild(del);
      }
      card.appendChild(acts);
      el['deck-list'].appendChild(card);
    });
  }

  function pickLine(line) {
    state.currentLineId = line.id;
    lsSet(LS.line, line.id);
    renderDeck();
    renderNowLine();
    setTab('studio');
    toast('이 대사로 연습해 볼까요? 원본을 틀고 따라 말해 보세요');
  }

  function deleteLine(id) {
    if (!window.confirm('이 대사를 지울까요?')) return;
    state.customLines = state.customLines.filter(function (l) { return l.id !== id; });
    lsSet(LS.lines, state.customLines);
    if (state.currentLineId === id) {
      state.currentLineId = null;
      lsSet(LS.line, null);
    }
    renderDeck();
    renderNowLine();
  }

  function addLine(jp, kr, tip) {
    var line = {
      id: 'my-' + Date.now().toString(36),
      cat: '내 대사',
      jp: jp,
      kr: kr,
      tip: tip
    };
    state.customLines.push(line);
    lsSet(LS.lines, state.customLines);
    renderDeck();
    return line;
  }

  /* ---------------- 탭 ---------------- */
  function setTab(name) {
    if (['studio', 'analyze', 'deck'].indexOf(name) < 0) name = 'studio';
    state.tab = name;
    lsSet(LS.tab, name);
    ['studio', 'analyze', 'deck'].forEach(function (n) {
      var v = document.getElementById('view-' + n);
      if (v) v.hidden = n !== name;
      var t = document.getElementById('tab-' + n);
      if (t) {
        t.classList.toggle('on', n === name);
        t.setAttribute('aria-current', n === name ? 'page' : 'false');
      }
    });
    window.scrollTo({ top: 0, behavior: 'auto' });
    if (name === 'analyze') refreshAnalysis();
    if (name === 'studio') requestAnimationFrame(drawGraph);
  }

  /* ---------------- 이벤트 ---------------- */
  function bind() {
    // 파일 선택
    $$('[data-pick]').forEach(function (b) {
      b.addEventListener('click', function () {
        var kind = b.getAttribute('data-pick');
        var input = kind === 'ref' ? el['file-ref'] : el['file-take'];
        input.value = '';
        input.click();
      });
    });
    el['file-ref'].addEventListener('change', function () { handleFile(this.files && this.files[0], 'ref'); });
    el['file-take'].addEventListener('change', function () { handleFile(this.files && this.files[0], 'take'); });

    // 드래그 앤 드롭 (데스크톱)
    ['ref-drop'].forEach(function (id) {
      var zone = el[id];
      ['dragover', 'dragenter'].forEach(function (ev) {
        zone.addEventListener(ev, function (e) { e.preventDefault(); zone.style.borderColor = 'rgba(0,187,220,.7)'; });
      });
      ['dragleave', 'drop'].forEach(function (ev) {
        zone.addEventListener(ev, function (e) { e.preventDefault(); zone.style.borderColor = ''; });
      });
      zone.addEventListener('drop', function (e) {
        var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (f) handleFile(f, id === 'ref-drop' ? 'ref' : 'take');
      });
    });

    // 녹음
    el['rec-btn'].addEventListener('click', function () {
      if (state.recording) stopRecording();
      else startRecording();
    });
    el['rec-stop'].addEventListener('click', stopRecording);

    // 현재 클립 재생
    document.addEventListener('click', function (e) {
      var playBtn = e.target.closest ? e.target.closest('[data-role]') : null;
      if (!playBtn) return;
      var role = playBtn.getAttribute('data-role');
      var which = role === 'ref-play' ? 'ref' : 'take';
      if (isPlaying(which)) { stopAll(); return; }
      if (!state.refId || !state.takeId) {
        // 비교 화면 없이도 한쪽만 들을 수 있게
      }
      playSingle(which);
    });

    // 삭제 (현재 원본 / 테이크)
    el['ref-delete'].addEventListener('click', function () {
      if (state.refId) removeClip(state.refId);
    });
    el['take-delete'].addEventListener('click', function () {
      if (state.takeId) removeClip(state.takeId);
    });

    // 이름 바꾸기 (이름을 탭)
    el['ref-name'].addEventListener('click', function () { renameClip(state.refId); });
    el['take-name'].addEventListener('click', function () { renameClip(state.takeId); });

    // A/B
    el['btn-ab'].addEventListener('click', function () {
      if (state.playing) { stopAll(); return; }
      playAB();
    });
    el['btn-ref-only'].addEventListener('click', function () {
      if (isPlaying('ref')) { stopAll(); return; }
      playSingle('ref');
    });
    el['btn-take-only'].addEventListener('click', function () {
      if (isPlaying('take')) { stopAll(); return; }
      playSingle('take');
    });
    el['btn-stop-ab'].addEventListener('click', function () { stopAll(); });

    // 속도
    $$('[data-speed]').forEach(function (b) {
      b.addEventListener('click', function () {
        var v = Number(b.getAttribute('data-speed'));
        state.speed = v;
        lsSet(LS.speed, v);
        $$('[data-speed]').forEach(function (x) { x.classList.toggle('on', x === b); });
        if (players) { applyRate(players.ref); applyRate(players.take); }
        toast(v === 1 ? '1.0배 속도' : v + '배 속도로 들어요', 1400);
      });
    });

    // 무음 자르기
    el['trim-toggle'].addEventListener('change', function () {
      state.trim = this.checked;
      lsSet(LS.trim, state.trim);
      if (players) { players.ref.pause(); players.take.pause(); }
      state.playToken++;
      Object.keys(state.urlCache).forEach(function (k) {
        try { URL.revokeObjectURL(state.urlCache[k]); } catch (e) {}
        delete state.urlCache[k];
      });
      Object.keys(state.analyses).forEach(function (k) { delete state.analyses[k]; });
      warmUrls();
      refreshAnalysis();
      toast(state.trim ? '앞뒤 무음을 잘라서 비교해요' : '원본 파일 그대로 비교해요', 1600);
    });

    // 그래프 축
    $$('[data-graph]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.graphMode = b.getAttribute('data-graph');
        lsSet(LS.graph, state.graphMode);
        $$('[data-graph]').forEach(function (x) { x.classList.toggle('on', x === b); });
        drawGraph();
      });
    });

    // 다시 분석
    el['btn-reanalyze'].addEventListener('click', function () {
      Object.keys(state.analyses).forEach(function (k) { delete state.analyses[k]; });
      refreshAnalysis();
      toast('다시 분석하고 있어요', 1500);
    });

    // 탭 이동
    $$('[data-goto]').forEach(function (b) {
      b.addEventListener('click', function () { setTab(b.getAttribute('data-goto')); });
    });
    el['go-analyze'].addEventListener('click', function () {
      if (!state.refId || !state.takeId) {
        toast(!state.refId ? '먼저 원본 클립을 올려 주세요' : '이제 내 녹음을 만들어 주세요');
        return;
      }
      setTab('analyze');
    });

    // 대사 노트
    el['btn-add-line'].addEventListener('click', function () {
      el['line-form'].hidden = !el['line-form'].hidden;
      if (!el['line-form'].hidden) el['line-jp'].focus();
    });
    el['line-cancel'].addEventListener('click', function () {
      el['line-form'].hidden = true;
      el['line-form'].reset();
    });
    el['line-form'].addEventListener('submit', function (e) {
      e.preventDefault();
      var jp = el['line-jp'].value.trim();
      if (!jp) { el['line-jp'].focus(); return; }
      addLine(jp, el['line-kr'].value.trim(), el['line-tip'].value.trim());
      el['line-form'].reset();
      el['line-form'].hidden = true;
      toast('내 대사를 추가했어요');
    });

    // 현재 대사 해제
    el['now-line-clear'].addEventListener('click', function () {
      state.currentLineId = null;
      lsSet(LS.line, null);
      renderNowLine();
      renderDeck();
    });

    // 인트로 / 도움말
    el['intro-close'].addEventListener('click', function () {
      el['intro-card'].hidden = true;
      lsSet(LS.intro, true);
    });
    el['btn-help'].addEventListener('click', function () { el['help-sheet'].hidden = false; });
    $$('[data-close-sheet]').forEach(function (b) {
      b.addEventListener('click', function () { el['help-sheet'].hidden = true; });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') el['help-sheet'].hidden = true;
    });

    // 크기 변경
    var rt = 0;
    window.addEventListener('resize', function () {
      clearTimeout(rt);
      rt = setTimeout(function () { drawGraph(); }, 120);
    });
    if (window.ResizeObserver) {
      var ro = new ResizeObserver(function () { drawGraph(); });
      ro.observe(el['pitch-canvas'].parentElement);
    }
  }

  async function playSingle(which) {
    initPlayers();
    var id = which === 'ref' ? state.refId : state.takeId;
    if (!id) { toast(which === 'ref' ? '원본 클립이 없어요' : '내 녹음이 없어요'); return; }
    await AN.audio.resume();
    stopAll(true);
    var token = ++state.playToken;
    state.playing = true;
    setStatus(which === 'ref' ? '원본 재생 중…' : '내 녹음 재생 중…', true);
    startPlayheadLoop();
    await playEl(which, token);
    if (token !== state.playToken) return;
    state.playing = false;
    setStatus('원본 → 0.3초 쉼 → 내 녹음 순서로 재생돼요', false);
    el['btn-stop-ab'].disabled = true;
    el['btn-ab'].classList.remove('live');
    drawGraph();
  }

  /* ---------------- 시작 ---------------- */
  async function loadClips() {
    var list;
    try {
      list = await AN.db.all();
    } catch (e) {
      list = [];
    }
    list.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    state.refs = list.filter(function (c) { return c.kind === 'ref'; });
    state.takes = list.filter(function (c) { return c.kind === 'take'; });
    var sel = state.sel || {};
    var savedRef = state.refs.filter(function (c) { return c.id === sel.ref; })[0];
    var savedTake = state.takes.filter(function (c) { return c.id === sel.take; })[0];
    if (savedRef) state.refId = savedRef.id;
    else if (state.refs[0]) state.refId = state.refs[0].id;
    if (savedTake) state.takeId = savedTake.id;
    else if (state.takes[0]) state.takeId = state.takes[0].id;
  }

  function applyPrefsToUI() {
    el['trim-toggle'].checked = state.trim;
    $$('[data-speed]').forEach(function (b) {
      b.classList.toggle('on', Number(b.getAttribute('data-speed')) === state.speed);
    });
    $$('[data-graph]').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-graph') === state.graphMode);
    });
  }

  async function init() {
    cacheDom();
    initPlayers();
    applyPrefsToUI();
    bind();
    renderDeck();
    renderNowLine();

    if (!lsGet(LS.intro, false)) el['intro-card'].hidden = false;

    await loadClips();
    renderRefs();
    renderTakes();
    updateABHeader();

    setTab(lsGet(LS.tab, 'studio') || 'studio');
    warmUrls();

    if (AN.db.isMemory && AN.db.isMemory()) {
      toast('이 브라우저에서는 저장 공간을 쓸 수 없어 이번 방문에만 보관돼요', 4000);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
