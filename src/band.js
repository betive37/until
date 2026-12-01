// 분포 띠(design.md 4·14.1절) — 작품 화면(src/app.js)과 설정 비교(src/compare.js)가 같이 쓴다.
// 두 줄 같은 높이(--band-row 40, 사이 16), 로그 축 5초~24시간. 기록 한 건 = 잉크 2px(--stroke).
// 띠는 오프스크린에 불투명도 1로 그린 뒤 globalAlpha = --band-alpha(0.6)로 한 번에 합성한다(design-kit blurAlpha 주석):
// 그래서 기록 한 건은 0.6, 겹친 열도 오프스크린에서 1까지만 쌓여 한 x 열의 합성 불투명도가 0.6을 넘지 않는다(4절 합성 상한).
// 분 단위 기록(카카오톡 txt)은 흐린 가장자리: 가능 구간 X(lo)~X(hi)에 기록 값 X(wait)이 정점인 삼각 프로파일로 잉크를 펼친다
// (한 건의 잉크 = markW·markA로 Dori 막대와 같다, P1). 그 줄을 1px 열마다 A = 1 − Π(1 − 열 잉크)로 합성하고,
// 잉크가 있는 열은 오프스크린 불투명도 max(A, --fade-alpha-min / --band-alpha)로 칠한다 → 합성 후 하한 0.12.
// 초 단위 기록(Mac CSV)·Dori는 가능 구간이 막대 폭보다 좁아 그냥 막대다. 그러데이션이 아니라 평탄한 1px 열의 알파다(그라디언트 금지의 유일한 예외 — 데이터).
import { drawLabel, drawLine, logPos } from '../shared/design-kit.js';

export const DAY = 86400;
export const TICKS = [[5, '5초'], [30, '30초'], [60, '1분'], [300, '5분'], [1800, '30분'], [3600, '1시간'], [6 * 3600, '6시간'], [DAY, '24시간']];
export const TICKS_NARROW = TICKS.filter(([s]) => [5, 60, 300, 3600, DAY].includes(s)); // 좁은 띠(설정 비교 카드): 6시간·24시간이 맞닿지 않게
const NAME = { dori: 'Dori', human: '사람' };

/** 기록 → 띠 위의 잉크 조각(x·w는 띠 안 px). 막대 { x, w, a }: 폭 w 전체에 불투명도 a.
 *  분 단위 기록은 가능 구간이 markW보다 넓으면 삼각 조각 { x, w, peak, h, fade }: X(lo)·X(hi)에서 0, X(wait)에서 정점 h.
 *  두 분 단위 시각의 차는 실제 간격이 기록 값에서 멀어질수록 드물다(두 균등 오차의 차 = 삼각 밀도) → 가운데가 진하고 가장자리가 흐리다.
 *  넓이 h·w/2 = markW·markA라서 한 건의 잉크는 Dori 막대 한 건과 같다(하한 없음). */
export function bandSpans(cases, width, { markW, markA, min = TICKS[0][0] }) {
  const X = (s) => logPos(s, min, DAY) * width;
  const out = [];
  for (const c of cases) {
    if (c.wait == null) continue;
    if (c.hi > c.lo) {
      const xa = X(Math.max(min, c.lo)), w = X(c.hi) - xa;
      if (w > markW) {
        const peak = Math.min(xa + w, Math.max(xa, X(Math.max(min, c.wait))));
        out.push({ x: xa, w, peak, h: (2 * markW * markA) / w, fade: true });
        continue;
      }
    }
    out.push({ x: X(c.wait) - markW / 2, w: markW, a: markA, fade: false });
  }
  return out;
}

// 조각의 잉크를 [p, q]에서 적분(막대 = 평탄, 삼각 = 정점 peak의 조각별 일차식)
function inkBetween(s, p, q) {
  const lo = Math.max(p, s.x), hi = Math.min(q, s.x + s.w);
  if (hi <= lo) return 0;
  if (!s.fade) return s.a * (hi - lo);
  const a = s.x, b = s.x + s.w, m = s.peak, h = s.h;
  const F = (x) => { // 누적 넓이
    if (x <= m) return m > a ? (h * (x - a) ** 2) / (2 * (m - a)) : 0;
    const left = (h * (m - a)) / 2, d = x - m;
    return left + (b > m ? h * (d - (d * d) / (2 * (b - m))) : 0);
  };
  return F(hi) - F(lo);
}

/** 조각들을 1px 열마다 합성: A[i] = 1 − Π(1 − 그 조각이 열 [i, i+1)에 남긴 잉크) */
export function columnAlpha(spans, width) {
  const n = Math.max(0, Math.ceil(width));
  const T = new Float64Array(n).fill(1);
  for (const s of spans) {
    const x0 = Math.max(0, s.x), x1 = Math.min(n, s.x + s.w);
    for (let i = Math.floor(x0); i < x1; i++) {
      const ink = inkBetween(s, i, i + 1);
      if (ink > 0) T[i] *= 1 - Math.min(1, ink);
    }
  }
  return T.map((t) => 1 - t);
}

