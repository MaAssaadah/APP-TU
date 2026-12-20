(function () {
  const GAS_API_URL = 'https://script.google.com/macros/s/AKfycbxhdIhMmbPbfihP0XrINjzPuzOctC-SHzh7hITbixZgYHMx1H9OuBy5nqYr_UK4qc97/exec';
  const GAS_API_KEY = 'masuk_123';

  const DATA_KEY = 'simtu_data_cache_v3';
  const QUEUE_KEY = 'simtu_queue_v3';

  const MUTATIONS = new Set([
    'saveSettings', 'tambahTransaksi', 'editTransaksi', 'hapusTransaksi',
    'tambahSurat', 'simpanSiswa', 'simpanUser'
  ]);

  function getQueue() {
    try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch (_) { return []; }
  }
  function setQueue(q) {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
  }
  function saveData(data) {
    try { localStorage.setItem(DATA_KEY, JSON.stringify(data)); } catch (_) {}
  }
  function loadData() {
    try { return JSON.parse(localStorage.getItem(DATA_KEY) || 'null'); } catch (_) { return null; }
  }

  async function postGas(action, data) {
    const res = await fetch(GAS_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ apiKey: GAS_API_KEY, action, data: data || {} })
    });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch (_) { throw new Error('Respons API bukan JSON.'); }
    if (!json.ok) throw new Error(json.error || 'Permintaan API gagal.');
    if (action === 'getAppData' && json.data) saveData(json.data);
    return json.data;
  }

  async function syncQueue() {
    if (!navigator.onLine) return;
    const q = getQueue();
    if (!q.length) return;
    const sisa = [];
    for (const item of q) {
      try { await postGas(item.action, item.data); } catch (_) { sisa.push(item); }
    }
    setQueue(sisa);
    if (!sisa.length) {
      try { await postGas('getAppData', {}); } catch (_) {}
      window.dispatchEvent(new Event('simtu:synced'));
    }
  }

  function createRunner() {
    let onOk = null;
    let onErr = null;
    const proxy = new Proxy({}, {
      get(_, action) {
        return function (...args) {
          const map = {
            loginUser: () => ({ username: args[0], password: args[1] }),
            getAppData: () => ({}),
            saveSettings: () => ({ settings: args[0], actor: args[1] }),
            tambahTransaksi: () => ({ trx: args[0], actor: args[1] }),
            editTransaksi: () => ({ trx: args[0], actor: args[1] }),
            hapusTransaksi: () => ({ id: args[0], petugas: args[1] }),
            tambahSurat: () => ({ surat: args[0], actor: args[1] }),
            simpanSiswa: () => ({ student: args[0], actor: args[1] }),
            simpanUser: () => ({ user: args[0], actor: args[1] })
          };
          const payload = (map[action] || (() => args[0] || {}))();

          (async () => {
            try {
              if (navigator.onLine) {
                await syncQueue();
                const out = await postGas(action, payload);
                if (onOk) onOk(out);
                return;
              }
              if (action === 'getAppData') {
                const cached = loadData();
                if (cached) { if (onOk) onOk(cached); return; }
              }
              if (MUTATIONS.has(action)) {
                const q = getQueue();
                q.push({ action, data: payload });
                setQueue(q);
                if (onOk) onOk({ queuedOffline: true, queueCount: q.length });
                return;
              }
              throw new Error('Offline.');
            } catch (err) {
              if (action === 'getAppData') {
                const cached = loadData();
                if (cached && onOk) { onOk(cached); return; }
              }
              if (onErr) onErr(err);
            }
          })();
        };
      }
    });
    proxy.withSuccessHandler = cb => { onOk = cb; return proxy; };
    proxy.withFailureHandler = cb => { onErr = cb; return proxy; };
    return proxy;
  }

  window.google = window.google || {};
  window.google.script = window.google.script || {};
  Object.defineProperty(window.google.script, 'run', { configurable: true, get: createRunner });

  window.SIMTU_PWA = {
    syncQueue,
    getQueueCount: () => getQueue().length,
    getCachedData: loadData,
    saveCachedData: saveData
  };

  window.addEventListener('online', syncQueue);
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
})();
