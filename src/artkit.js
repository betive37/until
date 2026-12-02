// 오디오·화면 공용 모듈(브라우저 전용). 외부 라이브러리 없이 Web Audio API만 쓴다.
// 원본: 작품 리서치 프로토타입의 assets/common.js 중 이 작품이 쓰는 부분을 옮겨 다듬었다.
// - 소리 노드는 모두 track()으로 세고, 끝나면 연결을 끊는다(하루 종일 켜 둘 때 노드가 쌓이지 않게. stats()로 확인).
// - heardTime(): 지금 스피커에서 나오고 있는 소리의 오디오 시각. 화면 표지는 이 시각에 맞춰 그린다(소리보다 먼저 보이지 않게).
(function (global) {
  'use strict';

  let ctx = null, master = null, reverb = null, reverbSend = null, analyser = null;
  let live = 0, started = 0;

  // 현재 출력 RMS (0..1). 자동 점검에 쓴다.
  function level() {
    if (!analyser) return 0;
    const buf = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(buf);
    let s = 0; for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
    return Math.sqrt(s / buf.length);
  }

  function impulse(c, seconds, decay) {
    const rate = c.sampleRate, len = Math.floor(rate * seconds);
    const buf = c.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  // iPad Safari: AudioContext는 사용자 제스처(손을 떼는 쪽: click·touchend·pointerup) 안에서 만들거나 resume해야 한다.
  // 무음 스위치가 켜져 있어도 들리도록 audioSession 타입을 playback으로 둔다(지원 브라우저만, 컨텍스트 생성 전에).
  function unlock() {
    if (!ctx) {
      if ('audioSession' in navigator) navigator.audioSession.type = 'playback';
      const AC = global.AudioContext || global.webkitAudioContext;
      ctx = new AC({ latencyHint: 'interactive' });
      ctx.onstatechange = () => offerResume();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.25;
      master = ctx.createGain(); master.gain.value = 0.8;
      // 전시장 출력(주인 지시 2026-12-02 "아이패드 최대 음량에서도 작다"): 압축 뒤 최고점이 −19dBFS라 +12dB(×4) 올리고,
      // 겹친 소리가 0dBFS를 넘지 않게 −1dB 리미터를 둔다.
      const makeup = ctx.createGain(); makeup.gain.value = 4;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -1; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = 0.001; limiter.release.value = 0.1;
      analyser = ctx.createAnalyser(); analyser.fftSize = 1024;
      master.connect(comp).connect(makeup).connect(limiter).connect(analyser).connect(ctx.destination);
      reverb = ctx.createConvolver(); reverb.buffer = impulse(ctx, 3.2, 2.6);
      reverbSend = ctx.createGain(); reverbSend.gain.value = 0.35;
      reverbSend.connect(reverb).connect(master);
      // 무음 버퍼 한 번 재생(구형 iOS 잠금 해제)
      const b = ctx.createBuffer(1, 1, 22050), s = ctx.createBufferSource();
      s.buffer = b; s.connect(ctx.destination); s.start(0);
      // 출력 지연 로그와 화면 늦추기는 shared/design-kit.js audioLatency()(작품 src/app.js가 부른다)
    }
    if (ctx.state !== 'running') ctx.resume();
    return ctx;
  }

  // 출력 지연(ms): 오디오 시각이 실제로 스피커에서 들리기까지
  function latencyMs() {
    if (!ctx) return 0;
    return ((ctx.outputLatency || 0) + (ctx.baseLatency || 0)) * 1000;
  }
  // 지금 들리고 있는 소리의 오디오 시각(초)
  function heardTime() {
    if (!ctx) return 0;
    if (ctx.getOutputTimestamp) {
      const ts = ctx.getOutputTimestamp();
      if (ts && ts.contextTime > 0 && ts.performanceTime > 0) {
        return Math.min(ctx.currentTime, ts.contextTime + (performance.now() - ts.performanceTime) / 1000);
      }
    }
    return Math.max(0, ctx.currentTime - latencyMs() / 1000);
  }

  // 소리 노드 세기: 소스가 끝나면(ended) 같이 만든 노드들의 연결을 끊는다.
  function track(src, chain) {
    live++; started++;
    src.addEventListener('ended', () => {
      live--;
      for (const n of chain || []) { try { n.disconnect(); } catch (_) { /* 이미 끊김 */ } }
    }, { once: true });
    return src;
  }
  function stats() { return { live, started }; }

  // 출구: (팬) → master, 잔향 보내기(선택). 돌려준 input에 연결하고, 같이 끊을 노드 목록을 받는다.
  function out(opts) {
    const c = unlock();
    const input = c.createGain();
    const nodes = [input];
    if (c.createStereoPanner && opts && opts.pan) {
      const p = c.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, opts.pan));
      input.connect(p); p.connect(master); nodes.push(p);
    } else input.connect(master);
    if (opts && opts.wet) { const w = c.createGain(); w.gain.value = opts.wet; input.connect(w); w.connect(reverbSend); nodes.push(w); }
    return { input, nodes };
  }

  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  // 한 음: type, midi|freq, dur, vel, attack, glideTo, cutoff, pan, wet, delay|at
  // 돌려준 cancel()은 아직 시작 안 한 음은 울리지 않게, 울리는 음은 짧게 거둔다.
  function note(opts) {
    const c = unlock();
    const t0 = opts.at != null ? Math.max(opts.at, c.currentTime) : c.currentTime + (opts.delay || 0);
    const dur = opts.dur || 0.6;
    const vel = opts.vel == null ? 0.5 : opts.vel;
    const osc = c.createOscillator();
    osc.type = opts.type || 'sine';
    osc.frequency.setValueAtTime(opts.freq || mtof(opts.midi || 60), t0);
    if (opts.detune) osc.detune.setValueAtTime(opts.detune, t0);
    if (opts.glideTo) osc.frequency.exponentialRampToValueAtTime(opts.glideTo, t0 + dur);
    const g = c.createGain();
    const atk = opts.attack || 0.008;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(vel, 0.0002), t0 + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    const o = out(opts);
    const chain = [osc, g, ...o.nodes];
    let node = osc;
    if (opts.cutoff) {
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = opts.cutoff; f.Q.value = opts.q || 0.7;
      node.connect(f); node = f; chain.push(f);
    }
    node.connect(g); g.connect(o.input);
    track(osc, chain);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
    return {
      osc, gain: g, t0,
      cancel() {
        const now = c.currentTime;
        try {
          if (t0 > now) osc.stop(now); // 시작 시각보다 이른 stop → 울리지 않는다
          else { g.gain.cancelScheduledValues(now); g.gain.setTargetAtTime(0.0001, now, 0.02); osc.stop(now + 0.12); }
        } catch (_) { /* 이미 멈춤 */ }
      },
    };
  }

  // 지속음(드론) — stop(fade, at)로 끈다
  function drone(opts) {
    const c = unlock();
    const t0 = opts.at != null ? Math.max(opts.at, c.currentTime) : c.currentTime;
    const osc = c.createOscillator(); osc.type = opts.type || 'sine';
    osc.frequency.value = opts.freq || mtof(opts.midi || 48);
    if (opts.detune) osc.detune.value = opts.detune;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = opts.cutoff || 1200; f.Q.value = opts.q || 0.7;
    const g = c.createGain(); g.gain.value = 0.0001;
    g.gain.setTargetAtTime(opts.vel || 0.08, t0, opts.fadeIn || 0.4);
    const o = out(opts);
    osc.connect(f).connect(g).connect(o.input);
    track(osc, [osc, f, g, ...o.nodes]);
    osc.start(t0);
    return { stop: stopper(c, [g.gain], [osc]) };
  }

  // 지속음 끄기: 예약한 끝(at)보다 먼저 다시 부르면(관객이 먼저 뗌) 더 이른 쪽으로 다시 건다.
  function stopper(c, gains, sources) {
    let stopAt = Infinity;
    return function stop(fade, at) {
      fade = fade || 0.3;
      const when = Math.max(at || 0, c.currentTime);
      if (when >= stopAt) return;
      stopAt = when;
      for (const p of gains) { p.cancelScheduledValues(when); p.setTargetAtTime(0.0001, when, fade); }
      for (const s of sources) { try { s.stop(when + fade * 6); } catch (_) { /* 이미 멈춤 */ } }
    };
  }

  function noiseBurst(opts) {
    const c = unlock();
    const dur = opts.dur || 0.2;
    const len = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const s = c.createBufferSource(); s.buffer = buf;
    const f = c.createBiquadFilter(); f.type = opts.filter || 'bandpass'; f.frequency.value = opts.freq || 2000; f.Q.value = opts.q || 4;
    const g = c.createGain(); const t0 = opts.at != null ? Math.max(opts.at, c.currentTime) : c.currentTime + (opts.delay || 0);
    g.gain.setValueAtTime(opts.vel || 0.2, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    const o = out(opts);
    s.connect(f).connect(g).connect(o.input);
    track(s, [s, f, g, ...o.nodes]);
    s.start(t0);
    return { cancel() { try { s.stop(Math.max(c.currentTime, t0)); } catch (_) { /* 이미 멈춤 */ } } };
  }

  // ---------- 화면 켜 두기(Wake Lock) ----------
  // iPadOS Safari 16.4+. 홈 화면 앱에서는 18.4 전까지 버그가 있어 iPad 설정의 '자동 잠금: 안 함'을 함께 쓴다(docs/ipad-setup.md).
  let wakeWanted = false, wakeLock = null, wakeState = 'off';
  async function keepAwake() {
    wakeWanted = true;
    if (!('wakeLock' in navigator)) { wakeState = 'unsupported'; return wakeState; }
    if (wakeLock && !wakeLock.released) return wakeState;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeState = 'on';
      wakeLock.addEventListener('release', () => { wakeState = 'released'; });
    } catch (e) { wakeState = 'error:' + (e && e.name); }
    return wakeState;
  }
  document.addEventListener('visibilitychange', () => { if (wakeWanted && document.visibilityState === 'visible') keepAwake(); });

  // 소리 켜기 덮개 .gate(docs/design-addendum.md 2절·5.1절). iPadOS는 손을 뗄 때(click)만 오디오를 켜 주므로 첫 접촉은 '톡'이다.
  // 투명 층이라 아래 캔버스가 그대로 보이고, 가운데 안내 한 줄(.hint)만 있다. 오디오가 실제로 running이 된 뒤에 사라진다.
  // opts: { text, place(hint), decorate(ov), onDown(ev), onStart(ev), onShow(ov), onLeave() } — 다시 듣기 덮개도 같은 opts로 띄운다.
  const GATE_TEXT = '한 번 톡 쳐 보세요';
  const RESUME_TEXT = '다시 들으려면 한 번 톡 쳐 보세요';
  const FAIL_TEXT = '소리가 아직 켜지지 않았어요 · 한 번 더 톡 쳐 보세요';
  const gated = [];
  function msVar(name) {
    const s = getComputedStyle(document.documentElement).getPropertyValue(name).trim(), n = parseFloat(s);
    return /ms$/.test(s) ? n : /s$/.test(s) ? n * 1000 : n || 0;
  }
  function showGate(el, opts, resume) {
    const ov = document.createElement('div');
    ov.className = 'gate' + (resume ? ' is-resume' : '');
    ov.setAttribute('role', 'button');
    ov.tabIndex = 0;
    const hint = document.createElement('p');
    hint.className = 'hint';
    const hand = document.createElement('i'); hand.className = 'icon-hand tap';
    const span = document.createElement('span'); span.textContent = resume ? RESUME_TEXT : (opts.text || GATE_TEXT);
    hint.append(hand, span);
    ov.appendChild(hint);
    if (opts.place) opts.place(hint); else { hint.style.left = '50%'; hint.style.top = '50%'; }
    if (opts.decorate) opts.decorate(ov, resume);
    el.appendChild(ov);
    let left = false;
    const leave = (ev) => {
      if (left) return;
      left = true;
      ov.classList.add('is-leaving');
      setTimeout(() => ov.remove(), msVar('--t-trace'));
      if (!gated.some((g) => g.el === el)) gated.push({ el, opts });
      if (opts.onLeave) opts.onLeave();
      if (opts.onStart) opts.onStart(ev, resume);
    };
    if (opts.onDown) ov.addEventListener('pointerdown', (ev) => opts.onDown(ev, resume));
    ov.addEventListener('click', (ev) => {
      ev.preventDefault();
      if (left || ov.dataset.skip) return;
      const c = unlock();
      keepAwake();
      if (c.state === 'running') { leave(ev); return; }
      // 5.2절: 톡 뒤에도 running이 아니면 덮개를 남기고 문구만 바꾼다
      const fail = () => { if (!left && c.state !== 'running') span.textContent = FAIL_TEXT; };
      c.resume().then(() => (c.state === 'running' ? leave(ev) : fail()), fail);
      setTimeout(fail, 600);
    });
    if (opts.onShow) opts.onShow(ov, resume);
    return ov;
  }
  function gate(el, opts) {
    // iOS Safari는 viewport 설정과 무관하게 핀치 확대를 허용한다 → 비표준 gesture 이벤트도 막는다(touch-action: none과 함께).
    el.addEventListener('gesturestart', (e) => e.preventDefault());
    el.addEventListener('gesturechange', (e) => e.preventDefault());
    return showGate(el, opts || {}, false);
  }
  // 덮개 없이 시작한 화면(첫 누름에 바로 시작)도 오디오가 멈추면 다시 듣기 덮개를 받는다
  function watchResume(el, opts) { if (!gated.some((g) => g.el === el)) gated.push({ el, opts: opts || {} }); }

  // 화면 잠금·앱 전환 뒤 iOS는 AudioContext를 'interrupted'/'suspended'로 둔다.
  // 화면이 다시 보이는데 멈춰 있으면 다시 듣기 덮개(.gate.is-resume)를 띄워 그 톡 안에서 resume.
  function offerResume() {
    if (!ctx || ctx.state === 'running' || document.visibilityState !== 'visible') return;
    for (const g of gated) if (!g.el.querySelector(':scope > .gate')) showGate(g.el, g.opts, true);
  }
  document.addEventListener('visibilitychange', offerResume);

  // 캔버스 DPR 맞춤
  function fitCanvas(canvas) {
    const dpr = global.devicePixelRatio || 1;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    const g = canvas.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { g, w, h };
  }

  (global.UYLG = global.UYLG || {}).kit = {
    unlock, note, drone, noiseBurst, out, track, stopper, stats, mtof, gate, watchResume, fitCanvas, level, heardTime, latencyMs, keepAwake,
    get ctx() { return ctx; }, get wakeState() { return wakeState; },
  };
})(window);