const fadeCache = new WeakMap(); // cases 배열 → { key, A } (매 프레임 다시 합성하지 않게)
function fadeColumns(cases, width, opt) {
  const key = width + ':' + opt.markW + ':' + opt.markA;
  const hit = fadeCache.get(cases);
  if (hit && hit.key === key) return hit.A;
  const A = columnAlpha(bandSpans(cases, width, opt).filter((s) => s.fade), width);
  fadeCache.set(cases, { key, A });
  return A;
}

let scratch = null; // 오프스크린(띠 합성용) — 매 프레임 같은 캔버스를 다시 쓴다
function offscreen(w, h) {
  if (!scratch) scratch = document.createElement('canvas');
  if (scratch.width !== w || scratch.height !== h) { scratch.width = w; scratch.height = h; }
  const c = scratch.getContext('2d');
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, w, h);
  return c;
}

/** o: { x0, x1, top, labelX, rows: [{ key: 'dori'|'human', cases, heard?: [초], marks?: [초] }], ticks?, legend? }
 *  top = 첫 줄 위. 줄 40 · 사이 16 · 축(1px n600, 눈금 8) · 숫자 14 n700(축 +10) · 범례 14 n700(축 +32).
 *  heard = 이번 관객이 들어 본 사례(잉크 2px, 합성 뒤 불투명도 1), marks = 당신이 버틴 시간(잉크 ▼ 8px + 2px 세로선, 줄 높이 전체).
 *  돌려주는 값: 범례 아래 y */
export function drawBand(g, T, o) {
  const N = T.n, rowH = N['band-row'], gap = N.s4, markW = N.stroke;
  const ticks = o.ticks || TICKS;
  const width = o.x1 - o.x0;
  const X = (s) => o.x0 + logPos(s, ticks[0][0], DAY) * width;
  const rowY = (i) => o.top + i * (rowH + gap);
  const rowsH = o.rows.length * rowH + (o.rows.length - 1) * gap;
  // ① 기록: 오프스크린에 불투명도 1(흐린 가장자리는 열 알파) → --band-alpha로 합성
  const dpr = g.getTransform().a || 1;
  const ow = Math.max(1, Math.ceil(width * dpr)), oh = Math.max(1, Math.ceil(rowsH * dpr));
  const c = offscreen(ow, oh);
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.fillStyle = T.color.ink;
  const floor = N['fade-alpha-min'] / N['band-alpha'];
  o.rows.forEach((row, i) => {
    const y = rowY(i) - o.top;
    for (const s of bandSpans(row.cases, width, { markW, markA: 1, min: ticks[0][0] })) {
      if (s.fade) continue;
      c.globalAlpha = s.a; c.fillRect(s.x, y, s.w, rowH);
    }
    const A = fadeColumns(row.cases, width, { markW, markA: 1, min: ticks[0][0] });
    for (let k = 0; k < A.length; k++) {
      if (A[k] <= 0) continue;
      c.globalAlpha = Math.max(A[k], floor);
      c.fillRect(k, y, 1, rowH);
    }
  });
  g.save();
  g.globalAlpha = N['band-alpha'];
  g.drawImage(scratch, 0, 0, ow, oh, o.x0, o.top, ow / dpr, oh / dpr);
  g.restore();
  // ② 줄 라벨, 들어 본 사례, 당신이 버틴 시간(잉크, 불투명도 1 — 레드 아님)
  o.rows.forEach((row, i) => {
    const y = rowY(i);
    drawLabel(g, T, NAME[row.key], o.labelX, y + rowH / 2, { weight: N['fw-bold'], baseline: 'middle' });
    g.fillStyle = T.color.ink;
    for (const s of row.heard || []) g.fillRect(X(s) - markW / 2, y, markW, rowH);
    for (const s of row.marks || []) {
      const x = X(s), t = N['s2'] / 2;
      g.beginPath(); g.moveTo(x - t, y - N.s2); g.lineTo(x + t, y - N.s2); g.lineTo(x, y); g.closePath(); g.fill();
      g.fillRect(x - N.stroke / 2, y, N.stroke, rowH);
    }
  });
  // ③ 축: 1px n600, 눈금 1×8 n600, 숫자 14 n700 눈금 아래 10(첫·끝은 안쪽 정렬)
  const axisY = o.top + rowsH + gap;
  drawLine(g, T, o.x0, axisY + 0.5, o.x1, axisY + 0.5, { color: T.color['mark-quiet'], width: N['rule-w'] });
  ticks.forEach(([s, label], i) => {
    const x = Math.round(X(s)) - (i === ticks.length - 1 ? 1 : 0);
    g.fillStyle = T.color['mark-quiet'];
    g.fillRect(x, axisY, N['rule-w'], N.s2);
    drawLabel(g, T, label, x, axisY + 10, { color: T.color['ink-3'], num: true, baseline: 'top', align: i === 0 ? 'left' : i === ticks.length - 1 ? 'right' : 'center' });
  });
  if (!o.legend) return axisY + N.s8;
  drawLabel(g, T, o.legend, o.x0, axisY + N.s8, { color: T.color['ink-3'], baseline: 'top' });
  return axisY + N.s8 + N['fs-label'] * N['lh-label'];
}
