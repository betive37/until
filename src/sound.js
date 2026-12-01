// 「놓기 전까지」의 소리(브라우저 전용). 두 쪽 같은 규칙: 쪽에 따라 바뀌는 것은 팬(누른 손가락 x)뿐이다.
// 대기음 설계값은 src/sound-spec.js, 고르는 값은 src/config.js의 drone. 근거: docs/sound.md
// 모든 함수는 { pan, at }를 받는다. at(오디오 시각)을 주면 그 시각에 정확히 울리게 미리 걸어 두고, 돌려준 것을 cancel()로 거둘 수 있다.
(function (global) {
  'use strict';
  const U = global.UYLG;
  const K = U.kit;
  const SPEC = U.soundSpec;

  const waves = new WeakMap();
  function breathWave(c, partials) {
    if (waves.has(c)) return waves.get(c);
    const n = Math.max(...partials.map(([k]) => k)) + 1;
    const real = new Float32Array(n), imag = new Float32Array(n);
    for (const [k, a] of partials) imag[k] = a;
    const w = c.createPeriodicWave(real, imag); // 기본: 최대 진폭 1로 정규화(sound-spec의 지표 계산과 같다)
    waves.set(c, w);
    return w;
  }

  // 대기음. o: { preset, night, pan, at, breathSec, detune }
  //   breath의 진폭 숨은 at부터 사인 위상 0으로 시작한다 → 화면의 원도 같은 시각·같은 주기로 숨 쉬면 소리와 맞는다.
  function startWait(o) {
    const p = SPEC.PRESETS[o.preset] || SPEC.PRESETS.breath;
    const c = K.unlock();
    const t0 = o.at != null ? Math.max(o.at, c.currentTime) : c.currentTime;
    if (p.kind === 'classic') {
      const ds = p.voices.map((v) => K.drone({
        type: v.type, freq: v.f0, cutoff: o.night ? v.cutoff.night : v.cutoff.day, q: p.q,
        vel: v.vel, fadeIn: v.fadeIn, wet: v.wet, pan: o.pan, at: t0, detune: o.detune,
      }));
      return { t0, stop(fade, at) { for (const d of ds) d.stop(fade, at); } };
    }
    const cut = o.night ? p.cutoff.night : p.cutoff.day;
    const osc = c.createOscillator();
    osc.setPeriodicWave(breathWave(c, p.partials));
    osc.frequency.value = p.f0;
    if (o.detune) osc.detune.value = o.detune;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = p.q;
    lp.frequency.setValueAtTime(cut, t0);
    lp.frequency.setTargetAtTime(cut * p.settle.cutoff, t0 + p.settle.after, p.settle.tau);
    // 필터 떠돌기(숨과 다른 더 느린 주기)
    const drift = c.createOscillator(); drift.frequency.value = p.drift.rate;
    const driftAmt = c.createGain(); driftAmt.gain.value = cut * p.drift.depth;
    drift.connect(driftAmt).connect(lp.frequency);
    // 숨: amp = 1 + depth·sin(2π(t - t0)/breathSec)
    const amp = c.createGain(); amp.gain.value = 1;
    const breath = c.createOscillator(); breath.frequency.value = 1 / (o.breathSec || 3);
    const breathAmt = c.createGain(); breathAmt.gain.value = p.breathDepth;
    breath.connect(breathAmt).connect(amp.gain);
    // 크기: 천천히 켜지고, 몇 초 뒤부터 아주 천천히 조금 작아진다
    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.setTargetAtTime(p.vel, t0, p.fadeIn);
    env.gain.setTargetAtTime(p.vel * p.settle.gain, t0 + p.settle.after, p.settle.tau);
    const out = K.out({ pan: o.pan, wet: p.wet });
    osc.connect(lp).connect(amp).connect(env).connect(out.input);
    const chain = [osc, lp, amp, env, drift, driftAmt, breath, breathAmt, ...out.nodes];
    K.track(osc, chain);
    K.track(drift, []); K.track(breath, []);
    osc.start(t0); drift.start(t0); breath.start(t0);
    return { t0, stop: K.stopper(c, [env.gain], [osc, drift, breath]) };
  }

  function sendClick(o) {
    K.note({ type: 'sine', freq: 180, glideTo: 70, dur: 0.12, vel: 0.5, attack: 0.002, pan: o.pan });
    K.noiseBurst({ freq: 1800, q: 1.2, dur: 0.03, vel: 0.15, pan: o.pan });
  }
  // 👀 접수 표지: 높고 작은 종소리 한 번(표지 소리는 최소 세기로 — 그쪽 화면이 더 '살아 보이지' 않게)
  function eyesBell(o) {
    return [
      K.note({ type: 'triangle', midi: 96, dur: 0.6, vel: 0.12, wet: 0.5, pan: o.pan, at: o.at }),
      K.note({ type: 'sine', midi: 103, dur: 0.4, vel: 0.05, wet: 0.5, pan: o.pan, at: o.at }),
    ];
  }
  // 답 도착: 답 길이만큼 지속되는 같은 음색의 화음(두 쪽 같은 규칙, 길이만 데이터가 정함). ✅면 완전종지.
  function arrive(pair, o) {
    const at = o.at, pan = o.pan;
    if (pair.replyKind === 'photo' || pair.replyKind === 'video') return [K.noiseBurst({ freq: 4000, q: 0.8, dur: 0.05, vel: 0.35, pan, at })]; // 셔터 한 번
    if (pair.replyKind === 'emoticon') return [K.noiseBurst({ filter: 'bandpass', freq: 700, q: 1.5, dur: 0.25, vel: 0.12, pan, at })]; // 음높이 없는 한 번
    const dur = Math.min(8, 0.35 + (pair.replyLen || 4) / 70);
    const hs = [50, 57, 62, 66].map((m, i) => K.note({ type: 'triangle', midi: m + 12, dur, vel: 0.07, attack: 0.02 + i * 0.03, cutoff: 2200, wet: 0.5, pan, at }));
    if (pair.done) {
      const base = (at != null ? at : K.ctx.currentTime) + Math.min(dur, 2);
      [55, 59, 62, 67].forEach((m) => hs.push(K.note({ type: 'sine', midi: m + 12, dur: 1.0, vel: 0.06, at: base, wet: 0.6, pan })));
      [50, 57, 62, 66, 69].forEach((m) => hs.push(K.note({ type: 'sine', midi: m + 12, dur: 2.4, vel: 0.07, at: base + 0.9, wet: 0.7, pan })));
    }
    return hs;
  }
  // 관객이 먼저 뗌: 중립적으로 내려앉는 한 음
  function listenStopped(o) {
    return [K.note({ type: 'sine', midi: 57, glideTo: K.mtof(55), dur: 0.9, vel: 0.06, wet: 0.3, pan: o.pan })];
  }
  // 기록 안에 후속 응답 없음: 풀리지 않는 2도가 천천히 어긋나며 사라짐
  function noFollowUp(o) {
    const a = K.note({ type: 'sine', midi: 69, dur: 2.6, vel: 0.08, wet: 0.5, pan: o.pan, at: o.at });
    const b = K.note({ type: 'sine', midi: 71, dur: 2.6, vel: 0.08, wet: 0.5, pan: o.pan, at: o.at });
    b.osc.detune.linearRampToValueAtTime(-60, b.t0 + 2.6);
    return [a, b];
  }

  // 누른 손가락 x → 팬. 화면 왼쪽 끝 -side, 오른쪽 끝 +side(디자인 토큰 --pan-side)
  function panFor(x, width, side) {
    if (!(width > 0)) return 0;
    return Math.max(-1, Math.min(1, (x / width) * 2 - 1)) * side;
  }

  U.sound = { startWait, sendClick, eyesBell, arrive, listenStopped, noFollowUp, panFor };
})(window);
