// design-kit.js — 세 작품 공통 캔버스 도구 v2 '대화 장부'(docs/design.md 3~8절). 세 레포 같은 파일. 의존성 없음, ES 모듈.
// 색·크기·시간은 모두 styles/theme.css에서 읽는다. 작품 코드는 여기 함수로 모양 문법(4절)을 그린다:
//   채움 = 겪었다 · 테두리 = 아직/놓쳤다 · 점선 테두리 = 없다 · 빗금 = 접혀 있다 · 잉크 2px = 지금 · 레드 = 여기(한 화면 한 곳).
// 모서리 0: 원·둥근 끝을 그리지 않는다. 손가락 자리도 정사각이다.

const COLOR_KEYS = [
  'ground', 'stage', 'bg', 'surface', 'surface-press', 'ink', 'ink-2', 'ink-3', 'mark-quiet', 'rule', 'rule-2', 'red', 'accent',
  'n100', 'n200', 'n300', 'n600', 'n700', 'n800', 'n900',
  'side-dori', 'side-human', 'side-dori-dim', 'side-human-dim', 'side-dori-wash', 'side-human-wash', 'side-dori-tint', 'side-human-tint',
];
const NUMBER_KEYS = [
  // 글자
  'fs-num-display', 'fs-num-hero', 'fs-num-readout', 'fs-num-label', 'fs-hint', 'fs-body', 'fs-label',
  'fw-body', 'fw-label', 'fw-bold', 'lh-num', 'lh-hint', 'lh-label', 'lh-body',
  // 간격·크기
  's1', 's2', 's3', 's4', 's6', 's8', 's12', 's16', 'margin', 'screen-w', 'screen-h', 'control-h', 'tap-min', 'touch-box', 'trace', 'trace-small',
  'trace-max', 'band-row', 'band-h', 'lane-h', 'lane-bar-h', 'fold-bar-h', 'bar-h', 'controls-h', 'hatch-gap', 'rule-w', 'rule-2-w', 'stroke',
  'stroke-live', 'marker-dot', 'marker-ring-gap', 'playhead-tri', 'icon-hand', 'progress-h', 'fingers-max',
  'preview-bar-h', 'meta-h', 'page-w', 'sheet-w', 'row-h', 'swatch-w', 'swatch-h', 'corner-admin',
  // 선 패턴
  'band-alpha', 'fade-alpha-min',
  // 모션
  't-press', 't-off', 't-trace', 't-release', 't-marker', 't-period', 't-unfold-space', 't-unfold-text', 't-unfold', 't-breath',
  'breath-min', 'breath-max', 'flash-min-gap', 'idle-reset', 'idle-warn', 't-admin-hold', 't-summary', 't-reach-hold', 't-label-flash',
  // 소리-화면
  'sync-audio-lead-max', 'sync-audio-lag-target', 'sync-audio-lag-max', 'marker-pair-window', 'tap-to-audio-max', 'tap-to-visual-max',
  'first-sound-max', 'latency-compensate-over', 'pan-side',
];
const LIST_KEYS = ['dash-none', 'dash-prev', 'dash-cut-idle', 'dash-side-human'];
const STRING_KEYS = ['font', 'font-num', 'font-sans', 'choice-period', 'choice-num', 'choice-split', 'side-order'];

/** '12px' → 12, '300ms' → 300, '90s' → 90000(ms), '0.5' → 0.5 */
export function parseValue(raw) {
  const s = String(raw).trim();
  const m = /^(-?[\d.]+)(px|ms|s|deg)?$/.exec(s);
  if (!m) return NaN;
  const n = parseFloat(m[1]);
  return m[2] === 's' ? n * 1000 : n;
}

let probe = null;
const colorCache = new Map();
/** 어떤 CSS 색이든 캔버스가 그리는 sRGB '#rrggbb'로(1×1 캔버스에 한 번 칠해 본다). */
export function resolveColor(css) {
  const key = String(css).trim();
  if (colorCache.has(key)) return colorCache.get(key);
  if (!probe) {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    probe = c.getContext('2d', { willReadFrequently: true });
  }
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = '#000'; // design-ok: 칠하기 전 초기값(읽지 않는다)
  probe.fillStyle = key;
  probe.fillRect(0, 0, 1, 1);
  const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
  const hex = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
  colorCache.set(key, hex);
  return hex;
}

