// 「놓기 전까지」 본체(ES 모듈). 디자인 규칙은 docs/design.md(v2 '대화 장부') 14.1절·docs/design-addendum.md, 캔버스 표지는 shared/design-kit.js.
// - 누르고 있는 동안만 기다림이 흐른다. 왼쪽 칸 = 작가 → Dori(a), 오른쪽 칸 = 작가 → 사람(b). 두 쪽 같은 시간 비율·대기음·정사각.
//   쪽에 따라 다른 것은 자리·칸 머리 라벨, 소리의 좌우(누른 x, ±--pan-side), 기록에 실제로 남은 표지(Dori 쪽 👀 접수·✅ 완료),
//   그리고 축 3 B(--choice-split: stroke)에서 사람 쪽 '테두리' 흔적의 획(점선 8 4)뿐이다.
//   👀가 달린 '시각'이 기록에 없으면 지어내지 않는다: 그때 👀는 보낸 직후 한 번 울리는 '접수 표지'일 뿐이다.
// - 끝나는 소리 셋 = 흔적 세 모양: 답 도착(채움) / 청취 중단(테두리) / 기록 내 후속 응답 없음(점선 — 축 3 B에서는 빗금 + 그 쪽 테두리).
// - 레드 한 곳(3.4·16절 축 1 B): 답이 도착한 손가락 정사각. 답 도착 화음이 들린 프레임에 레드 채움, 손을 뗄 때까지 유지.
//   두 손가락이 답을 받으면 나중 도착이 레드를 가져가고(Period) 먼저 것은 바로 잉크 채움. 큰 숫자·띠의 ▼는 잉크.
// - 시스템이 터치를 가져간 경우(pointercancel, 화면 잠금)는 관객이 놓은 것이 아니므로 버틴 시간에 넣지 않고 흔적도 남기지 않는다.
// - 분 단위 기록(카카오톡 txt)은 실제 간격을 ±1분 안에서 모른다 → 누를 때마다 그 범위 안에서 새로 뽑고, 띠에는 흐린 가장자리로 그린다.
// - 소리와 화면(design.md 8절): 끝 소리·👀는 오디오 시계로 미리 걸고, 화면 표지는 그 소리가 스피커에서 나오는 시각(heardTime)에 그린다.
//   출력 지연이 --latency-compensate-over(70ms)를 넘으면 누름 정사각·뗌 흔적도 그 차이만큼 늦춘다(audioLatency).
import {
  readTheme, fontsReady, breathAlpha, drawTouchBox, drawSquare, drawMarker, drawNumber, drawLabel, bigNumberSize,
  Period, TraceQueue, audioLatency, reducedMotion, formatDuration,
} from '../shared/design-kit.js';
import { drawBand } from './band.js';

const U = window.UYLG;
const K = U.kit, S = U.sound, C = U.copy;
const root = document.documentElement;
// 관객용 전시판(exhibit/index.html, <html data-mode="exhibit">): 저장소 기본값만, 주소·기기 저장값으로 바뀌는 것 없음(src/config.js resolve)
const exhibit = root.dataset.mode === 'exhibit';
const cfg = U.config.resolve(location.search, exhibit ? null : U.config.loadSaved(window.localStorage), { kiosk: root.classList.contains('is-kiosk'), exhibit });
const EYES_SIGN_SEC = 0.35; // 👀 시각을 모를 때: 보냄 직후 '접수 표지'로만 울리는 재생 시각(초, 압축 후)
const LOOKAHEAD = 0.06;     // 끝 소리·👀를 이만큼 앞서 오디오 시계에 걸어 둔다(초)
const MARKER_MS = 250;      // 동작 줄이기에서도 표지는 한 번, 이만큼 보인다(design.md 4절 표지 250ms를 단계 변화로)
const NONE = '기록 내 후속 응답 없음', ARRIVED = '답 도착', STOPPED = '청취 중단';
const NAME = { a: 'Dori', b: '사람' }, KEY = { a: 'dori', b: 'human' };

// 시험용 주소 값(초): ?idleReset=6&idleWarn=3&summaryAfter=0.5 — 값 자체는 theme.css --idle-reset·--idle-warn·--t-summary.
// 전시판은 이것도 진단(?diag=1)도 읽지 않는다
const q = new URLSearchParams(exhibit ? '' : location.search);
const testMs = (k) => (q.has(k) ? Number(q.get(k)) * 1000 : null);

await new Promise((r) => (document.readyState === 'complete' ? r() : window.addEventListener('load', r, { once: true })));
await fontsReady();
const T = readTheme();
const N = T.n;
const idleResetMs = testMs('idleReset') ?? N['idle-reset'];
const idleWarnMs = testMs('idleWarn') ?? N['idle-warn'];
const summaryMs = testMs('summaryAfter') ?? N['t-summary'];
const BOX = N['touch-box'], boxR = BOX / 2;
const LEFT = T.order[0] === 'dori' ? 'a' : 'b', RIGHT = LEFT === 'a' ? 'b' : 'a';

const $ = (id) => document.getElementById(id);
const stage = $('stage');
const canvas = document.createElement('canvas');
stage.prepend(canvas);
canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
const el = {
  hint: $('hint'), idle: $('idle'), idleSec: $('idleSec'), meta: $('meta'), badge: $('badge'), seed: $('seed'), seedBox: $('seedbox'),
  nodata: $('nodata'), nodataSub: $('nodataSub'), diag: $('diag'),
  labels: stage.querySelectorAll('.side-label'), rings: stage.querySelectorAll('.touch-wait'),
  empty: stage.querySelectorAll('.empty-side'), summary: stage.querySelectorAll('.summary'),
};
const bySide = (list, s) => [...list].find((n) => n.dataset.side === s);

let seed = cfg.seed, P = null, rnd = U.fake.mulberry32(1), deck = { a: [], b: [] }, started = false, noData = false;
let dataLabel = '', dataSource = '', dataNote = '';
const active = new Map();
const traces = new TraceQueue(T);
const period = new Period();             // 레드 주인: 답이 도착한 손가락(pointerId) 하나
let lastHeld = { a: null, b: null };     // 쪽마다 마지막으로 뗀 누르기의 원래 시간(초) — 큰 숫자가 그 자리에 멈춰 있다
let viewer = [], cancelled = 0, lastActivity = performance.now(), summary = null, warnShown = false, visitorTouched = false;
let gateEl = null, gateResume = false, tapRing = null, vDelay = 0, latency = null;
const releasing = [], emptyTaps = { a: null, b: null };
const syncLog = [];          // 표지음·끝 소리 ↔ 화면 표지 시각 짝(자동 점검)

