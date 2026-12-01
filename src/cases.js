// 내부 형식(uylg/1)의 한 쪽(a: 작가↔Dori, b: 작가↔사람) → 작품이 꺼내 듣는 '기다림 사례'.
// 두 쪽에 같은 규칙을 쓴다:
//   사례 = 작가 메시지 → 같은 방(스레드)의 다음 상대 메시지(창 안. 창은 고정 24시간 또는 관계별 평균×10, src/config.js).
//   작가가 연달아 보낸 말은 마지막 것만 사례로 쓴다(그 다음 말까지가 '기다림'이 아니므로).
//   창 안에 상대 답이 없으면 '기록 내 후속 응답 없음'. 단, 기록 끝까지 창이 다 차지 않은 메시지는
//   결과를 알 수 없으므로(오른쪽 절단) 사례에서 빼고 unknown으로만 센다.
// 시각 해상도(res, ms): 디스코드 1, 카카오톡 txt 60000(분), Mac CSV 1000(초).
// 브라우저(window.UYLG.cases)와 Node(require) 모두에서 쓴다.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.UYLG = root.UYLG || {}).cases = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DAY_MS = 24 * 3600 * 1000;
  const KST_OFFSET_MIN = 540;

  function localHour(ms, offsetMin) {
    const off = (offsetMin == null ? KST_OFFSET_MIN : offsetMin) * 60000;
    return Math.floor((((ms + off) % DAY_MS) + DAY_MS) % DAY_MS / 3600000);
  }
  // 밤(23~7시, 현지 시각)에 보낸 메시지는 대기음이 더 어둡다(두 쪽 같은 규칙).
  function isNight(ms, offsetMin) { const h = localHour(ms, offsetMin); return h >= 23 || h < 7; }

  function byRoom(side) {
    const rooms = new Map();
    for (const r of side.rooms || []) rooms.set(r.id, { room: r, list: [] });
    for (const m of side.msgs) {
      if (!rooms.has(m.room)) rooms.set(m.room, { room: { id: m.room }, list: [] });
      rooms.get(m.room).list.push(m);
    }
    // msgs는 이미 시각 순이어야 한다(같은 분 안에서는 파일 순서). 안정 정렬로 한 번 더 보장.
    for (const v of rooms.values()) v.list.sort((p, q) => p.ms - q.ms);
    return rooms;
  }

  // 작가 말(연달아 보냈으면 마지막) → 상대의 다음 말까지 걸린 시간(ms), maxMs 안의 것만. 상대 규칙의 평균에 쓴다.
  function replyLatencies(list, maxMs) {
    const out = [];
    for (let i = 0; i < list.length - 1; i++) {
      const m = list[i], n = list[i + 1];
      if (m.who === 'me' && n.who !== 'me' && n.ms - m.ms <= maxMs) out.push(n.ms - m.ms);
    }
    return out;
  }
  const meanOf = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
  const REL_MIN_REPLIES = 3; // 관계 하나의 평균을 믿으려면 답이 이만큼은 있어야 한다. 모자라면 그 쪽 전체 평균

  // 방마다 '답 없음' 창(ms).
  //   fixed: 모두 windowMs.
  //   relative: 그 방의 평균 응답 지연 × relFactor, [relMinMs, relMaxMs]로 자름(Kalman, Ravid, Raban & Rafaeli 2006).
  function roomWindows(rooms, opts) {
    const fixed = opts.windowMs || DAY_MS;
    const out = new Map();
    if (opts.rule !== 'relative') { for (const { room } of rooms) out.set(room.id, { win: fixed, basis: 'fixed', n: 0, meanMs: null }); return out; }
    const maxW = opts.relMaxMs || 7 * DAY_MS, minW = opts.relMinMs || 10 * 60000, factor = opts.relFactor || 10;
    const per = new Map(), all = [];
    for (const { room, list } of rooms) { const xs = replyLatencies(list, maxW); per.set(room.id, xs); all.push(...xs); }
    const sideMean = meanOf(all);
    for (const { room } of rooms) {
      const xs = per.get(room.id);
      const own = xs.length >= REL_MIN_REPLIES;
      const m = own ? meanOf(xs) : sideMean;
      out.set(room.id, m == null
        ? { win: fixed, basis: 'fixed', n: xs.length, meanMs: null }
        : { win: Math.min(maxW, Math.max(minW, factor * m)), basis: own ? 'room' : 'side', n: xs.length, meanMs: m });
    }
    return out;
  }

  // opts: { rule: 'fixed'|'relative', windowMs = 24h, relFactor, relMinMs, relMaxMs,
  //         includeGroups = true, fromMs, toMs (보낸 시각으로 고르는 기간), tzOffsetMin = 540 }
  // 기간 밖에서 온 답도 답으로 센다(기간은 '어떤 말을 사례로 쓸지'만 정한다).
  function buildSide(side, opts) {
    opts = opts || {};
    const inPeriod = (ms) => (opts.fromMs == null || ms >= opts.fromMs) && (opts.toMs == null || ms < opts.toMs);
    const cases = [], own = [], roomInfo = [];
    let unknown = 0, skippedGroups = 0;
    const rooms = [];
    for (const r of byRoom(side).values()) {
      if (opts.includeGroups === false && r.room.group) { skippedGroups++; continue; }
      rooms.push(r);
    }
    const wins = roomWindows(rooms, opts);
    for (const { room, list } of rooms) {
      const w = wins.get(room.id), win = w.win;
      roomInfo.push({ id: room.id, group: !!room.group, winSec: win / 1000, basis: w.basis, replies: w.n, meanSec: w.meanMs == null ? null : w.meanMs / 1000 });
      const end = room.endMs != null ? room.endMs : side.endMs;
      // 마지막 상대 메시지(✅는 그 답이 스레드를 닫은 마지막 Dori 메시지일 때만 붙인다)
      let lastOther = -1;
      for (let i = list.length - 1; i >= 0; i--) if (list[i].who !== 'me') { lastOther = i; break; }
      for (let i = 0; i < list.length; i++) {
        const m = list[i], n = list[i + 1];
        const inWin = n && n.ms - m.ms <= win;
        if (m.who !== 'me') {
          // 작가 자신이 답하기까지: 상대 메시지(연달아 보냈으면 마지막 것) → 작가의 다음 메시지
          if (inWin && n.who === 'me' && inPeriod(m.ms)) own.push({ sec: (n.ms - m.ms) / 1000, res: Math.max(m.res || 1, n.res || 1) });
          continue;
        }
        if (inWin && n.who === 'me') continue; // 작가가 이어서 또 말함 → 마지막 말만 사례로
        if (!inPeriod(m.ms)) continue;
        const res = Math.max(m.res || 1, (n && n.res) || 1);
        const base = {
          room: room.id, sentMs: m.ms, sentLen: m.len || 0, res, win: win / 1000,
          night: isNight(m.ms, opts.tzOffsetMin),
          eyes: !!m.eyes, eyesSec: m.eyesMs != null ? Math.max(0, (m.eyesMs - m.ms) / 1000) : null,
        };
        if (inWin) {
          const d = n.ms - m.ms;
          cases.push(Object.assign(base, {
            wait: d / 1000,
            // 기록 해상도 때문에 실제 간격은 (d - res, d + res) 안 어딘가다. 같은 칸이면 순서상 0 이상.
            lo: Math.max(0, d - (res > 1 ? res : 0)) / 1000,
            hi: (d + (res > 1 ? res : 0)) / 1000,
            replyLen: n.len || 0, replyKind: n.kind || 'text',
            done: !!(room.done && i + 1 === lastOther),
          }));
        } else if (end != null && m.ms + win <= end) {
          cases.push(Object.assign(base, { wait: null, lo: null, hi: null, replyLen: 0, replyKind: null, done: false }));
        } else {
          unknown++;
        }
      }
    }
    cases.sort((p, q) => p.sentMs - q.sentMs);
    return { cases, unknown, own, rooms: roomInfo, skippedGroups };
  }

  // 두 쪽을 같은 설정·같은 기간으로. days는 두 기록 중 늦게 끝난 쪽 끝에서 센다(두 쪽이 같은 달력 기간을 보게).
  function buildAll(ds, opts) {
    opts = Object.assign({}, opts);
    const endOf = (s) => {
      let e = s && s.endMs != null ? s.endMs : -Infinity;
      for (const r of (s && s.rooms) || []) if (r.endMs != null && r.endMs > e) e = r.endMs;
      for (const m of (s && s.msgs) || []) if (m.ms > e) e = m.ms;
      return e;
    };
    const end = Math.max(endOf(ds.a), endOf(ds.b));
    if (opts.days > 0 && Number.isFinite(end)) opts.fromMs = Math.max(opts.fromMs == null ? -Infinity : opts.fromMs, end - opts.days * DAY_MS);
    return { a: buildSide(ds.a, opts), b: buildSide(ds.b, opts), period: { fromMs: opts.fromMs == null ? null : opts.fromMs, toMs: opts.toMs == null ? null : opts.toMs, endMs: Number.isFinite(end) ? end : null } };
  }

  // 한쪽 요약(비교 화면·가져오기 보고·작품 요약이 같은 계산을 쓴다)
  function quantile(sorted, q) {
    if (!sorted.length) return null;
    return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  }
  function stats(built) {
    const waits = built.cases.filter((c) => c.wait != null).map((c) => c.wait).sort((p, q) => p - q);
    const none = built.cases.length - waits.length;
    const ownSecs = built.own.map((o) => o.sec).sort((p, q) => p - q);
    return {
      n: built.cases.length, replied: waits.length, none, unknown: built.unknown,
      noneRate: built.cases.length ? none / built.cases.length : null,
      median: quantile(waits, 0.5), p90: quantile(waits, 0.9),
      ownMedian: quantile(ownSecs, 0.5),
      rooms: built.rooms.length, skippedGroups: built.skippedGroups,
      winMin: built.rooms.length ? Math.min(...built.rooms.map((r) => r.winSec)) : null,
      winMax: built.rooms.length ? Math.max(...built.rooms.map((r) => r.winSec)) : null,
    };
  }

  // 관객에게 들려줄 한 번의 대기(초). 해상도가 거친 기록(분)은 실제 간격을 모르므로
  // 두 메시지의 칸 안 위치 u1, u2를 매번 새로 뽑는다(같은 칸이면 순서상 u2 ≥ u1).
  function sampleWait(c, rnd) {
    if (c.wait == null || !(c.res > 1)) return c.wait;
    const r = c.res / 1000;
    let u1 = rnd() * r, u2 = rnd() * r;
    if (c.wait === 0 && u2 < u1) { const t = u1; u1 = u2; u2 = t; }
    return Math.max(1, c.wait + u2 - u1);
  }

  function validate(ds) {
    const errs = [];
    if (!ds || ds.format !== 'uylg/1') errs.push('format이 uylg/1이 아님');
    for (const k of ['a', 'b']) {
      const s = ds && ds[k];
      if (!s || !Array.isArray(s.msgs)) { errs.push(k + '.msgs 없음'); continue; }
      s.msgs.forEach((m, i) => {
        if (!Number.isFinite(m.ms)) errs.push(k + '.msgs[' + i + '].ms');
        if (m.who !== 'me' && m.who !== 'other') errs.push(k + '.msgs[' + i + '].who');
        if (typeof m.room !== 'string') errs.push(k + '.msgs[' + i + '].room');
        if ('text' in m || 'content' in m || 'name' in m) errs.push(k + '.msgs[' + i + ']에 원문·이름 필드가 남아 있음');
      });
    }
    return errs;
  }

  return { buildSide, buildAll, stats, quantile, sampleWait, validate, isNight, localHour, DAY_MS };
});
