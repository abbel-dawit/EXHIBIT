// One-time fresh start. When EPOCH changes, every device clears what earlier versions stored:
// unlocked posters and their certificates, downloaded artwork files, the account and sync link,
// likes, order details and the locked-account vault. Only the light/dark choice is kept.
// This module is imported first by app.js, so it runs before anything reads that storage.
const EPOCH = '2026-12-fresh-start';
const KEY = 'ex-epoch';
const KEEP = new Set([KEY, 'ex-theme', 'gh-theme', 'theme']);

function needsReset() {
  try { return localStorage.getItem(KEY) !== EPOCH; } catch { return false; }
}

async function wipe() {
  try {
    for (const k of Object.keys(localStorage)) if (!KEEP.has(k)) localStorage.removeItem(k);
  } catch {}
  // IndexedDB: collection (certificates), assets, recognition cache, settings
  await new Promise(resolve => {
    try {
      const r = indexedDB.deleteDatabase('golden-hour');
      r.onsuccess = r.onerror = r.onblocked = () => resolve();
      setTimeout(resolve, 3000);
    } catch { resolve(); }
  });
  // downloaded artwork files kept by the service worker
  try { for (const n of await caches.keys()) if (n.startsWith('gh-art')) await caches.delete(n); } catch {}
  try { localStorage.setItem(KEY, EPOCH); } catch {}
}

const fresh = needsReset();
// localStorage is cleared synchronously right here, before account.js reads it
if (fresh) { try { for (const k of Object.keys(localStorage)) if (!KEEP.has(k)) localStorage.removeItem(k); } catch {} }
/** Resolves once the fresh start (if any) has finished. boot() waits for it before opening storage. */
export const resetDone = fresh ? wipe() : Promise.resolve();
export const wasReset = fresh;