// ---------- 배치(design.md 14.1, 1180×820 기준): 칸 머리 y 0–48 + 2px 잉크 / 두 칸(사이 1px n300) / 2px 괘선 / 분포 띠 --band-h.
// 띠를 빼고 남는 높이를 두 칸이 가진다. 세로에서도 좌우(6.2절), 큰 숫자는 세로에서 56(bigNumberSize) ----------
let L = null;
function layout() {
  const w = stage.clientWidth, h = stage.clientHeight;
  const top = Math.max(0, h - N['band-h']), half = Math.round(w / 2), portrait = h > w;
  const head = N.s12, cellTop = head + N['rule-2-w'];
  const numSize = bigNumberSize(T, { portrait }), numY = N.s16 + N.s2;
  return {
    w, h, top, half, portrait, head, cellTop, numSize, numY, labelY: numY + numSize + N.s4,
    cx: { [LEFT]: half / 2, [RIGHT]: (half + w) / 2 }, x0: { [LEFT]: 0, [RIGHT]: half }, x1: { [LEFT]: half, [RIGHT]: w },
    ringY: Math.round(top * (portrait ? 480 / 988 : 330 / 628)),
    hintY: Math.round(top * (portrait ? 660 / 988 : 432 / 628)),
    sideAt: (x) => (x < half ? LEFT : RIGHT),
  };
}
const px = (v) => Math.round(v) + 'px';
function place(node, x, y) { node.style.left = px(x); node.style.top = px(y); }
function relayout() {
  L = layout();
  const labelH = N['fs-label'] * N['lh-label'];
  for (const s of ['a', 'b']) {
    place(bySide(el.labels, s), L.x0[s] + N.margin, (L.head - labelH) / 2);
    place(bySide(el.rings, s), L.cx[s], L.ringY);
    place(bySide(el.empty, s), L.cx[s], (L.cellTop + L.top) / 2);
  }
  place(el.hint, L.w / 2, L.hintY);
  place(el.idle, L.w / 2, L.hintY);
  if (gateEl) placeGate(gateEl);
}
function placeGate(ov) {
  const hint = ov.querySelector('.hint'), legend = ov.querySelector('.legend'), badge = ov.querySelector('.badge-source');
  // 범례는 안내 한 줄 아래. 칸이 낮으면(미리보기 줄이 있는 화면) 2px 괘선 위 16에 바닥을 맞추고 안내도 그만큼 올린다
  const legendTop = legend ? Math.min(L.hintY + N.s8, L.top - N.s4 - legend.offsetHeight) : null;
  const hintY = legend ? Math.min(L.hintY, legendTop - N.s2 - (hint ? hint.offsetHeight / 2 : 0)) : L.hintY;
  if (hint) place(hint, L.w / 2, hintY);
  if (legend) place(legend, L.w / 2, legendTop);
  if (badge) badge.style.top = px(L.top - N.s4 - N.s8);
}
new ResizeObserver(relayout).observe(stage);
relayout();

// ---------- 데이터 ----------
function useDataset(ds, label, source) {
  const errs = U.cases.validate(ds);
  if (errs.length) throw new Error('형식을 읽지 못함: ' + errs.slice(0, 3).join(', '));
  const built = U.cases.buildAll(ds, U.config.caseOpts(cfg));
  const next = { a: built.a.cases, b: built.b.cases, period: built.period };
  if (!next.a.length && !next.b.length) throw new Error('이 설정으로는 사례가 0건입니다');
  P = next;
  deck = { a: [], b: [] };
  dataLabel = label; dataSource = source;
  if (el.badge) { el.badge.textContent = label; el.badge.classList.toggle('is-fake', source === 'fake'); } // 전시판에는 미리보기 줄이 없다
  if (el.seedBox) el.seedBox.hidden = source !== 'fake';
  for (const s of ['a', 'b']) bySide(el.empty, s).hidden = P[s].length > 0;
  resetSession();
}
function buildFake(s) {
  seed = (s >>> 0) || 1126; if (el.seed) el.seed.value = seed;
  rnd = U.fake.mulberry32(seed ^ 0x51ed);
  useDataset(U.fake.makeDataset(seed), '가짜 데이터', 'fake');
  if (!cfg.kiosk) { const u = new URL(location.href); u.searchParams.set('seed', seed); history.replaceState(null, '', u); }
}
// data: fake | local(data/local-data.js) | device(import.html로 이 기기에 불러온 것) | auto(이 기기 → local)
async function loadData() {
  const got = await U.store.pickDataset(cfg.data, (ds, label, src) => {
    rnd = U.fake.mulberry32((Date.now() >>> 0) ^ 0x51ed);
    useDataset(ds, label, src);
  });
  if (got.ds) return;
  const failed = got.notes.filter((n) => !/없음$/.test(n));
  // 전시 모드에서 기록이 없으면 가짜로 대신 열지 않는다(design-addendum 6.1) — config kioskFake로 바꾼다
  if (cfg.kiosk && cfg.data !== 'fake' && !cfg.kioskFake) {
    noData = true;
    if (failed.length) el.nodataSub.textContent = failed.map((n) => n.split(':')[0]).join(' · ') + '를 읽지 못했습니다';
    return;
  }
  dataNote = failed.length ? '기록을 읽지 못했습니다 · ' + failed.join(' · ') + ' · 가짜 데이터로 엽니다' : '';
  buildFake(seed);
}
// 섞은 순서로 하나씩. 빠른 답·느린 답·무응답이 순서 없이 섞여 나온다.
function pick(side) {
  if (!deck[side].length) {
    deck[side] = P[side].slice();
    for (let i = deck[side].length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [deck[side][i], deck[side][j]] = [deck[side][j], deck[side][i]]; }
  }
  const c = deck[side].pop();
  return c ? Object.assign({}, c, { play: U.cases.sampleWait(c, rnd) }) : null;
}
const dur = (sec) => formatDuration(sec * 1000);

