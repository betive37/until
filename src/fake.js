// 가짜 1주일 기록 생성기(실제 메시지 아님) → 작품 내부 형식(uylg/1).
// 실제 기록을 넣을 때는 importers/가 같은 형식을 만든다. 형식 설명: docs/data-format.md
// 브라우저(window.UYLG.fake)와 Node(require) 모두에서 쓴다.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.UYLG = root.UYLG || {}).fake = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- 결정적 난수 ----------
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function gauss(rnd) {
    const u = Math.max(rnd(), 1e-9), v = rnd();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  function lognormal(rnd, mu, sigma) { return Math.exp(mu + sigma * gauss(rnd)); }

  const WEEK_MIN = 7 * 24 * 60;
  // 가짜 기록의 주 시작: 2026-11-16(월) 00:00 KST
  const BASE_MS = Date.UTC(2026, 10, 15, 15, 0, 0);
  const HOUR_WEIGHT_B = [0.2,0.1,0.05,0.03,0.02,0.05,0.2,0.5,0.8,0.7,0.6,0.7,1.0,0.8,0.6,0.6,0.7,0.9,1.1,1.3,1.4,1.3,1.0,0.6];
  const HOUR_WEIGHT_A = [0.6,0.5,0.3,0.1,0.05,0.05,0.1,0.3,0.6,1.0,1.2,1.1,0.7,1.0,1.2,1.1,0.9,0.6,0.5,0.6,0.8,1.0,1.1,0.9];

  function pickHour(rnd, w) {
    const total = w.reduce((s, x) => s + x, 0);
    let r = rnd() * total;
    for (let h = 0; h < 24; h++) { r -= w[h]; if (r <= 0) return h; }
    return 23;
  }

  // 원시 가짜 주: t는 주 시작부터의 분(A는 소수, B는 정수 분).
  function makeWeek(seed) {
    const rnd = mulberry32(seed || 1126);
    // B: 카카오톡 방. 이름은 이미 기호로 익명화된 상태를 가정한다.
    const contacts = [
      { id: 'r1', group: false, members: ['F'], pace: 0.6 },
      { id: 'r2', group: false, members: ['M'], pace: 1.6 },
      { id: 'r3', group: false, members: ['L'], pace: 0.3 },
      { id: 'r4', group: false, members: ['C'], pace: 2.2 },
      { id: 'r5', group: true, members: ['G1', 'G2', 'G3', 'G4'], pace: 0.8 },
      { id: 'r6', group: false, members: ['O'], pace: 3.5 },
    ];
    const human = [];
    for (const c of contacts) {
      const sessions = Math.round(6 + rnd() * 14 / c.pace);
      for (let s = 0; s < sessions; s++) {
        const day = Math.floor(rnd() * 7);
        let t = day * 1440 + pickHour(rnd, HOUR_WEIGHT_B) * 60 + Math.floor(rnd() * 60);
        let who = rnd() < 0.5 ? 'me' : 'them';
        const turns = 2 + Math.floor(rnd() * (c.group ? 20 : 12));
        for (let k = 0; k < turns && t < WEEK_MIN; k++) {
          const latency = k === 0 ? 0 : Math.round(lognormal(rnd, 4.2 + c.pace, 1.4));
          t += latency / 60;
          if (t >= WEEK_MIN) break;
          const r = rnd();
          const kind = r < 0.1 ? 'emoticon' : r < 0.14 ? 'photo' : 'text';
          const len = kind === 'text' ? Math.max(1, Math.round(lognormal(rnd, 2.4, 0.8))) : 0;
          human.push({
            t: Math.floor(t), who, room: c.id,
            sender: who === 'me' ? 'me' : c.members[Math.floor(rnd() * c.members.length)],
            kind, len,
          });
          if (rnd() < 0.08) break; // 읽고 답 없음
          if (rnd() < 0.7) who = who === 'me' ? 'them' : 'me';
        }
      }
    }
    // A: Discord 주인↔Dori. 스레드(작업) 단위. 주인은 짧은 지시, Dori는 👀 후 길게 보고.
    const ai = [];
    const threads = [];
    const nThreads = 26;
    for (let s = 0; s < nThreads; s++) {
      const day = Math.floor(rnd() * 7);
      let t = day * 1440 + pickHour(rnd, HOUR_WEIGHT_A) * 60 + rnd() * 60;
      const th = { id: 'th' + s, done: false };
      threads.push(th);
      const turns = 2 + Math.floor(rnd() * 7);
      for (let k = 0; k < turns && t < WEEK_MIN; k++) {
        const voice = rnd() < 0.15;
        const ulen = Math.max(2, Math.round(lognormal(rnd, k === 0 ? 4.2 : 2.2, 0.7)) * (voice ? 3 : 1));
        ai.push({ t, who: 'me', thread: th.id, len: ulen, voice, eyes: true });
        const replies = 1 + Math.floor(rnd() * 3); // 진행 보고가 여러 번 올 수 있다
        for (let j = 0; j < replies; j++) {
          const lat = Math.round(lognormal(rnd, j === 0 ? 4.0 : 5.5, 0.6)); // 수십 초~수 분
          t += lat / 60;
          ai.push({ t, who: 'ai', thread: th.id, len: Math.round(lognormal(rnd, 6.0, 0.6)) });
        }
        t += lognormal(rnd, 2.5, 1.2);
      }
      if (rnd() < 0.8) th.done = true; // ✅
    }
    human.sort((a, b) => a.t - b.t);
    ai.sort((a, b) => a.t - b.t);
    return { human, ai, contacts, threads };
  }

  // 원시 가짜 주 → 내부 형식(uylg/1). 가져오기 코드가 만드는 것과 같은 모양이다.
  function toDataset(week) {
    const endMs = BASE_MS + WEEK_MIN * 60000;
    const a = {
      source: 'fake-discord', endMs,
      rooms: week.threads.map((th) => ({ id: th.id, done: th.done, endMs })),
      msgs: week.ai.filter((m) => m.t < WEEK_MIN).map((m) => ({
        ms: BASE_MS + Math.round(m.t * 60000), res: 1, room: m.thread,
        who: m.who === 'me' ? 'me' : 'other', sender: m.who === 'me' ? 'me' : 'dori',
        // 디스코드 음성 메시지는 본문이 비어 있다(받아쓰기는 기록에 없음) → 글자 수 0
        len: m.voice ? 0 : m.len, kind: m.voice ? 'voice' : 'text', eyes: !!m.eyes,
      })),
    };
    const b = {
      source: 'fake-kakao', endMs,
      rooms: week.contacts.map((c) => ({ id: c.id, group: c.group, people: c.members.length + 1, endMs })),
      msgs: week.human.map((m) => ({
        ms: BASE_MS + m.t * 60000, res: 60000, room: m.room,
        who: m.who === 'me' ? 'me' : 'other', sender: m.sender, len: m.len, kind: m.kind,
      })),
    };
    return { format: 'uylg/1', fake: true, a, b };
  }

  function makeDataset(seed) { return toDataset(makeWeek(seed)); }

  return { mulberry32, gauss, lognormal, makeWeek, toDataset, makeDataset, BASE_MS, WEEK_MIN };
});
