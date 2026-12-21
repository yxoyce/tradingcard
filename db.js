// 資料庫（IndexedDB）相關的程式都放在這裡
const DB_NAME = 'photocard-book';
const DB_VERSION = 1; // 以後要新增「資料表」時才需要加 1；卡片新增欄位不用

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = request.result;
      // 用版本號分段升級，舊資料會保留
      if (event.oldVersion < 1) {
        db.createObjectStore('cards', { keyPath: 'id' });
        db.createObjectStore('members', { keyPath: 'id' });
        const types = db.createObjectStore('types', { keyPath: 'id' });
        db.createObjectStore('works', { keyPath: 'id' });

        const now = Date.now();
        types.add({ id: 'type-selfie', name: '自拍', createdAt: now });
        types.add({ id: 'type-photobook', name: '寫真', createdAt: now + 1 });
        types.add({ id: 'type-other', name: '其他', createdAt: now + 2 });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

// 讀出某張資料表的全部資料
async function dbGetAll(storeName) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const request = db.transaction(storeName).objectStore(storeName).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// 一次存入多筆：全部成功，或全部不存
async function dbPutMany(storeName, records) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    records.forEach((record) => tx.objectStore(storeName).put(record));
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}

async function dbDelete(storeName, id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(id);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}

// 產生不重複的編號
function newId() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

// 用備份內容取代全部資料：全部成功才算數，失敗就維持原狀
async function dbReplaceAll(data) {
  const db = await openDB();
  const names = ['cards', 'members', 'types', 'works'];
  return new Promise((resolve, reject) => {
    const tx = db.transaction(names, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    try {
      names.forEach((name) => {
        const store = tx.objectStore(name);
        store.clear();
        data[name].forEach((record) => store.put(record));
      });
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}