// ---------- 입력(design.md 9절: pointerdown에 바로, 손가락 --fingers-max개) ----------
function extend() { lastActivity = performance.now(); warnShown = false; }
function point(e) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}
// 손가락 정사각 중심: 그 칸 안. 칸 머리 괘선·✅ 표지(바깥 8)와 아래 2px 괘선에 걸리지 않게
function ringPos(side, x, y) {
  const lo = L.x0[side] + boxR + N.s4, hi = L.x1[side] - boxR - N.s4;
  const top = L.cellTop + boxR + N.s4, bottom = Math.max(top, L.top - boxR - N.s4);
  return { x: Math.min(hi, Math.max(lo, x)), y: Math.min(bottom, Math.max(top, y)) };
}
function down(e) {
  e.preventDefault();
  if (!P) return;
  if (!started) { if (cfg.start !== 'press') return; begin(); K.watchResume(stage, gateOpts()); }
  if (warnShown) { extend(); return; } // 무입력 알림 중: 누르면 연장만(새 기다림은 시작하지 않음, addendum 4.1)
  if (active.size >= N['fingers-max']) return;
  K.unlock();
  const { x, y } = point(e);
  const side = L.sideAt(x);
  lastActivity = performance.now();
  visitorTouched = true; summary = null;
  const pair = pick(side);
  if (!pair) { emptyTap(side, x, y); return; } // 이 쪽에 기록이 없다(가져온 기록이 한쪽뿐)
  if (canvas.setPointerCapture) try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* 무시 */ }
  const now = K.ctx.currentTime;
  const pan = S.panFor(x, L.w, N['pan-side']);
  const pos = ringPos(side, x, y);
  const st = {
    id: e.pointerId, side, pair, pan, x: pos.x, y: pos.y, t0: now, shownAt: performance.now() + vDelay,
    // 무응답이면 창(기본 24시간 = 72분 누르기)이 지나야 '없음'이 확정된다
    dur: (pair.play == null ? pair.win : pair.play) / cfg.ratio,
    eyesAt: side === 'a' && pair.eyes ? (pair.eyesSec != null ? Math.max(0.15, pair.eyesSec / cfg.ratio) : EYES_SIGN_SEC) : null,
    eyesT: null, endT: null, eyesHandles: [], endHandles: [], eyesSeen: false, endSeen: false, alpha: 1,
  };
  active.set(e.pointerId, st);
  warnShown = false;
  // 첫 덮개의 톡 흔적은 '즉시 성공' 표지라 새 누름의 정사각에 걸리면 그 프레임에 거둔다(역할이 끝났다)
  const reach = boxR + N['trace-small'] / 2;
  traces.items = traces.items.filter((t) => !(t.tap && Math.abs(t.x - st.x) < reach && Math.abs(t.y - st.y) < reach));
  S.sendClick({ pan });
  st.room = S.startWait({ preset: cfg.drone, night: pair.night, pan, at: now, breathSec: N['t-breath'] / 1000, detune: (rnd() * 2 - 1) * 4 });
}
// 빈 칸(addendum 6.2): 정사각이 100ms 나타났다가 50ms에 꺼진다(흔적 없음), 뗄 때의 짧은 음, '기록 없음'이 밝아진다
function emptyTap(side, x, y) {
  const pos = ringPos(side, x, y);
  emptyTaps[side] = { x: pos.x, y: pos.y, t: performance.now() + vDelay };
  S.listenStopped({ pan: S.panFor(x, L.w, N['pan-side']) });
  const note = bySide(el.empty, side);
  note.classList.add('is-flash');
  clearTimeout(note._flash);
  note._flash = setTimeout(() => note.classList.remove('is-flash'), N['t-label-flash']);
}
const cancelAll = (hs) => { for (const h of hs) h.cancel(); };
// 손이 떨어지지 않았는데 끝난 누르기(시스템 취소·화면 잠금): 소리만 거두고 집계하지 않는다
function drop(st) {
  period.drop(st.id);
  st.room.stop(0.4);
  if (st.endT == null || K.ctx.currentTime < st.endT) cancelAll(st.endHandles);
  if (st.eyesT == null || K.ctx.currentTime < st.eyesT) cancelAll(st.eyesHandles);
  cancelled++;
}
function up(e) {
  const st = active.get(e.pointerId);
  if (!st) return;
  active.delete(e.pointerId);
  lastActivity = performance.now();
  if (e.type === 'pointercancel') { drop(st); return; } // 브라우저·시스템이 터치를 가져갔다(제스처, 알림 등)
  period.drop(st.id); // 축 1 B: 레드는 손을 뗄 때까지. 떼면 뗌 사건(잉크 채움 흔적 48)으로
  const now = K.ctx.currentTime;
  const arrived = st.endT != null && now >= st.endT;
  if (!arrived) { cancelAll(st.endHandles); st.room.stop(0.15); }
  if (st.eyesT != null && now < st.eyesT) cancelAll(st.eyesHandles);
  const held = now - st.t0;
  let verdict;
  if (arrived) verdict = st.pair.play == null ? NONE : ARRIVED;
  else if (st.pair.play == null) { S.noFollowUp({ pan: st.pan }); verdict = NONE; }
  else { S.listenStopped({ pan: st.pan }); verdict = STOPPED; }
  viewer.push({ side: st.side, real: held * cfg.ratio, arrived, wait: st.pair.play });
  if (viewer.length > cfg.viewerMax) viewer.splice(0, viewer.length - cfg.viewerMax);
  lastHeld[st.side] = Math.min(held, st.dur) * cfg.ratio; // 큰 숫자는 뗀 자리에 멈춘다(답이 온 뒤의 누름은 기다림이 아니다)
  // 뗌 사건(design.md 7절): 정사각이 꺼지고(--t-off) 그 자리에 흔적(--t-trace, ease-out). 그 손가락 자리만 바뀐다
  const t = performance.now() + vDelay;
  releasing.push({ x: st.x, y: st.y, side: st.side, arrived: arrived && st.pair.play != null, alpha: st.alpha, t });
  const shape = verdict === ARRIVED ? 'fill' : verdict === STOPPED ? 'outline' : 'dotted';
  const label = verdict === ARRIVED ? [['답 도착 · ', false], [dur(st.pair.play), true]]
    : verdict === STOPPED ? [['청취 중단 · ', false], [dur(held * cfg.ratio), true]] : [[NONE, false]];
  traces.add({ side: KEY[st.side], shape, x: st.x, y: st.y, label, verdict }, t + N['t-off']);
  if (cfg.visitorLog) {
    const d = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
    U.store.addVisit({ d, side: st.side, held: Math.round(held * cfg.ratio), v: verdict === ARRIVED ? 'arrived' : verdict === NONE ? 'none' : 'stopped' });
  }
}
canvas.addEventListener('pointerdown', down);
canvas.addEventListener('pointerup', up);
canvas.addEventListener('pointercancel', up);
// 화면 잠금·앱 전환: 누르던 손가락은 시스템이 가져간 것으로 본다
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'hidden') return;
  for (const st of active.values()) drop(st);
  active.clear();
});

