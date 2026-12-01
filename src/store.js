// 이 기기 안에만 두는 것(브라우저 전용). 네트워크로 보내지 않는다.
//   - 가져온 기록(익명 내부 형식 uylg/1): IndexedDB 'uylg' / 'kv' / 'dataset'. 원본 파일은 저장하지 않는다.
//   - 관객 기록(설정 visitorLog를 켰을 때만): localStorage 'uylg.visits' — 날짜·쪽·버틴 시간·결과만.
(function (global) {
  'use strict';
  const DB = 'uylg', STORE = 'kv';

  function open() {
    return new Promise((resolve, reject) => {
      if (!global.indexedDB) { reject(new Error('이 브라우저는 IndexedDB를 쓸 수 없습니다')); return; }
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function tx(mode, fn) {
    const db = await open();
    try {
      return await new Promise((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const r = fn(t.objectStore(STORE));
        t.oncomplete = () => resolve(r && 'result' in r ? r.result : undefined);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      });
    } finally { db.close(); }
  }
  const getDataset = () => tx('readonly', (s) => s.get('dataset'));
  const putDataset = (ds) => tx('readwrite', (s) => s.put(ds, 'dataset'));
  const clearDataset = () => tx('readwrite', (s) => s.delete('dataset'));

  // ---------- 관객 기록(익명, 기기 안) ----------
  const VISITS = 'uylg.visits', VISITS_MAX = 20000;
  function readVisits() { try { return JSON.parse(localStorage.getItem(VISITS) || '[]'); } catch (_) { return []; } }
  function addVisit(v) {
    const list = readVisits();
    list.push(v);
    if (list.length > VISITS_MAX) list.splice(0, list.length - VISITS_MAX);
    try { localStorage.setItem(VISITS, JSON.stringify(list)); } catch (_) { /* 저장 공간 부족: 기록하지 않는다 */ }
  }
  function clearVisits() { localStorage.removeItem(VISITS); }

  // ---------- 작품이 열 기록 고르기 ----------
  // tools/import.js가 만든 data/local-data.js (git에 올리지 않음). 다른 폴더의 화면(exhibit/)은 <html data-local-data="../data/local-data.js">
  function loadLocalScript() {
    return new Promise((resolve) => {
      if (global.UYLG_LOCAL_DATA) { resolve(global.UYLG_LOCAL_DATA); return; }
      const s = document.createElement('script');
      s.src = document.documentElement.dataset.localData || 'data/local-data.js';
      s.onload = () => resolve(global.UYLG_LOCAL_DATA || null);
      s.onerror = () => resolve(null);
      document.head.appendChild(s);
    });
  }
  const LABEL = { device: '이 기기의 기록', local: 'data/local-data.js' }; // 데이터 출처 표지 글(design-addendum 1.3)
  // source: fake | local | device | auto(이 기기 → local). 못 찾으면 { ds: null, notes }
  // accept(ds)가 오류를 던지면(형식 오류, 사례 0건) 다음 후보로 넘어간다.
  async function pickDataset(source, accept) {
    const order = source === 'auto' ? ['device', 'local'] : source === 'fake' ? [] : [source];
    const notes = [];
    for (const src of order) {
      try {
        const ds = src === 'device' ? await getDataset() : await loadLocalScript();
        if (!ds) { notes.push(src === 'device' ? '이 기기에 불러온 기록 없음' : 'data/local-data.js 없음'); continue; }
        if (accept) accept(ds, LABEL[src], src);
        return { ds, label: LABEL[src], source: src, notes };
      } catch (e) { notes.push(LABEL[src] + ': ' + e.message); }
    }
    return { ds: null, notes };
  }

  (global.UYLG = global.UYLG || {}).store = { getDataset, putDataset, clearDataset, readVisits, addVisit, clearVisits, loadLocalScript, pickDataset };
})(window);
