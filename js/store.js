// Хранилище: IndexedDB (запасной вариант: localStorage). Все данные держим в памяти,
// каждое изменение сразу записываем на устройство.
import { toast } from './util.js';

export const DEFAULT_SETTINGS = {
  newPerDay: 5,
  dailyLimit: 20,
  reverse: 0.2, // доля карточек в обратную сторону (русский → немецкий)
  theme: 'auto', // auto | light | dark
  tagFilter: '', // ограничить ежедневную тренировку одним тегом
};

export const state = {
  words: new Map(), // id → слово
  settings: { ...DEFAULT_SETTINGS },
  log: {}, // 'YYYY-MM-DD' → { n: ответов всего, ok: верных, daily: карточек ежедневной порции }
  seeded: false,
  seedVersion: 0, // какие наборы стартовых слов уже добавлены
};

const DB_NAME = 'deutsch-karten';
const LS_KEY = 'deutsch-karten-data';
let db = null;
let mode = 'idb';

function openDB() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('words')) d.createObjectStore('words', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error('blocked'));
  });
}

const reqP = (r) =>
  new Promise((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });

const txDone = (t) =>
  new Promise((res, rej) => {
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('abort'));
  });

export async function load() {
  try {
    if (!('indexedDB' in window)) throw new Error('no idb');
    try {
      db = await openDB();
    } catch {
      db = await openDB(); // Safari иногда падает на первой попытке
    }
    const t = db.transaction(['words', 'meta'], 'readonly');
    const [words, settings, log, seeded, seedVersion] = await Promise.all([
      reqP(t.objectStore('words').getAll()),
      reqP(t.objectStore('meta').get('settings')),
      reqP(t.objectStore('meta').get('log')),
      reqP(t.objectStore('meta').get('seeded')),
      reqP(t.objectStore('meta').get('seedVersion')),
    ]);
    applyLoaded({ words, settings, log, seeded, seedVersion });
    mode = 'idb';
  } catch (e) {
    console.warn('IndexedDB недоступна, используем localStorage', e);
    mode = 'ls';
    let data = {};
    try {
      data = JSON.parse(localStorage.getItem(LS_KEY) || '{}');
    } catch {}
    applyLoaded(data);
  }
  navigator.storage?.persist?.().catch(() => {});
}

function applyLoaded({ words, settings, log, seeded, seedVersion }) {
  state.words = new Map();
  (words || [])
    .slice()
    .sort((a, b) => (a.created || 0) - (b.created || 0))
    .forEach((w) => state.words.set(w.id, w));
  state.settings = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  state.log = log && typeof log === 'object' ? log : {};
  state.seeded = !!seeded;
  // до появления версий был только набор 1
  state.seedVersion = Number(seedVersion) || (seeded ? 1 : 0);
}

let lsTimer = null;
function saveLS() {
  clearTimeout(lsTimer);
  lsTimer = setTimeout(() => {
    try {
      localStorage.setItem(
        LS_KEY,
        JSON.stringify({
          words: [...state.words.values()],
          settings: state.settings,
          log: state.log,
          seeded: state.seeded,
          seedVersion: state.seedVersion,
        })
      );
    } catch (e) {
      toast('Не удалось сохранить данные');
    }
  }, 50);
  return Promise.resolve();
}

function fail(e) {
  console.error(e);
  toast('Не удалось сохранить изменения');
}

export function saveWords(arr) {
  for (const w of arr) state.words.set(w.id, w);
  if (mode === 'ls') return saveLS();
  const t = db.transaction('words', 'readwrite');
  const s = t.objectStore('words');
  for (const w of arr) s.put(w);
  return txDone(t).catch(fail);
}

export function removeWords(ids) {
  for (const id of ids) state.words.delete(id);
  if (mode === 'ls') return saveLS();
  const t = db.transaction('words', 'readwrite');
  const s = t.objectStore('words');
  for (const id of ids) s.delete(id);
  return txDone(t).catch(fail);
}

export function saveMeta(key, value) {
  state[key] = value;
  if (mode === 'ls') return saveLS();
  const t = db.transaction('meta', 'readwrite');
  t.objectStore('meta').put(value, key);
  return txDone(t).catch(fail);
}

export const saveSettings = () => saveMeta('settings', state.settings);
export const saveLog = () => saveMeta('log', state.log);

export const allWords = () => [...state.words.values()];

export function allTags() {
  const set = new Set();
  for (const w of state.words.values()) for (const t of w.tags || []) set.add(t);
  return [...set].sort((a, b) => a.localeCompare(b, 'ru'));
}