// 상태 진행은 오디오 시계로(화면이 멈춰도 소리는 맞게). 끝 소리·👀는 LOOKAHEAD 앞서 정확한 시각에 건다.
setInterval(() => {
  if (K.ctx) {
    const now = K.ctx.currentTime;
    for (const st of active.values()) {
      const e = now - st.t0;
      if (st.eyesAt != null && st.eyesT == null && e >= st.eyesAt - LOOKAHEAD) {
        st.eyesT = st.t0 + st.eyesAt;
        st.eyesHandles = S.eyesBell({ pan: st.pan, at: st.eyesT });
      }
      if (st.endT == null && e >= st.dur - LOOKAHEAD) {
        st.endT = st.t0 + st.dur;
        st.room.stop(0.15, st.endT);
        st.endHandles = st.pair.play == null ? S.noFollowUp({ pan: st.pan, at: st.endT }) : S.arrive(st.pair, { pan: st.pan, at: st.endT });
      }
    }
  }
  // 무입력(design.md 9절): --idle-reset 뒤 다음 관객, 그 --idle-warn 전에 알림. 첫 덮개가 떠 있으면 비울 것이 없고,
  // 다시 듣기 덮개는 시계를 돌린다(addendum 5.1)
  const hasSession = started && !(gateEl && !gateResume) && (visitorTouched || viewer.length);
  const idle = performance.now() - lastActivity;
  warnShown = !active.size && !!hasSession && idle > idleResetMs - idleWarnMs;
  if (warnShown) el.idleSec.textContent = Math.max(0, Math.ceil((idleResetMs - idle) / 1000));
  if (!active.size && hasSession && idle > idleResetMs) resetSession();
  if (!active.size && viewer.length && !summary && idle > summaryMs) summary = C.summary(P, viewer, { minCasesForPercent: cfg.minCasesForPercent });
}, 25);

function resetSession() {
  for (const st of active.values()) drop(st);
  active.clear(); traces.passToNextVisitor(); viewer = []; cancelled = 0; summary = null; warnShown = false; visitorTouched = false;
  period.drop(); lastHeld = { a: null, b: null };
  lastActivity = performance.now();
  // 다음 관객의 첫 화면은 덮개다(design-addendum 2절·5.1). 오디오는 이미 켜져 있어 톡 한 번에 바로 사라진다
  if (gateEl && gateResume) { gateEl.remove(); gateEl = null; }
  if (started && cfg.start === 'tap' && !gateEl) openGate();
}

// ---------- 덮개(design-addendum 2절) ----------
function begin() {
  if (started) return;
  started = true;
  K.unlock(); K.keepAwake();
  setTimeout(() => { latency = audioLatency(K.ctx, T); vDelay = latency.visualDelayMs; }, 500);
}
function gateOpts() {
  return {
    place: (hint) => { if (L) place(hint, L.w / 2, L.hintY); },
    decorate: (ov, resume) => {
      if (!cfg.exhibit) ov.appendChild(cornerAdmin(ov));
      if (resume) return;
      ov.appendChild(gateLegend());
      // 전시 모드 + 가짜 데이터: 첫 덮개에만 점선 표지(2.4절). 첫 톡과 함께 사라진다
      if (cfg.kiosk && dataSource === 'fake') {
        const b = document.createElement('span'); b.className = 'badge-source is-fake'; b.textContent = '가짜 데이터';
        ov.appendChild(b);
      }
    },
    onShow: (ov, resume) => { gateEl = ov; gateResume = !!resume; placeGate(ov); },
    onDown: (ev) => {
      if (!L) return;
      const { x, y } = point(ev);
      const side = L.sideAt(x);
      tapRing = { side, ...ringPos(side, x, y), x0: x, t: performance.now(), up: null };
    },
    onStart: (ev, resume) => {
      gateEl = null;
      lastActivity = performance.now();
      if (resume) { tapRing = null; return; }
      begin();
      // 첫 소리(3절): 뗄 때의 짧은 음 한 번 + 톡의 정사각이 잉크로 채워졌다(50ms) 꺼지며 무채 흔적 하나(톡은 기다림이 아니므로 이전 관객 단계). 레드 없음
      const r = tapRing || { side: LEFT, ...ringPos(LEFT, L.cx[LEFT], L.ringY), x0: L.cx[LEFT] };
      S.listenStopped({ pan: S.panFor(r.x0, L.w, N['pan-side']) });
      r.up = performance.now();
      tapRing = r;
      if (P && P[r.side].length) {
        traces.add({ side: KEY[r.side], shape: 'fill', x: r.x, y: r.y, tap: true }, r.up + N['t-off'] * 2);
        traces.items[traces.items.length - 1].stage = 'previous';
      }
    },
  };
}
function openGate() { K.gate(stage, gateOpts()); }
function gateLegend() {
  const ul = document.createElement('ul');
  ul.className = 'legend is-gate';
  // 소리 ↔ 화면(design.md 8절 범례) + 흔적 모양. 첫 덮개에는 레드가 없으므로 답 도착 견본은 잉크 채움으로 둔다(3.4-5)
  // 표지 견본(main.css .swatch.marker-eyes·.marker-check)은 캔버스 drawMarker와 같은 모양: 위쪽 가장자리의 작은 정사각 / 바깥을 감싸는 테두리
  for (const [sw, text] of [['outline', '대기음 — 누른 자리의 정사각, 흐르는 큰 숫자'], ['fill', '답 도착 화음 — 정사각이 채워짐'],
    ['outline marker-eyes', '높은 종 — 정사각 위쪽의 작은 정사각'], ['outline marker-check', '종지 화음 — 정사각을 감싸는 테두리'],
    ['fill', '뗄 때의 짧은 음 — 정사각이 꺼지고 흔적이 남음'], ['dashed', '사람 쪽 테두리 흔적(청취 중단) — 점선'],
    ['hatch', '기록 내 후속 응답 없음 — 빗금']]) {
    const li = document.createElement('li');
    const s = document.createElement('span'); s.className = 'swatch ' + sw;
    const t = document.createElement('span'); t.textContent = text;
    li.append(s, t); ul.appendChild(li);
  }
  return ul;
}
// 숨은 진행자 입구(1.5절): 왼쪽 위 72×72, --t-admin-hold 누른 뒤 떼면 기록 불러오기로. 그보다 짧으면 보통의 톡
function cornerAdmin(ov) {
  const c = document.createElement('div');
  c.className = 'corner-admin';
  let t0 = null;
  c.addEventListener('pointerdown', () => { t0 = performance.now(); });
  c.addEventListener('pointerup', () => {
    if (t0 != null && performance.now() - t0 >= N['t-admin-hold']) {
      if (ov) ov.dataset.skip = '1';
      location.href = 'import.html' + (cfg.kiosk ? '?kiosk=1' : '');
    }
    t0 = null;
  });
  return c;
}

