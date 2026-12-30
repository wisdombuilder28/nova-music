const DB_NAME = "nova-music-db";
const DB_VERSION = 1;

export function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("songs")) {
        const store = db.createObjectStore("songs", { keyPath: "id" });
        store.createIndex("dateAdded", "dateAdded");
        store.createIndex("lastPlayed", "lastPlayed");
      }
      if (!db.objectStoreNames.contains("audioFiles")) db.createObjectStore("audioFiles", { keyPath: "id" });
      if (!db.objectStoreNames.contains("settings")) db.createObjectStore("settings", { keyPath: "key" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function getAllSongs() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const req = db.transaction("songs").objectStore("songs").getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getAudio(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const req = db.transaction("audioFiles").objectStore("audioFiles").get(id);
    req.onsuccess = () => resolve(req.result?.blob || null);
    req.onerror = () => reject(req.error);
  });
}

export async function saveSong(song, blob) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["songs", "audioFiles"], "readwrite");
    tx.objectStore("songs").put(song);
    tx.objectStore("audioFiles").put({ id: song.id, blob });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function updateSong(song) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("songs", "readwrite");
    tx.objectStore("songs").put(song);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

export async function removeAll() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["songs", "audioFiles"], "readwrite");
    tx.objectStore("songs").clear();
    tx.objectStore("audioFiles").clear();
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

export async function getUsage() {
  if (!navigator.storage?.estimate) return "Storage estimate unavailable";
  const { usage = 0, quota = 0 } = await navigator.storage.estimate();
  return `${formatBytes(usage)} used · ${formatBytes(quota)} available quota`;
}
export function formatBytes(bytes) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 3);
  return `${(bytes / 1024 ** i).toFixed(i ? 1 : 0)} ${units[i]}`;
}
