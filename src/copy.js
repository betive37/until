// 떠날 때의 요약 줄과 시간 표기(docs/design-addendum.md 4.2, docs/wall-text.md).
// 쪽마다 한 줄, 합쇼체로 관객이 한 일을 적는다. 관객을 탓하지 않는다: 끝을 모르는 기다림에서 버티다 놓는 것은 합리적일 수 있다
// (McGuire & Kable 2013). 그래서 "당신은 겨우 ○초"가 아니라 "놓은 시점보다 늦게 왔거나 오지 않은 답이 기록에 얼마나 있었는지"를 말한다.
// 작가의 중앙값·무응답 비율은 분포 띠가 보여 주고, 해석 문장은 벽글로 보낸다(화면 위 글은 한 줄씩, design.md 5절).
// 사례가 적으면(minCasesForPercent 미만) %가 아니라 'n건 중 k건'으로 말한다(작은 수의 %는 과장된다).
// 브라우저(window.UYLG.copy)와 Node(require) 모두에서 쓴다.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.UYLG = root.UYLG || {}).copy = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 초 → '3분 20초', '약 3분', '2시간 5분', '1일 3시간'(design.md 11절 길이 표기). null은 '후속 응답 없음'
  function fmt(sec, approx) {
    if (sec == null) return '후속 응답 없음';
    const pre = approx ? '약 ' : '';
    const r = Math.round(sec);
    if (r < 60) return pre + r + '초';
    if (r < 3600) { const m = Math.floor(r / 60), s = r % 60; return pre + m + '분' + (s && !approx ? ' ' + s + '초' : ''); }
    const mins = Math.round(r / 60);
    if (mins < 48 * 60) return pre + Math.floor(mins / 60) + '시간' + (mins % 60 ? ' ' + (mins % 60) + '분' : '');
    const hours = Math.round(mins / 60);
    return pre + Math.floor(hours / 24) + '일' + (hours % 24 ? ' ' + (hours % 24) + '시간' : '');
  }
  const median = (xs) => { if (!xs.length) return null; const s = xs.slice().sort((p, q) => p - q); return s[s.length >> 1]; };

  // k/n을 사례 수에 맞게: 많으면 '41%', 적으면 '17건 중 7건'
  function share(k, n, minN) {
    if (!n) return '기록 없음';
    if (n < minN) return n + '건 중 ' + k + '건';
    return Math.round((k / n) * 100) + '%';
  }

  // P: { a: 사례[], b: 사례[] }, viewer: [{ side, real, arrived }], opts: { minCasesForPercent }
  // → { a: 줄 | null, b: 줄 | null }. 그 쪽을 누르지 않았으면 null(줄 없음).
  //   놓은 적 있음: '원래 시간 3분 19초에서 놓았습니다 · 그보다 늦게 왔거나 오지 않은 답 41%'
  //   모두 답이 올 때까지: '답이 올 때까지 기다렸습니다'
  function summary(P, viewer, opts) {
    const minN = opts && opts.minCasesForPercent != null ? opts.minCasesForPercent : 20;
    const out = {};
    for (const side of ['a', 'b']) {
      const all = viewer.filter((v) => v.side === side);
      const held = all.filter((v) => !v.arrived).map((v) => v.real);
      if (!all.length) { out[side] = null; continue; }
      if (!held.length) { out[side] = '답이 올 때까지 기다렸습니다'; continue; }
      const t = median(held);
      const later = P[side].filter((c) => c.wait == null || c.wait > t).length;
      out[side] = '원래 시간 ' + fmt(t) + '에서 놓았습니다 · 그보다 늦게 왔거나 오지 않은 답 ' + share(later, P[side].length, minN);
    }
    return out;
  }

  return { summary, fmt, median, share };
});