// ---------- 그리기 ----------
// 흔적 라벨 .trace-label(10절): 글 조각 [[글, 숫자?], …]을 한 줄로, 14/600 잉크, 그라운드 가림판(좌우 4). 숫자는 Archivo
const TRACE_FONT = () => [N['fs-label'], N['fw-label']];
function partsWidth(g, parts) {
  const [size, weight] = TRACE_FONT();
  let total = 0;
  for (const [t, num] of parts) { g.font = T.font(size, weight, num); total += g.measureText(t).width; }
  return total;
}
function drawParts(g, parts, x, y, { align = 'left', alpha = 1 } = {}) {
  const [size, weight] = TRACE_FONT();
  g.save();
  g.globalAlpha *= alpha;
  g.textBaseline = 'middle'; g.textAlign = 'left';
  const total = partsWidth(g, parts);
  let left = align === 'right' ? x - total : x;
  const h = size * N['lh-label'];
  g.fillStyle = T.color.ground; g.fillRect(left - N.s1, y - h / 2, total + 2 * N.s1, h);
  g.fillStyle = T.color.ink;
  for (const [t, num] of parts) { g.font = T.font(size, weight, num); g.fillText(t, left, y); left += g.measureText(t).width; }
  g.restore();
  return total;
}
// 정사각 옆 라벨(오른쪽 +8, 칸을 넘으면 왼쪽 −8): 레드 채움 옆 `답 도착`은 잉크 14/700(3.4-3)
function boxLabel(g, st, text) {
  const x = st.x + boxR + N.s2;
  g.font = T.font(N['fs-label'], N['fw-bold']);
  const right = x + g.measureText(text).width + N.s2 <= L.x1[st.side] - N.s2;
  drawLabel(g, T, text, right ? x : st.x - boxR - N.s2, st.y, { weight: N['fw-bold'], baseline: 'middle', align: right ? 'left' : 'right', mask: true });
}
// 지금까지 기다린 시간(초, 압축 후). 끝이 들린 뒤에는 그 자리에 멈춘다(답이 온 뒤의 누름은 기다림이 아니다)
const heldSec = (st, heard) => Math.min(Math.max(0, heard - st.t0), st.endT != null && heard >= st.endT ? st.dur : Infinity);
// 분포 띠 영역(14.1): 맨 아래 --band-h, 위 2px 괘선(--rule-2, frame이 그린다). 줄 그리기는 src/band.js.
// 들어 본 사례(이번 관객)는 잉크 2px 불투명도 1, 당신이 버틴 시간 = 누르고 있는 손가락과 이번 관객이 놓은 지점(잉크 ▼ + 세로선)
function drawBandArea(g, heard) {
  const { w, top } = L;
  const rows = T.order.map((key) => {
    const side = key === 'dori' ? 'a' : 'b';
    const marks = [];
    for (const st of active.values()) if (st.side === side && performance.now() >= st.shownAt) marks.push(heldSec(st, heard) * cfg.ratio);
    for (const v of viewer) if (v.side === side && !v.arrived) marks.push(v.real);
    const heardCases = viewer.filter((v) => v.side === side && v.wait != null).map((v) => v.wait);
    return { key, cases: P ? P[side] : [], heard: heardCases, marks };
  });
  // 띠 x 132–(w−24), 첫 줄 = 괘선 아래 24(가로 y 654)
  drawBand(g, T, {
    x0: N.margin + 2 * N.s12 + N.s3, x1: w - N.margin, top: top + N['rule-2-w'] + N.s6, labelX: N.margin, rows,
    legend: '답이 오기까지 걸린 시간 · 흐린 가장자리 = 분 단위 기록',
  });
}
// 흔적 세 단계(design.md 4절): 정사각(최신 48 잉크 · 지난 32 n800 · 이전 32 n600)을 모두 그린 뒤 최신 흔적의 라벨(쪽마다 하나)을 얹는다.
// side를 넘겨 축 3 B의 사람 쪽 테두리 점선(8 4)·'없다' 빗금 + 그 쪽 테두리를 kit가 그린다
// 자리 계산(layoutTraces)과 그리기(drawTraces)를 나눈다: 요약이 그 사이에서 흔적 상자를 피해 자리를 고른다
function layoutTraces(g, nowMs) {
  const covers = coverRects();
  const covered = (t) => {
    const d = traces.look(t).size / 2;
    return covers.some((b) => t.x + d > b.left && t.x - d < b.right && t.y + d > b.top && t.y - d < b.bottom);
  };
  const shown = traces.visible(nowMs).filter((t) => t.appear * t.alpha > 0 && !covered(t));
  const labels = [];
  // 최신 흔적의 라벨: 흔적 오른쪽 +8 → 왼쪽 −8 순으로, 그 칸 안이고 무입력 알림 상자에 걸리지 않는 자리.
  // 다른 흔적을 피할 수 있으면 피하고, 아니면 가림판(그라운드)이 그 위를 덮는다
  const box = warnShown ? noticeRect() : null;
  const h = N['fs-label'] * N['lh-label'];
  for (const t of shown) {
    if (t.stage !== 'latest' || !t.label) continue;
    const s = t.side === 'dori' ? 'a' : 'b', r = traces.look(t).size / 2, wl = partsWidth(g, t.label) + 2 * N.s1;
    const spots = [{ x: t.x + r + N.s2, align: 'left', left: t.x + r + N.s2 - N.s1 }, { x: t.x - r - N.s2, align: 'right', left: t.x - r - N.s2 - wl + N.s1 }];
    const hits = (sp, b) => sp.left + wl > b.left && sp.left < b.right && t.y + h / 2 > b.top && t.y - h / 2 < b.bottom;
    const ok = spots.filter((sp) => sp.left >= L.x0[s] + N.s1 && sp.left + wl <= L.x1[s] - N.s1 && !(box && hits(sp, box)));
    if (!ok.length) continue;
    const clear = ok.find((sp) => !shown.some((o) => {
      if (o === t) return false;
      const d = traces.look(o).size / 2;
      return hits(sp, { left: o.x - d, right: o.x + d, top: o.y - d, bottom: o.y + d });
    }));
    const sp = clear || ok[0];
    labels.push({ t, sp, rect: { left: sp.left, right: sp.left + wl, top: t.y - h / 2, bottom: t.y + h / 2 } });
  }
  // 칸마다 흔적이 차지한 상자(정사각 + 라벨 가림판) — 요약이 피한다
  const boxes = { a: [], b: [] };
  for (const t of shown) { const d = traces.look(t).size / 2; boxes[t.side === 'dori' ? 'a' : 'b'].push({ left: t.x - d, right: t.x + d, top: t.y - d, bottom: t.y + d }); }
  for (const l of labels) boxes[l.t.side === 'dori' ? 'a' : 'b'].push(l.rect);
  return { shown, labels, boxes };
}
function drawTraces(g, lay) {
  for (const t of lay.shown) {
    const k = traces.look(t);
    drawSquare(g, T, t.shape, t.x, t.y, k.size, { color: k.color, alpha: t.appear * t.alpha, side: t.side });
  }
  for (const { t, sp } of lay.labels) drawParts(g, t.label, sp.x, t.y, { align: sp.align, alpha: t.appear * t.alpha });
}
// 큰 숫자(14.1, 축 2 A): 칸 왼쪽 위 x 24 · y 72, 가로 120 / 세로 56. 그 쪽의 가장 최근 누르기(없으면 마지막으로 뗀 값)가 흐르고 멈춘다.
// 아래 14/600 n700 `원래 시간` — 요약이 뜨면 그 자리를 요약(drawSummary)이 갖는다. 숫자는 잉크(레드 아님)
function drawNumbers(g, heard) {
  const nowMs = performance.now();
  // 숫자와 0.4em 단위가 같은 베이스라인에 앉게(5.1절): CSS 행간 1의 글 상자(위 = numY)에서 베이스라인 위치를 글꼴 높이로 잰다
  g.font = T.font(L.numSize, N['fw-bold'], true);
  const m = g.measureText('0');
  const asc = m.fontBoundingBoxAscent ?? L.numSize * 0.9, desc = m.fontBoundingBoxDescent ?? L.numSize * 0.25;
  const baseY = L.numY + (L.numSize - asc - desc) / 2 + asc;
  for (const s of ['a', 'b']) {
    let cur = null;
    for (const st of active.values()) if (st.side === s && nowMs >= st.shownAt) cur = st;
    const sec = cur ? heldSec(cur, heard) * cfg.ratio : lastHeld[s];
    if (sec == null) continue;
    const x = L.x0[s] + N.margin;
    drawNumber(g, T, dur(sec), x, baseY, { size: L.numSize });
    if (cur || !(summary && summary[s])) drawLabel(g, T, '원래 시간', x, L.labelY, { color: T.color['ink-3'], baseline: 'top' });
  }
}
// 요약(14.1·11절): 큰 숫자 아래 라벨 자리에 17/500 잉크, 문장마다 한 줄(둘째 줄 +28), 칸보다 길면 어절에서 줄바꿈. 숫자 조각은 Archivo.
// 흔적보다 아래 층이고 가림판이 없다. 자리 회피: 요약 상자(글 폭 × 줄 수)가 그 칸의 흔적 상자(정사각 + 흔적 라벨)와 겹치면
// 겹친 흔적들의 아래끝 + 8로 내려 다시 보고, 칸 아래(2px 괘선 위 16)를 넘으면 원래 자리로 둔다
const NUM_RUN = /(\d[\d,.]*(?:초|분|시간|일|건|%)?)/;
function drawSummary(g, boxes) {
  if (!summary) return;
  const size = N['fs-body'], weight = N['fw-body'], lineH = N.s6 + N.s1;
  const word = (w) => w.split(NUM_RUN).map((t, i) => [t, i % 2 === 1]).filter(([t]) => t);
  const width = (parts) => parts.reduce((sum, [t, num]) => { g.font = T.font(size, weight, num); return sum + g.measureText(t).width; }, 0);
  g.save();
  g.textBaseline = 'top'; g.textAlign = 'left'; g.fillStyle = T.color.ink;
  g.font = T.font(size, weight);
  const space = g.measureText(' ').width;
  for (const s of ['a', 'b']) {
    if (!summary[s]) continue;
    const x0 = L.x0[s] + N.margin, maxW = L.x1[s] - L.x0[s] - 2 * N.margin;
    // ① 줄 나누기(자리와 무관): [{ dy, items: [[글, 숫자?, x]] }]
    const rows = [];
    let dy = 0, right = x0;
    for (const sentence of summary[s].split(' · ')) {
      let x = x0, items = [];
      for (const w of sentence.split(' ')) {
        const parts = word(w), ww = width(parts);
        if (x > x0 && x + ww > x0 + maxW) { rows.push({ dy, items }); items = []; x = x0; dy += lineH; }
        for (const [t, num] of parts) { g.font = T.font(size, weight, num); items.push([t, num, x]); x += g.measureText(t).width; }
        right = Math.max(right, x);
        x += space;
      }
      rows.push({ dy, items });
      dy += lineH;
    }
    // ② 자리: 겹치지 않는 가장 가까운 아래 y
    const h = dy - lineH + size * N['lh-body'];
    const hitsAt = (y) => (boxes[s] || []).filter((b) => b.right > x0 && b.left < right && b.bottom > y && b.top < y + h);
    let y = L.labelY;
    for (let hit = hitsAt(y); hit.length; hit = hitsAt(y)) {
      y = Math.max(...hit.map((b) => b.bottom)) + N.s2;
      if (y + h > L.top - N.s4) { y = L.labelY; break; }
    }
    for (const row of rows) for (const [t, num, x] of row.items) { g.font = T.font(size, weight, num); g.fillText(t, x, y + row.dy); }
  }
  g.restore();
}
// 덮개(안내 한 줄·범례)·작품 안내의 그라운드 가림판 상자. 덮개가 떠 있는 동안 여기에 걸리는 흔적은 조각을 남기지 않게 통째로 쉰다
function coverRects() {
  const out = [];
  const s = stage.getBoundingClientRect();
  const add = (n) => {
    if (!n || n.hidden) return;
    const r = n.getBoundingClientRect();
    if (r.width) out.push({ left: r.left - s.left, right: r.right - s.left, top: r.top - s.top, bottom: r.bottom - s.top });
  };
  if (gateEl) { add(gateEl.querySelector('.hint')); add(gateEl.querySelector('.legend')); }
  add(el.hint);
  return out;
}
function noticeRect() {
  const a = el.idle.getBoundingClientRect(), s = stage.getBoundingClientRect();
  return { left: a.left - s.left, right: a.right - s.left, top: a.top - s.top, bottom: a.bottom - s.top };
}
function ringOffAlpha(t, nowMs) {
  const off = N['t-off'];
  return off > 0 ? 1 - (nowMs - t) / off : nowMs < t ? 1 : 0;
}
function frame() {
  const { g, w, h } = K.fitCanvas(canvas);
  if (!L || L.w !== w || L.h !== h) relayout();
  const nowMs = performance.now();
  const heard = K.heardTime();
  // ① 바탕(6.1절): 그라운드, 칸 머리 아래 2px 잉크, 두 칸 사이 1px n300(노출 그리드), 칸 ↔ 분포 띠 2px 괘선(--rule-2)
  g.fillStyle = T.color.ground; g.fillRect(0, 0, w, h);
  g.fillStyle = T.color.ink; g.fillRect(0, L.head, w, N['rule-2-w']);
  g.fillStyle = T.color.rule; g.fillRect(L.half - N['rule-w'], L.cellTop, N['rule-w'], Math.max(0, L.top - L.cellTop));
  g.fillStyle = T.color['rule-2']; g.fillRect(0, L.top, w, N['rule-2-w']);
  drawBandArea(g, heard);
  // 흔적 자리 → 요약 글(흔적 아래 층, 흔적 상자를 피한 자리) → ② 데이터: 흔적
  const traceLay = layoutTraces(g, nowMs);
  drawSummary(g, traceLay.boxes);
  drawTraces(g, traceLay);
  // ③ 지금: 큰 숫자, 뗀 정사각(꺼지는 중), 덮개의 톡 정사각, 빈 칸 정사각, 누르는 정사각 + 마침표(레드 한 곳)
  drawNumbers(g, heard);
  for (let i = releasing.length - 1; i >= 0; i--) {
    const r = releasing[i];
    const a = nowMs < r.t ? 1 : ringOffAlpha(r.t, nowMs);
    if (a <= 0) { releasing.splice(i, 1); continue; }
    drawTouchBox(g, T, r.x, r.y, { state: r.arrived ? 'fill' : 'wait', alpha: a * r.alpha });
  }
  if (tapRing) {
    if (tapRing.up == null) drawTouchBox(g, T, tapRing.x, tapRing.y);
    else {
      const fillEnd = tapRing.up + N['t-off'];
      const a = nowMs < fillEnd ? 1 : ringOffAlpha(fillEnd, nowMs);
      if (a > 0) drawTouchBox(g, T, tapRing.x, tapRing.y, { state: 'fill', alpha: a });
      else tapRing = null;
    }
  }
  for (const s of ['a', 'b']) {
    const e = emptyTaps[s];
    if (!e || nowMs < e.t) continue;
    const a = nowMs < e.t + N['t-press'] ? 1 : ringOffAlpha(e.t + N['t-press'], nowMs);
    if (a > 0) drawTouchBox(g, T, e.x, e.y, { alpha: a }); else emptyTaps[s] = null;
  }
  const markerSec = (reducedMotion() ? MARKER_MS : N['t-marker']) / 1000;
  const holdRed = T.choice.period === 'follow'; // 축 1 B: 손을 뗄 때까지 레드. A안이면 --t-period 뒤 잉크
  for (const st of active.values()) {
    if (nowMs < st.shownAt) continue;
    const e = Math.max(0, heard - st.t0);
    const eyesOn = st.eyesT != null && heard >= st.eyesT;
    const endOn = st.endT != null && heard >= st.endT;
    const answered = endOn && st.pair.play != null;
    if (eyesOn && !st.eyesSeen) { st.eyesSeen = true; logSync('eyes', st.eyesT, heard); }
    if (endOn && !st.endSeen) {
      st.endSeen = true; logSync('end', st.endT, heard);
      // 답 도착 화음이 들린 프레임(소리 먼저, 화면은 같은 프레임)에 레드를 가져간다 — 먼저 받은 손가락은 이 순간 잉크 채움
      if (answered) period.take(st.id);
    }
    if (!holdRed && period.has(st.id) && heard >= st.endT + N['t-period'] / 1000) period.drop(st.id);
    if (endOn && !answered) {
      // 기록 내 후속 응답 없음이 확정된 프레임: 대기음이 멎고 정사각은 '없다'(점선 — 축 3 B에서는 빗금 + 그 쪽 테두리)
      st.alpha = 1;
      drawSquare(g, T, 'dotted', st.x, st.y, BOX, { side: KEY[st.side] });
      boxLabel(g, st, NONE);
    } else if (answered) {
      st.alpha = 1;
      drawTouchBox(g, T, st.x, st.y, { state: period.has(st.id) ? 'red' : 'fill' });
      boxLabel(g, st, ARRIVED);
    } else {
      // 대기 맥동 0.5↔0.8(3초): 대기음 숨(사인 위상 0에서 시작)과 같은 박자 → 삼각파를 1/4 주기 앞당긴다
      st.alpha = breathAlpha(T, e * 1000 + N['t-breath'] / 4);
      drawTouchBox(g, T, st.x, st.y, { alpha: st.alpha });
    }
    // 표지(Dori 쪽만): 👀 = 정사각 위쪽 가장자리의 6px 정사각, ✅ = 바깥 8px을 감싸는 2px 테두리. 표지음과 같은 프레임에 한 번
    if (eyesOn && heard < st.eyesT + markerSec) drawMarker(g, T, 'eyes', st.x, st.y, BOX, (heard - st.eyesT) / markerSec);
    if (st.side === 'a' && answered && st.pair.done && heard < st.endT + markerSec) drawMarker(g, T, 'check', st.x, st.y, BOX, (heard - st.endT) / markerSec);
  }
  syncDom();
  requestAnimationFrame(frame);
}
function logSync(kind, audioT, shownHeard) {
  syncLog.push({ kind, audioT, shownHeard, diffMs: (shownHeard - audioT) * 1000 });
  if (syncLog.length > 50) syncLog.shift();
}