/** theme.css 값을 한 객체로 만든다(순수 함수: get(k)가 '--k'의 값을 준다). 시험은 이것을 직접 부른다. */
export function themeFrom(get, color = (v) => v) {
  const c = {}, n = {}, dash = {}, s = {};
  for (const k of COLOR_KEYS) c[k] = color(get(k));
  for (const k of NUMBER_KEYS) n[k] = parseValue(get(k));
  for (const k of LIST_KEYS) dash[k] = get(k).split(/[\s,]+/).filter(Boolean).map(Number);
  for (const k of STRING_KEYS) s[k] = get(k).trim();
  const missing = [...NUMBER_KEYS.filter((k) => Number.isNaN(n[k])), ...STRING_KEYS.filter((k) => !s[k]), ...COLOR_KEYS.filter((k) => !c[k])];
  const sideOf = (who) => ({ main: c[`side-${who}`], dim: c[`side-${who}-dim`], wash: c[`side-${who}-wash`], tint: c[`side-${who}-tint`] });
  return {
    color: c, n, dash, s, missing,
    side: { dori: sideOf('dori'), human: sideOf('human') },
    // 주인이 고른 A/B(design.md 16절). 세 작품 같은 값 — theme.css 5절에서만 바꾼다.
    choice: { period: s['choice-period'], num: s['choice-num'], split: s['choice-split'] },
    // 캔버스 글꼴: 숫자는 Archivo, 한글은 같은 스택의 Pretendard로 넘어간다.
    font: (size = n['fs-label'], weight = n['fw-label'], num = false) => `${weight} ${size}px ${num ? s['font-num'] : s['font-sans']}`,
    order: s['side-order'] === 'human-first' ? ['human', 'dori'] : ['dori', 'human'],
    pan: { dori: -n['pan-side'], human: n['pan-side'] },
  };
}

/** 브라우저에서 theme.css를 읽는다. 없는 토큰은 경고한다. */
export function readTheme(root = document.documentElement) {
  const cs = getComputedStyle(root);
  colorCache.clear();
  const t = themeFrom((k) => cs.getPropertyValue('--' + k).trim(), resolveColor);
  if (t.missing.length) console.warn('theme.css에 없는 토큰:', t.missing.join(', '));
  return t;
}

/** 번들 글꼴을 받은 뒤 resolve. 캔버스 글자는 이 뒤에 그린다(5절). 없어도 3초 뒤 넘어간다. */
export function fontsReady(timeoutMs = 3000) {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve(false);
  const wants = ['500 14px "Pretendard"', '600 14px "Pretendard"', '700 24px "Pretendard"', '600 14px "Archivo"', '700 56px "Archivo"'];
  const load = Promise.all(wants.map((f) => document.fonts.load(f, '가0'))).then(() => document.fonts.ready).then(() => true);
  const timer = new Promise((res) => setTimeout(() => res(false), timeoutMs));
  return Promise.race([load, timer]).catch(() => false);
}

const rmQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
/** 동작 줄이기(7절): 맥동 멈춤(0.8 고정), 뗌·펼침은 단계 변화. 재생 위치·숫자 같은 정보 움직임과 레드 채움은 남긴다. */
export const reducedMotion = () => !!(rmQuery && rmQuery.matches);

/** 대기 맥동(7절): 주기 --t-breath, 불투명도 0.5 ↔ 0.8, 선형 왕복. 두 쪽 같은 박자(같은 t0). */
export function breathAlpha(theme, tMs, t0 = 0) {
  const lo = theme.n['breath-min'], hi = theme.n['breath-max'], T = theme.n['t-breath'];
  if (reducedMotion()) return hi;
  const p = ((((tMs - t0) % T) + T) % T) / T;
  return lo + (hi - lo) * (p < 0.5 ? p * 2 : 2 - p * 2);
}

