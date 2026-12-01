// 작품 설정 한 곳: 작가가 고를 값과 그 기본값. 근거는 README '설정'.
// 바꾸는 방법 셋(뒤가 앞을 이긴다):
//   1) 아래 DEFAULTS를 고친다(저장소에 남는 기본값)
//   2) compare.html·import.html에서 '이 기기에 저장'(그 기기 브라우저에만, localStorage 'uylg.settings')
//   3) 주소 뒤에 ?키=값 (예: index.html?rule=relative&groups=0&copy=plain)
// 디자인 값(색·글자·팬 폭·숨 주기·경고 시간)은 여기가 아니라 styles/theme.css에 있다.
// 브라우저(window.UYLG.config)와 Node(require) 모두에서 쓴다.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.UYLG = root.UYLG || {}).config = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DEFAULTS = {
    // ---- 작품의 틀 ----
    ratio: 20,             // 실제 1분 = 3초(20배 압축). 두 쪽 같음
    // 손가락 수(--fingers-max)·흔적 상한(--trace-max)·요약까지(--t-summary)·무입력 비우기(--idle-reset, --idle-warn)는 디자인 토큰(styles/theme.css)
    viewerMax: 400,        // 한 관객 세션에서 기억하는 누르기 수 상한(하루 종일 켜 둘 때 메모리)

    // ---- 기록 해석(2단계, compare.html에서 나란히 비교) ----
    rule: 'fixed',         // 'fixed' = 고정 창(windowHours) 안에 답 없으면 '답 없음'
                           // 'relative' = 관계(방·스레드)별 평균 응답 지연 × relFactor (Kalman 외 2006)
    windowHours: 24,
    relFactor: 10,
    relMinMinutes: 10,     // 상대 규칙 창의 하한(평균이 아주 짧은 관계에서 창이 몇 분이 되지 않게)
    relMaxDays: 7,         // 상대 규칙 창의 상한이자 평균을 잴 때 보는 범위
    groups: true,          // 단톡 포함. false면 1:1 방만
    days: 0,               // 0 = 기록 전부. N = 두 기록 중 늦게 끝난 쪽 끝에서 N일 안에 보낸 말만
    from: '',              // 'YYYY-MM-DD'(KST) 이후에 보낸 말만. 비우면 제한 없음
    to: '',                // 'YYYY-MM-DD'(KST) 이전(그날 포함)에 보낸 말만
    minCasesForPercent: 20,// 한쪽 사례가 이보다 적으면 요약에서 %가 아니라 'n건 중 k건'으로 말한다

    // ---- 소리 ----
    drone: 'breath',       // 대기음: 'breath'(옥타브 배음 + 느린 숨, 기본) | 'classic'(1단계 톱니·삼각파)

    // ---- 전시(docs/design-addendum.md 10절 결정 5·6·11) ----
    kiosk: false,          // 전시 모드: 작품 화면만. 주소 ?kiosk=1 또는 홈 화면 앱(src/kiosk.js가 판정해 resolve에 넘긴다)
    data: '',              // '' = 전시 모드면 auto, 아니면 fake. 'auto' = 이 기기 → data/local-data.js(가짜로 대신 열지 않음)
    start: 'tap',          // 첫 덮개: 'tap' = '한 번 톡 쳐 보세요' → 작품 안내 두 단계(iPadOS는 뗄 때만 소리를 켠다)
                           //          'press' = 덮개 없이 첫 누름에 바로 시작(설치 기기에서 pointerdown에 오디오가 켜질 때만)
    kioskFake: false,      // 전시 모드에서 기록이 없을 때: false = '기록이 없습니다' 안내(6.1절), true = 가짜 데이터로 열고 첫 덮개에 점선 표지(2.4절)
    visitorLog: false,     // 관객이 버틴 시간을 이 기기 안에만 익명 집계(작가 결정 전까지 끔)
    seed: 1126,            // 가짜 데이터 시드
  };
  const CHOICES = {
    rule: ['fixed', 'relative'], drone: ['breath', 'classic'], start: ['tap', 'press'],
    data: ['', 'fake', 'local', 'device', 'auto'],
  };
  // 기기에 저장할 수 있는 키(작가 결정 값). 틀·시험용 값은 저장하지 않는다.
  const SAVEABLE = ['rule', 'windowHours', 'relFactor', 'relMinMinutes', 'relMaxDays', 'groups', 'days', 'from', 'to',
    'minCasesForPercent', 'drone', 'visitorLog'];
  const STORAGE_KEY = 'uylg.settings';

  function coerce(key, raw) {
    const d = DEFAULTS[key];
    if (typeof d === 'boolean') {
      if (raw === true || raw === false) return raw;
      const s = String(raw).toLowerCase();
      if (['1', 'true', 'yes', 'on', ''].includes(s)) return true;
      if (['0', 'false', 'no', 'off'].includes(s)) return false;
      return undefined;
    }
    if (typeof d === 'number') { const n = Number(raw); return Number.isFinite(n) && n >= 0 ? n : undefined; }
    const s = String(raw);
    if (CHOICES[key] && !CHOICES[key].includes(s)) return undefined;
    if ((key === 'from' || key === 'to') && s && !/^\d{4}-\d{2}-\d{2}$/.test(s)) return undefined;
    return s;
  }

  // saved: 기기에 저장된 객체(없으면 null), search: location.search 문자열,
  // env.kiosk: 브라우저가 판정한 전시 모드(src/kiosk.js — 홈 화면 앱이면 주소에 ?kiosk가 없어도 켠다)
  // env.exhibit: 관객용 전시판(exhibit/index.html). 저장소 기본값(DEFAULTS)만 쓴다 — 기기 저장값·주소 뒤 ?키=값은 읽지 않고,
  //   늘 전시 모드, 기록은 data/local-data.js(전시장 서버의 실제 기록)만
  function resolve(search, saved, env) {
    const exhibit = !!(env && env.exhibit);
    const cfg = Object.assign({}, DEFAULTS);
    const ignored = [];
    if (!exhibit && saved && typeof saved === 'object') {
      for (const k of SAVEABLE) if (k in saved) { const v = coerce(k, saved[k]); if (v !== undefined) cfg[k] = v; }
    }
    const params = new URLSearchParams(exhibit ? '' : search || '');
    for (const [k, raw] of params) {
      if (!(k in DEFAULTS)) continue;
      const v = coerce(k, raw);
      if (v === undefined) ignored.push(k + '=' + raw); else cfg[k] = v;
    }
    if (exhibit) { cfg.kiosk = true; cfg.data = 'local'; }
    else if (env && typeof env.kiosk === 'boolean') cfg.kiosk = env.kiosk;
    if (!cfg.data) cfg.data = cfg.kiosk ? 'auto' : 'fake';
    cfg.exhibit = exhibit;
    cfg.ignored = ignored;
    return cfg;
  }

  // 짝짓기(src/cases.js)에 넘길 값
  const DAY_MS = 86400000;
  function kstDayStart(ymd) { const [y, m, d] = ymd.split('-').map(Number); return Date.UTC(y, m - 1, d) - 9 * 3600000; }
  function caseOpts(cfg) {
    return {
      rule: cfg.rule,
      windowMs: cfg.windowHours * 3600000,
      relFactor: cfg.relFactor,
      relMinMs: cfg.relMinMinutes * 60000,
      relMaxMs: cfg.relMaxDays * DAY_MS,
      includeGroups: cfg.groups,
      days: cfg.days,
      fromMs: cfg.from ? kstDayStart(cfg.from) : null,
      toMs: cfg.to ? kstDayStart(cfg.to) + DAY_MS : null,
    };
  }

  function loadSaved(storage) {
    try { const s = storage && storage.getItem(STORAGE_KEY); return s ? JSON.parse(s) : null; } catch (_) { return null; }
  }
  function save(storage, values) {
    const out = {};
    for (const k of SAVEABLE) if (k in values) { const v = coerce(k, values[k]); if (v !== undefined) out[k] = v; }
    storage.setItem(STORAGE_KEY, JSON.stringify(out));
    return out;
  }
  // 설정 → 주소 뒤에 붙일 문자열(기본값과 같은 것은 뺀다)
  function toSearch(values, keys) {
    const p = new URLSearchParams();
    for (const k of keys || SAVEABLE) {
      if (!(k in values) || values[k] === DEFAULTS[k]) continue;
      p.set(k, typeof values[k] === 'boolean' ? (values[k] ? '1' : '0') : String(values[k]));
    }
    const s = p.toString();
    return s ? '?' + s : '';
  }

  return { DEFAULTS, CHOICES, SAVEABLE, STORAGE_KEY, resolve, caseOpts, loadSaved, save, toSearch, kstDayStart };
});