// ---------- DOM 상태(안내·알림·요약·누를 자리 정사각 둘·빈 칸) ----------
const show = (node, on) => { if (node.hidden === on) node.hidden = !on; };
let shownSummary = null;
function syncDom() {
  const first = !!P && !visitorTouched && !active.size && !warnShown && (cfg.start === 'press' || started || !!gateEl);
  // 누를 자리 정사각 둘(.touch-wait 96, 맥동): 첫 화면과, 덮개(첫 덮개·다시 듣기 5.1절 '배치·동작은 2절과 같다')가 떠 있는 동안. 덮개를 누르는 동안 멈춘다(2.3절)
  const waiting = (first || (!!P && !!gateEl)) && !(gateEl && tapRing && tapRing.up == null);
  for (const s of ['a', 'b']) show(bySide(el.rings, s), waiting && !!P && P[s].length > 0 && !(tapRing && tapRing.up != null));
  show(el.hint, first && !gateEl && !tapRing);
  show(el.idle, warnShown);
  show(el.nodata, noData);
  if (summary !== shownSummary) {
    shownSummary = summary;
    for (const s of ['a', 'b']) {
      const node = bySide(el.summary, s), line = summary && summary[s];
      node.textContent = '';
      // 문장 단위로 두 줄(design.md 11절): '원래 시간 … 놓았습니다' / '그보다 늦게 왔거나 오지 않은 답 41%'
      if (line) line.split(' · ').forEach((part, i) => { if (i) node.appendChild(document.createElement('br')); node.append(...numbered(part)); });
      show(node, !!line);
    }
  }
}
// 글 속 숫자를 .num으로(design.md 5절: 모든 숫자는 --font-num)
function numbered(text) {
  return text.split(/(\d[\d,.]*(?:초|분|시간|일|건|%|ms)?)/).map((part, i) => {
    if (i % 2 === 0) return document.createTextNode(part);
    const n = document.createElement('span'); n.className = 'num'; n.textContent = part; return n;
  });
}

