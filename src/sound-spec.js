// 대기음 설계값과 그 객관 지표(브라우저 없이 계산). 소리를 실제로 내는 코드는 src/sound.js가 이 값을 읽는다.
// 근거와 고른 이유: docs/sound.md. 작가가 고르는 값은 src/config.js의 drone('breath' | 'classic').
// 브라우저(window.UYLG.soundSpec)와 Node(require) 모두에서 쓴다.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.UYLG = root.UYLG || {}).soundSpec = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PRESETS = {
    // 2단계 기본. 옥타브 배음만(55·110·220·440Hz) — 이웃 배음이 한 임계대역 안에 들지 않아 거칠기(55Hz 맥놀이)가 거의 없다.
    // 에너지 중심을 220Hz 둘레에 두어 iPad 내장 스피커(저역이 약함)에서도 들린다. 진폭은 숨 주기(theme.css --t-breath)로
    // 아주 느리게 오르내리고(원의 숨과 같은 주기·같은 위상), 필터는 그와 맞지 않는 더 느린 주기로 떠돌아 오래 들어도 같은 소리가 반복되지 않는다.
    // 첫 몇 초 뒤에는 천천히 조금 작아지고 어두워진다(오래 누를수록 귀가 쉰다). 두 쪽 같은 규칙.
    breath: {
      kind: 'breath',
      f0: 55,
      partials: [[1, 0.45], [2, 0.8], [4, 1.0], [8, 0.3]],
      cutoff: { day: 1000, night: 520 }, q: 0.5,
      vel: 0.034,                // 낮 소리의 RMS를 classic과 같게(들리는 대역이 넓어 실제로는 더 잘 들린다 → 실기기에서 음량 확인)
      fadeIn: 0.5,               // 시작(초, setTargetAtTime 시간상수)
      breathDepth: 0.2,          // 숨: 진폭 ±20%
      drift: { rate: 0.071, depth: 0.2 },  // 필터 떠돌기: 약 14초 주기, ±20%
      settle: { after: 4, gain: 0.72, cutoff: 0.8, tau: 30 },  // 4초 뒤부터 시간상수 30초로 72%·80%까지
      wet: 0.18,
    },
    // 1단계 소리(비교용): 55Hz 톱니파 + 82.4Hz 삼각파, 낮은 통과 필터. 변하지 않는다.
    classic: {
      kind: 'classic',
      voices: [
        { type: 'sawtooth', f0: 55, cutoff: { day: 560, night: 240 }, vel: 0.025, fadeIn: 0.8, wet: 0.2 },
        { type: 'triangle', f0: 82.4, cutoff: { day: 728, night: 312 }, vel: 0.02, fadeIn: 1.2, wet: 0 },
      ],
      q: 0.7,
    },
  };

  // ---------- 객관 지표(근사) ----------
  // 2차 저역 통과(바이쿼드) 크기 응답
  function lowpassGain(f, fc, q) {
    const x = f / fc;
    return 1 / Math.sqrt((1 - x * x) ** 2 + (x / q) ** 2);
  }
  // 기본 파형의 배음 진폭(최대 진폭 1 기준 푸리에 계수)
  function waveformPartials(type, n) {
    const out = [];
    for (let k = 1; k <= n; k++) {
      if (type === 'sine') { if (k === 1) out.push([1, 1]); }
      else if (type === 'sawtooth') out.push([k, 2 / (Math.PI * k)]);
      else if (type === 'triangle') { if (k % 2) out.push([k, 8 / (Math.PI * Math.PI * k * k)]); }
      else if (type === 'square') { if (k % 2) out.push([k, 4 / (Math.PI * k)]); }
    }
    return out;
  }
  // 사용자 배음표: Web Audio는 최대 진폭이 1이 되게 정규화한다 → 같은 정규화를 수치로
  function normalizePeak(parts) {
    let peak = 0;
    const N = 2048;
    for (let i = 0; i < N; i++) {
      const t = i / N;
      let v = 0;
      for (const [k, a] of parts) v += a * Math.sin(2 * Math.PI * k * t);
      peak = Math.max(peak, Math.abs(v));
    }
    return parts.map(([k, a]) => [k, a / peak]);
  }

  // 한 프리셋이 내는 부분음 목록 [{ f, a }] (필터 지나 진폭, vel 곱함)
  function spectrum(name, night) {
    const p = PRESETS[name];
    const out = [];
    if (p.kind === 'breath') {
      const fc = night ? p.cutoff.night : p.cutoff.day;
      for (const [k, a] of normalizePeak(p.partials)) {
        const f = p.f0 * k;
        out.push({ f, a: a * p.vel * lowpassGain(f, fc, p.q) });
      }
    } else {
      for (const v of p.voices) {
        const fc = night ? v.cutoff.night : v.cutoff.day;
        for (const [k, a] of waveformPartials(v.type, 60)) {
          const f = v.f0 * k;
          if (f > 12000) break;
          out.push({ f, a: a * v.vel * lowpassGain(f, fc, p.q) });
        }
      }
    }
    return out.sort((x, y) => x.f - y.f);
  }

  // 감각적 거칠기(Plomp & Levelt 1965 곡선의 Sethares 1993 근사). 같은 세기로 맞춘 뒤 잰다(음색만 비교).
  function roughness(parts) {
    const rms = Math.sqrt(parts.reduce((s, p) => s + p.a * p.a / 2, 0)) || 1;
    const a = parts.map((p) => ({ f: p.f, a: p.a / rms }));
    let d = 0;
    for (let i = 0; i < a.length; i++) {
      for (let j = i + 1; j < a.length; j++) {
        const fmin = Math.min(a[i].f, a[j].f), df = Math.abs(a[i].f - a[j].f);
        const s = 0.24 / (0.0207 * fmin + 18.96);
        d += Math.min(a[i].a, a[j].a) * (Math.exp(-3.51 * s * df) - Math.exp(-5.75 * s * df));
      }
    }
    return d;
  }
  function metrics(name, night) {
    const parts = spectrum(name, night);
    const power = parts.reduce((s, p) => s + p.a * p.a / 2, 0);
    const band = (lo, hi) => parts.filter((p) => p.f >= lo && p.f < hi).reduce((s, p) => s + p.a * p.a / 2, 0) / (power || 1);
    return {
      rms: Math.sqrt(power),
      // iPad 내장 스피커가 잘 내는 대역(약 200Hz~4kHz)에 든 에너지 비율. 근사: 실제 스피커 특성은 실기기에서 듣고 확인한다.
      audibleShare: band(200, 4000),
      centroid: parts.reduce((s, p) => s + p.f * p.a * p.a / 2, 0) / (power || 1),
      roughness: roughness(parts),
    };
  }

  return { PRESETS, spectrum, metrics, roughness, lowpassGain, normalizePeak };
});