/** 흔적·버튼에만 쓰는 이징 cubic-bezier(0.2, 0, 0, 1). 데이터 움직임은 선형. */
export function easeOut(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const x1 = 0.2, y1 = 0, x2 = 0, y2 = 1;
  const bx = (u) => 3 * x1 * u * (1 - u) ** 2 + 3 * x2 * u * u * (1 - u) + u ** 3;
  const by = (u) => 3 * y1 * u * (1 - u) ** 2 + 3 * y2 * u * u * (1 - u) + u ** 3;
  let lo = 0, hi = 1, u = t;
  for (let i = 0; i < 24; i++) { u = (lo + hi) / 2; if (bx(u) < t) lo = u; else hi = u; }
  return by(u);
}

/** 큰 숫자 크기(축 2): A안 가로 120 / 세로 화면은 56. B안이면 늘 56. */
export function bigNumberSize(theme, { portrait = false } = {}) {
  return theme.choice.num === 'display' && !portrait ? theme.n['fs-num-display'] : theme.n['fs-num-hero'];
}

/** 축 3 B: 사람 쪽 '테두리' 상태의 획 = 점선 8 4. A안이거나 Dori 쪽이면 실선([]). */
export function outlineDash(theme, side) {
  return theme.choice.split === 'stroke' && side === 'human' ? theme.dash['dash-side-human'] : [];
}

/** 레드 한 곳(3.4): 한 화면의 레드 주인은 하나다. take(key)는 앞의 주인을 밀어낸다(나중 것이 가져간다). */
export class Period {
  constructor() { this.key = null; }
  take(key) { this.key = key; }
  drop(key) { if (key === undefined || this.key === key) this.key = null; }
  has(key) { return this.key != null && this.key === key; }
  get any() { return this.key != null; }
}

// ---------- 4절 모양 문법 ----------
// shape: 'fill'(겪었다) | 'outline'(아직·놓쳤다) | 'dotted'(없다) | 'hatch'(접혀 있다).
// color: 잉크(theme.color.ink) → 지난 것 n800(theme.color['ink-2']) → 이전 관객 n600(theme.color['mark-quiet']).
// side: 'dori' | 'human' — 축 3 B의 사람 쪽 테두리 점선을 위해서만 쓴다(색은 바꾸지 않는다).

/** 직사각 표지(막대·흔적). 테두리는 선 안쪽에 그려 길이가 데이터와 같다. 테두리 안쪽은 inner(기본 그라운드)로 채운다 — 통로·빗금 위에서도. */
export function drawBar(ctx, theme, shape, x, y, w, h, { color = theme.color.ink, alpha = 1, side = null, inner = theme.color.ground } = {}) {
  if (w <= 0 || h <= 0) return;
  // 축 3 B에서 '없다'는 점선(2 6) 대신 빗금 + 그 쪽의 테두리(Dori 실선 · 사람 점선 8 4) — 사람 쪽 점선과 겹치지 않게(design.md 4절)
  if (shape === 'dotted' && theme.choice.split === 'stroke') {
    ctx.save(); ctx.globalAlpha *= alpha;
    hatchRect(ctx, theme, x, y, w, h, { border: false });
    strokeIn(ctx, theme, x, y, w, h, color, outlineDash(theme, side));
    ctx.restore();
    return;
  }
  ctx.save();
  ctx.globalAlpha *= alpha;
  if (shape === 'fill') {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  } else if (shape === 'hatch') {
    hatchRect(ctx, theme, x, y, w, h);
  } else {
    if (inner) { ctx.fillStyle = inner; ctx.fillRect(x, y, w, h); }
    strokeIn(ctx, theme, x, y, w, h, color, shape === 'dotted' ? theme.dash['dash-none'] : outlineDash(theme, side));
  }
  ctx.restore();
}
function strokeIn(ctx, theme, x, y, w, h, color, dash) {
  const lw = theme.n.stroke, i = lw / 2;
  ctx.save();
  ctx.lineWidth = lw;
  ctx.strokeStyle = color;
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
  ctx.setLineDash(dash || []);
  ctx.strokeRect(x + i, y + i, Math.max(0, w - lw), Math.max(0, h - lw));
  ctx.restore();
}