// ---------- 미리보기 줄 아래 데이터 사실 줄(addendum 1.1, 6.3·6.4) · 진단(5.3) ----------
function updateMeta() {
  if (cfg.kiosk || !P) return;
  const count = (s) => NAME[s] + ' ' + P[s].length + '건' + (P[s].length && P[s].length < cfg.minCasesForPercent ? '(' + cfg.minCasesForPercent + '건 미만)' : '');
  const parts = [
    dataNote || dataLabel,
    '사례 ' + count('a') + ' · ' + count('b'),
    '답 없음 기준 ' + (cfg.rule === 'relative' ? '관계별 평균의 ' + cfg.relFactor + '배' : cfg.windowHours + '시간') + (cfg.groups ? '' : ' · 단톡 뺌'),
  ];
  if (latency) parts.push('출력 지연 ' + latency.ms + 'ms');
  const text = parts.join(' · ');
  if (el.meta.dataset.text !== text) { el.meta.dataset.text = text; el.meta.textContent = ''; el.meta.append(...numbered(text)); }
}
let frames = 0, fps = 0;
setInterval(() => { fps = frames * 2; frames = 0; }, 500);
(function countFrames() { frames++; requestAnimationFrame(countFrames); })();
function updateDiag() {
  if (q.get('diag') !== '1') return;
  el.diag.hidden = false;
  el.diag.textContent = [
    '화면 갱신 ' + fps + 'fps', '포인터 ' + active.size + '/' + N['fingers-max'],
    '오디오 ' + (K.ctx ? K.ctx.state + ' · 지연 ' + Math.round(K.latencyMs()) + 'ms' : '꺼짐'),
    '화면 꺼짐 막기 ' + K.wakeState,
    '오프라인 캐시 ' + (navigator.serviceWorker && navigator.serviceWorker.controller ? 'active' : '없음'),
    '전시 모드 ' + (cfg.kiosk ? '예' : '아니오'), '보안 출처 ' + (window.isSecureContext ? '예' : '아니오'), '배율 ' + (window.devicePixelRatio || 1),
  ].join('\n');
}

