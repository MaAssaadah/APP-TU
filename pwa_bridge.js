(function () {
  const GAS_API_URL = 'https://script.google.com/macros/s/AKfycbx_xMVpg1T1Q_3s0uE5IEo1TixmjCB5GJ8djCnQtsja_iZa9nDOavKx3o47778VQNpQTA/exec';
  const GAS_API_KEY = 'GANTI_DENGAN_KUNCI_RAHASIA_ANDA';

  const CACHE_DATA_KEY = 'simtu_cache_data_v1';
  const QUEUE_KEY = 'simtu_sync_queue_v1';

  const MUTATING_ACTIONS = new Set([
    'saveSettings',
    'tambahTransaksi',
    'editTransaksi',
    'hapusTransaksi',
    'tambahSurat',
    'simpanSiswa',
    'importSiswaCsv',
    'naikKelasMassal',
    'simpanUser'
  ]);

  function readQueue() {
    try {
      return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
    } catch (_) {
      return [];
    }
  }

  function writeQueue(list) {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(list));
  }

  function saveCachedAppData(data) {
    try {
      localStorage.setItem(CACHE_DATA_KEY, JSON.stringify({
        savedAt: Date.now(),
        data
      }));
    } catch (_) {}
  }

  function loadCachedAppData() {
    try {
      const raw = JSON.parse(localStorage.getItem(CACHE_DATA_KEY) || 'null');
      return raw ? raw.data : null;
    } catch (_) {
      return null;
    }
  }

  async function callApi(action, data) {
    const res = await fetch(GAS_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        apiKey: GAS_API_KEY,
        action,
        data: data || {}
      })
    });
    const json = await res.json();
    if (!json.ok) {
      throw new Error(json.error || 'Permintaan API gagal.');
    }
    if (action === 'getAppData' && json.data) {
      saveCachedAppData(json.data);
    }
    return json.data;
  }

  async function flushQueue() {
    if (!navigator.onLine) return { flushed: 0, remaining: readQueue().length };
    const queue = readQueue();
    if (!queue.length) return { flushed: 0, remaining: 0 };

    const remaining = [];
    let flushed = 0;

    for (const item of queue) {
      try {
        await callApi(item.action, item.data);
        flushed++;
      } catch (_) {
        remaining.push(item);
      }
    }

    writeQueue(remaining);
    if (flushed > 0) {
      try {
        await callApi('getAppData', {});
      } catch (_) {}
      window.dispatchEvent(new CustomEvent('simtu:synced', { detail: { flushed, remaining: remaining.length } }));
    }
    return { flushed, remaining: remaining.length };
  }

  function createRunner() {
    let successCb = null;
    let failureCb = null;

    const proxy = new Proxy({}, {
      get(_, action) {
        return function (...args) {
          const payloadMap = {
            loginUser: () => ({ username: args[0], password: args[1] }),
            getAppData: () => ({}),
            saveSettings: () => ({ settings: args[0], actor: args[1] }),
            tambahTransaksi: () => ({ trx: args[0], actor: args[1] }),
            editTransaksi: () => ({ trx: args[0], actor: args[1] }),
            hapusTransaksi: () => ({ id: args[0], petugas: args[1] }),
            tambahSurat: () => ({ surat: args[0], actor: args[1] }),
            simpanSiswa: () => ({ student: args[0], actor: args[1] }),
            importSiswaCsv: () => ({ rows: args[0], actor: args[1] }),
            naikKelasMassal: () => ({ actor: args[0] }),
            simpanUser: () => ({ user: args[0], actor: args[1] })
          };
          const data = (payloadMap[action] || (() => args[0] || {}))();

          const run = async () => {
            try {
              if (navigator.onLine) {
                await flushQueue();
                const out = await callApi(action, data);
                if (successCb) successCb(out);
                return;
              }

              if (action === 'getAppData') {
                const cached = loadCachedAppData();
                if (cached) {
                  if (successCb) successCb(cached);
                  return;
                }
                throw new Error('Mode offline: belum ada data cache tersimpan.');
              }

              if (MUTATING_ACTIONS.has(action)) {
                const q = readQueue();
                q.push({ action, data, queuedAt: Date.now() });
                writeQueue(q);
                if (successCb) successCb({ queuedOffline: true, queueCount: q.length });
                return;
              }

              throw new Error('Perangkat sedang offline.');
            } catch (err) {
              if (failureCb) failureCb(err);
            }
          };

          run();
        };
      }
    });

    proxy.withSuccessHandler = function (cb) {
      successCb = cb;
      return proxy;
    };
    proxy.withFailureHandler = function (cb) {
      failureCb = cb;
      return proxy;
    };
    return proxy;
  }

  window.google = window.google || {};
  window.google.script = window.google.script || {};
  Object.defineProperty(window.google.script, 'run', {
    configurable: true,
    get: createRunner
  });

  window.SIMTU_PWA = {
    flushQueue,
    getQueueCount: () => readQueue().length,
    getCachedAppData: loadCachedAppData
  };

  window.addEventListener('online', () => {
    flushQueue();
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
})();