/** 정사각 표지(흔적 48·32, 손가락 자리 96): 가운데 (cx, cy), 한 변 size. 옵션은 drawBar와 같다. */
export function drawSquare(ctx, theme, shape, cx, cy, size, opts = {}) {
  drawBar(ctx, theme, shape, cx - size / 2, cy - size / 2, size, size, opts);
}

/** 빗금(접혀 있다): n600 1px, 45°, 간격 8px + 1px n600 테두리. */
export function hatchRect(ctx, theme, x, y, w, h, { border = true } = {}) {
  if (w <= 0 || h <= 0) return;
  const step = theme.n['hatch-gap'] * Math.SQRT2;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.strokeStyle = theme.color['mark-quiet'];
  ctx.lineWidth = theme.n['rule-w'];
  ctx.beginPath();
  // 45°: 왼쪽 아래 → 오른쪽 위. 화면 좌표에 고정(무늬가 막대를 따라 흐르지 않는다)
  const start = Math.floor((x - h) / step) * step;
  for (let d = start; d < x + w + h; d += step) { ctx.moveTo(d, y + h); ctx.lineTo(d + h, y); }
  ctx.stroke();
  ctx.restore();
  if (border) {
    ctx.save();
    ctx.strokeStyle = theme.color['mark-quiet'];
    ctx.lineWidth = theme.n['rule-w'];
    ctx.strokeRect(x + 0.5, y + 0.5, Math.max(0, w - 1), Math.max(0, h - 1));
    ctx.restore();
  }
}

/** 손가락 자리(10절): 96px 정사각, 손가락 중심. state: 'wait'(잉크 2px 테두리, 맥동 alpha) · 'red'(레드 채움 — 그 화면의 레드 주인일 때만) · 'fill'(잉크 채움). 자라지 않는다. */
export function drawTouchBox(ctx, theme, cx, cy, { state = 'wait', alpha = 1 } = {}) {
  const s = theme.n['touch-box'];
  if (state === 'red') drawSquare(ctx, theme, 'fill', cx, cy, s, { color: theme.color.red, alpha });
  else if (state === 'fill') drawSquare(ctx, theme, 'fill', cx, cy, s, { color: theme.color.ink, alpha });
  else drawSquare(ctx, theme, 'outline', cx, cy, s, { color: theme.color.ink, alpha, inner: null });
}

/** 표지(4절): 👀 = 정사각 위쪽 가장자리 중앙 위의 6px 잉크 정사각 / ✅ = 정사각을 바깥 8px에서 한 번 감싸는 2px 잉크 테두리. 250ms 한 번(progress 0→1). */
export function drawMarker(ctx, theme, kind, cx, cy, size, progress = 0) {
  const a = reducedMotion() ? 1 : 1 - Math.min(1, Math.max(0, progress));
  if (a <= 0) return;
  const half = size / 2;
  if (kind === 'eyes') {
    const d = theme.n['marker-dot'];
    drawBar(ctx, theme, 'fill', cx - d / 2, cy - half - theme.n.s1 - d, d, d, { alpha: a });
  } else {
    const g = theme.n['marker-ring-gap'];
    drawBar(ctx, theme, 'outline', cx - half - g, cy - half - g, size + 2 * g, size + 2 * g, { alpha: a, inner: null });
  }
}

/** 선 하나(2px, 끝 butt). color 기본 잉크, dash 기본 실선. 지금 선·축선·쉬는 잘림 선·이전 관객 선은 이것으로. */
export function drawLine(ctx, theme, x1, y1, x2, y2, { color = theme.color.ink, dash = [], width = theme.n.stroke, alpha = 1 } = {}) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'butt';
  ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}
/** 레드 마침표 선(2px). 그 화면의 레드 주인일 때만 부른다(Period). 옆에 잉크 라벨(drawLabel mask)을 둔다. */
export const drawPeriodLine = (ctx, theme, x1, y1, x2, y2) => drawLine(ctx, theme, x1, y1, x2, y2, { color: theme.color.red });
/** 쉬는 잘림 선(축 1 B, 잉크 점선 12 6). */
export const drawCutIdle = (ctx, theme, x1, y1, x2, y2) => drawLine(ctx, theme, x1, y1, x2, y2, { dash: theme.dash['dash-cut-idle'] });
/** 이전 관객이 들은 데까지(n600 점선 8 4, 막대 구간만). */
export const drawPrevLine = (ctx, theme, x1, y1, x2, y2) => drawLine(ctx, theme, x1, y1, x2, y2, { color: theme.color['mark-quiet'], dash: theme.dash['dash-prev'] });

