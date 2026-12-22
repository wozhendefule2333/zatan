// 用户导入的谱：存在他自己浏览器的 IndexedDB 里，不上传。
// 一条记录 = { id, kind: 'file' | 'text', name, title, bytes | text, track, savedAt }
// 库名是早期的拼写，不要改：改了，已经存下的谱就找不到了
const DB = 'zadan', STORE = 'tabs';
let dbP = null;

function open() {
  return (dbP ||= new Promise((res, rej) => {
    const rq = indexedDB.open(DB, 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore(STORE, { keyPath: 'id' });
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
    rq.onblocked = () => rej(new Error('blocked'));
  }).catch((e) => { dbP = null; throw e; }));
}

async function run(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, mode);
    const rq = fn(tx.objectStore(STORE));
    tx.oncomplete = () => res(rq.result);
    tx.onerror = tx.onabort = () => rej(tx.error || new Error('存储失败'));
  });
}

/** 所有存过的谱，最近导入的在前 */
export async function listTabs() {
  const all = await run('readonly', (s) => s.getAll());
  return all.sort((a, b) => b.savedAt - a.savedAt);
}
export const putTab = (t) => run('readwrite', (s) => s.put(t));
export const removeTab = (id) => run('readwrite', (s) => s.delete(id));

/** 同一份谱再导入一次就覆盖原来那条：id 由内容算出（FNV-1a） */
export function tabId(data) {
  const b = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  let h = 0x811c9dc5;
  for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 0x01000193);
  return (h >>> 0).toString(36) + '-' + b.length.toString(36);
}

/** 请浏览器别在空间紧张时清掉这些谱（拿不到也不影响使用） */
export function askPersist() {
  try { navigator.storage?.persist?.().catch(() => {}); } catch { /* 老浏览器没有 */ }
}