// ---------- 시작 ----------
if (!cfg.exhibit) {
  $('reset').addEventListener('click', resetSession);
  el.seed.addEventListener('change', () => buildFake(parseInt(el.seed.value, 10) || 1126));
  $('regen').addEventListener('click', () => buildFake(Math.floor(Math.random() * 1e6) + 1));
}
if (cfg.ignored.length) console.warn('[uylg] 무시한 설정: ' + cfg.ignored.join(', '));
await loadData().catch((e) => { dataNote = '기록을 읽지 못했습니다 · ' + e.message; });
if (noData) { if (!cfg.exhibit) stage.appendChild(cornerAdmin(null)); }
else if (cfg.start === 'tap') openGate();
requestAnimationFrame(frame);
setInterval(() => { updateMeta(); updateDiag(); }, 250);
if ('serviceWorker' in navigator && window.isSecureContext) {
  // 스크립트는 <html data-sw>(전시판 exhibit/은 '../sw.js' — 캐시 목록 SHELL은 하나), 없으면 sw.js. 범위는 이 화면의 폴더.
  // 공개용 빌드(tools/build-exhibit.mjs)는 전시판을 사이트 루트에 두고 data-sw를 'sw.js'로 바꾼다
  navigator.serviceWorker.register(root.dataset.sw || 'sw.js', { scope: './' }).catch((e) => console.warn('[uylg] 오프라인 캐시 등록 못 함: ' + e.message));
}

// 자동 점검용(헤드리스 브라우저)
window.__uylg = {
  get P() { return P; }, get active() { return active; }, get traces() { return traces.items; }, get viewer() { return viewer; },
  get started() { return started; }, get seed() { return seed; }, get summary() { return summary; }, get cancelled() { return cancelled; },
  get dataLabel() { return dataLabel; }, get dataSource() { return dataSource; }, get warnShown() { return warnShown; },
  get gate() { return !!gateEl; }, get noData() { return noData; }, get visitorTouched() { return visitorTouched; },
  cfg, theme: T, syncLog, kit: K, level: () => K.level(), get audioState() { return K.ctx ? K.ctx.state : 'none'; },
  pans: () => [...active.values()].map((st) => ({ side: st.side, pan: st.pan })),
  // 답을 받은 채 누르고 있는 손가락 수(화면에 그려진 것)와 레드 주인
  answered: () => [...active.values()].filter((st) => st.endSeen && st.pair.play != null).length, get red() { return period.key; },
};