/** 재생 위치(10절): 잉크 2px + 양 끝 6px 삼각형. 가로(y = at, a1..a2) 또는 세로(vertical: x = at, a1..a2). 이징 없음. 레드 선보다 위에 그린다. */
export function drawPlayhead(ctx, theme, a1, a2, at, { vertical = false } = {}) {
  const t = theme.n['playhead-tri'];
  if (vertical) drawLine(ctx, theme, at, a1, at, a2, { width: theme.n['stroke-live'] });
  else drawLine(ctx, theme, a1, at, a2, at, { width: theme.n['stroke-live'] });
  ctx.save();
  ctx.fillStyle = theme.color.ink;
  if (vertical) { tri(ctx, at, a1, t, 'down'); tri(ctx, at, a2, t, 'up'); }
  else { tri(ctx, a1, at, t, 'right'); tri(ctx, a2, at, t, 'left'); }
  ctx.restore();
}
function tri(ctx, x, y, s, dir) {
  ctx.beginPath();
  if (dir === 'right') { ctx.moveTo(x - s, y - s); ctx.lineTo(x, y); ctx.lineTo(x - s, y + s); }
  if (dir === 'left') { ctx.moveTo(x + s, y - s); ctx.lineTo(x, y); ctx.lineTo(x + s, y + s); }
  if (dir === 'down') { ctx.moveTo(x - s, y - s); ctx.lineTo(x, y); ctx.lineTo(x + s, y - s); }
  if (dir === 'up') { ctx.moveTo(x - s, y + s); ctx.lineTo(x, y); ctx.lineTo(x + s, y + s); }
  ctx.closePath();
  ctx.fill();
}

/** 캔버스 글(5절): 14px·500 이상. mask면 글 뒤를 그라운드로 가린다(좌우 8, 위아래 4) — 선·막대 위 라벨. 그린 폭을 돌려준다. */
export function drawLabel(ctx, theme, text, x, y, { color = theme.color.ink, size, weight, num = false, align = 'left', baseline = 'alphabetic', mask = false } = {}) {
  const fs = Math.max(size ?? theme.n['fs-label'], theme.n['fs-label']);
  const fw = Math.max(weight ?? theme.n['fw-label'], theme.n['fw-body']);
  ctx.save();
  ctx.font = theme.font(fs, fw, num);
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  const w = ctx.measureText(text).width;
  if (mask) {
    const px = theme.n.s2, py = theme.n.s1;
    const left = align === 'center' ? x - w / 2 : align === 'right' || align === 'end' ? x - w : x;
    const top = baseline === 'middle' ? y - fs * 0.7 : baseline === 'top' ? y - fs * 0.2 : y - fs * 1.1;
    ctx.fillStyle = theme.color.ground;
    ctx.fillRect(left - px, top - py, w + 2 * px, fs * 1.4 + 2 * py);
  }
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
  return w;
}

/** 큰 숫자를 쪼갠다: 숫자·기호 런과 한글 단위 런. '1분 31초' → [{t:'1',num},{t:'분',unit},{t:'31',num},{t:'초',unit}] (단위 앞뒤 공백은 버린다). */
export function numberRuns(text) {
  const runs = [];
  for (const m of String(text).matchAll(/([0-9]+|[^\s0-9가-힣]+)|([가-힣]+)|(\s+)/g)) {
    if (m[1]) runs.push({ t: m[1], kind: 'num' });
    else if (m[2]) runs.push({ t: m[2], kind: 'unit' });
    else runs.push({ t: ' ', kind: 'space' });
  }
  // 단위 옆 공백은 단위 여백(0.08em·0.18em)이 맡는다
  return runs.filter((r, i, a) => r.kind !== 'space' || ((a[i - 1]?.kind !== 'unit') && (a[i + 1]?.kind !== 'unit')));
}

/** 숫자 칸 배치(5.1): 숫자는 한 글자씩 0.6em 칸(캔버스에 tnum이 없다), 기호는 제 폭, 한글 단위는 unitScale(큰 숫자 0.4, 14px 라벨 1) Pretendard 700.
 *  measure(text, font) → 폭. 돌려주는 값: { width, items: [{ t, x, font }] } (x는 왼쪽 기준). 순수 함수 — 시험한다. */
export function layoutNumber(theme, text, size, { weight = theme.n['fw-bold'], unitScale = size >= theme.n['fs-hint'] ? 0.4 : 1, measure } = {}) {
  const numFont = `${weight} ${size}px ${theme.s['font-num']}`;
  const us = size * unitScale;
  const unitFont = `${unitScale < 1 ? theme.n['fw-bold'] : weight} ${us}px ${theme.s['font-sans']}`;
  const cell = size * 0.6;
  const items = [];
  let x = 0;
  for (const r of numberRuns(text)) {
    if (r.kind === 'num' && /^[0-9]+$/.test(r.t)) {
      for (const ch of r.t) { const w = measure(ch, numFont); items.push({ t: ch, x: x + (cell - w) / 2, font: numFont }); x += cell; }
    } else if (r.kind === 'unit') {
      const ml = unitScale < 1 ? us * 0.08 : 0, mr = unitScale < 1 ? us * 0.18 : 0;
      x += ml; items.push({ t: r.t, x, font: unitFont }); x += measure(r.t, unitFont) + mr;
    } else {
      items.push({ t: r.t, x, font: numFont }); x += measure(r.t, numFont);
    }
  }
  return { width: x, items };
}

/** 큰 숫자·시간 라벨을 캔버스에 그린다(Archivo 숫자 칸 + 한글 단위). 자릿수가 늘면 왼쪽 정렬로 오른쪽으로만 자란다. 그린 폭을 돌려준다. */
export function drawNumber(ctx, theme, text, x, y, { size = theme.n['fs-num-hero'], weight, color = theme.color.ink, align = 'left', baseline = 'alphabetic', unitScale, mask = false, alpha = 1 } = {}) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  const measure = (t, f) => { ctx.font = f; return ctx.measureText(t).width; };
  const L = layoutNumber(theme, text, Math.max(size, theme.n['fs-num-label']), { weight: weight ?? theme.n['fw-bold'], unitScale, measure });
  const left = align === 'center' ? x - L.width / 2 : align === 'right' ? x - L.width : x;
  ctx.textBaseline = baseline;
  ctx.textAlign = 'left';
  if (mask) {
    const top = baseline === 'top' ? y : baseline === 'middle' ? y - size * 0.6 : y - size;
    ctx.fillStyle = theme.color.ground;
    ctx.fillRect(left - theme.n.s2, top - theme.n.s1, L.width + 2 * theme.n.s2, size * 1.2 + 2 * theme.n.s1);
  }
  ctx.fillStyle = color;
  for (const it of L.items) { ctx.font = it.font; ctx.fillText(it.t, left + it.x, y); }
  ctx.restore();
  return L.width;
}

/** 캔버스 글 어절 단위 줄바꿈(5절). ctx.font를 먼저 맞춘 뒤 부른다. */
export function wrapWords(ctx, text, maxWidth) {
  const lines = [];
  let line = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const next = line ? line + ' ' + word : word;
    if (line && ctx.measureText(next).width > maxWidth) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** 로그 축(분포 띠 5초~24시간 등): 값 → 0..1 */
export function logPos(v, min, max) {
  const c = Math.min(max, Math.max(min, v));
  return (Math.log(c) - Math.log(min)) / (Math.log(max) - Math.log(min));
}

/** 흐린 가장자리(4절): 분포 띠는 오프스크린에 그린 뒤 globalAlpha = --band-alpha(0.6)로 한 번에 합성한다.
 *  그래서 기록 한 건의 오프스크린 불투명도 = 1/폭배수, 합성 후 0.6/n. 하한은 합성 후 --fade-alpha-min(0.12) → 오프스크린 0.12/0.6.
 *  겹친 기록은 오프스크린에서 1까지만 쌓이므로 한 x 열의 합성 불투명도가 0.6을 넘지 않는다. */
export function blurAlpha(theme, widthRatio) {
  return Math.max(theme.n['fade-alpha-min'] / theme.n['band-alpha'], 1 / Math.max(1, widthRatio));
}

// ---------- 흔적 세 단계(4절, P7) ----------
// stage: 'latest'(잉크 48, 라벨 한 줄) | 'mine'(n800 32) | 'previous'(n600 32). 상한 --trace-max, 넘으면 오래된 것부터 --t-trace에 걸쳐 사라진다.
// 초기화 때 지우지 않고 'previous'로 넘긴다.
export class TraceQueue {
  constructor(theme) { this.theme = theme; this.items = []; }
  /** item: { side: 'dori'|'human', shape: 'fill'|'outline'|'dotted', x, y, label?, ... } */
  add(item, now) {
    for (const t of this.items) if (t.stage === 'latest' && t.side === item.side) t.stage = 'mine';
    this.items.push({ ...item, stage: 'latest', born: now, dying: null });
    const max = this.theme.n['trace-max'];
    const alive = this.items.filter((t) => t.dying == null);
    for (let i = 0; i < alive.length - max; i++) alive[i].dying = now;
  }
  passToNextVisitor() { for (const t of this.items) t.stage = 'previous'; }
  /** 사라지기를 마친 것을 걷어 내고 그릴 목록: [{...item, alpha, appear}] */
  visible(now) {
    const fade = this.theme.n['t-trace'];
    this.items = this.items.filter((t) => t.dying == null || now - t.dying < fade);
    return this.items.map((t) => {
      const appear = fade > 0 ? Math.min(1, (now - t.born) / fade) : 1;
      const alpha = t.dying == null ? 1 : fade > 0 ? 1 - (now - t.dying) / fade : 0;
      return { ...t, appear: easeOut(appear), alpha: Math.max(0, alpha) };
    });
  }
  /** 흔적 한 개의 색·한 변(단계 표). */
  look(t) {
    const th = this.theme;
    if (t.stage === 'previous') return { color: th.color['mark-quiet'], size: th.n['trace-small'] };
    if (t.stage === 'mine') return { color: th.side[t.side].dim, size: th.n['trace-small'] };
    return { color: th.side[t.side].main, size: th.n.trace };
  }
  clear() { this.items = []; }
}

/** 같은 자리 깜박임 1초 3번 이하(7절): key마다 마지막으로 켠 시각을 기억하고 --flash-min-gap 안이면 거절한다. */
export class FlashGate {
  constructor(theme) { this.gap = theme.n['flash-min-gap']; this.last = new Map(); }
  allow(key, now) {
    const prev = this.last.get(key);
    if (prev != null && now - prev < this.gap) return false;
    this.last.set(key, now);
    return true;
  }
}

// ---------- 11절 숫자 표기 ----------
/** 남은 시간 m:ss — 1:17 */
export function formatMSS(sec) {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
/** 길이 — 5초 · 3분 19초 · 20시간 28분 · 2일 3시간 (큰 두 단위) */
export function formatDuration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const parts = d ? [[d, '일'], [h, '시간']] : h ? [[h, '시간'], [m, '분']] : m ? [[m, '분'], [r, '초']] : [[r, '초']];
  return parts.filter(([v], i) => i === 0 || v > 0).map(([v, u]) => `${v}${u}`).join(' ');
}
/** 접힌 길이 — +2분 · +20시간 28분 */
export const formatFolded = (ms) => '+' + formatDuration(ms);

// ---------- 8절 소리-화면 ----------
/** 시작할 때 출력 지연을 로그로 남기고, --latency-compensate-over를 넘는 만큼(ms) 돌려준다. 화면 사건 표시를 그만큼 늦춘다. */
export function audioLatency(audioCtx, theme) {
  const out = (audioCtx.outputLatency || 0) + (audioCtx.baseLatency || 0);
  const ms = Math.round(out * 1000);
  console.info(`[design] 오디오 출력 지연 ${ms}ms (outputLatency + baseLatency)`);
  return { ms, visualDelayMs: Math.max(0, ms - theme.n['latency-compensate-over']) };
}
