// Модель слова: создание, очистка входных данных, отображение форм.
import { uid, isDateStr } from './util.js';

export const TYPE_LABEL = { noun: 'Существительное', verb: 'Глагол', other: 'Другое' };
export const ARTICLES = ['der', 'die', 'das'];
export const AUX = ['haben', 'sein', 'both'];

export function blankWord(type = 'noun') {
  const now = Date.now();
  return {
    id: uid(),
    type,
    de: '',
    article: '',
    plural: '',
    ru: '',
    example: '',
    tags: [],
    praesens: '',
    praeteritum: '',
    partizip: '',
    aux: 'haben',
    separable: false,
    reflexive: false,
    government: '',
    box: 0,
    due: null,
    introduced: null,
    lastSeen: null,
    right: 0,
    wrong: 0,
    lastWrong: null,
    created: now,
    updated: now,
    seed: false,
  };
}

const str = (v, max = 500) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim().slice(0, max));
const int = (v, min, max, def) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : def;
};

export function cleanTags(tags) {
  const arr = Array.isArray(tags) ? tags : String(tags ?? '').split(/[,|]/);
  const out = [];
  for (const t of arr) {
    const s = str(t, 40).toLowerCase();
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

// Приводит произвольный объект (например, из JSON-файла) к корректному слову.
// Возвращает null, если слово непригодно.
export function normalizeWord(raw, { keepProgress = true } = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const w = blankWord(['noun', 'verb', 'other'].includes(raw.type) ? raw.type : 'other');
  w.de = str(raw.de, 120);
  w.ru = str(raw.ru, 300);
  if (!w.de || !w.ru) return null;
  if (typeof raw.id === 'string' && raw.id.length <= 64) w.id = raw.id;
  w.article = ARTICLES.includes(raw.article) ? raw.article : '';
  if (w.type === 'noun' && !w.article) return null;
  if (w.type !== 'noun') w.article = '';
  w.plural = w.type === 'noun' ? str(raw.plural, 120) : '';
  w.example = str(raw.example, 500);
  w.tags = cleanTags(raw.tags);
  if (w.type === 'verb') {
    w.praesens = str(raw.praesens, 80);
    w.praeteritum = str(raw.praeteritum, 80);
    w.partizip = str(raw.partizip, 80);
    w.aux = AUX.includes(raw.aux) ? raw.aux : 'haben';
    w.separable = !!raw.separable;
    w.reflexive = !!raw.reflexive;
    w.government = str(raw.government, 120);
  }
  w.seed = !!raw.seed;
  if (Number.isFinite(raw.created)) w.created = raw.created;
  if (Number.isFinite(raw.updated)) w.updated = raw.updated;
  if (keepProgress) {
    w.box = int(raw.box, 0, 5, 0);
    w.due = w.box > 0 && isDateStr(raw.due) ? raw.due : null;
    if (w.box > 0 && !w.due) w.box = 0;
    w.introduced = isDateStr(raw.introduced) ? raw.introduced : null;
    w.lastSeen = isDateStr(raw.lastSeen) ? raw.lastSeen : null;
    w.right = int(raw.right, 0, 1e6, 0);
    w.wrong = int(raw.wrong, 0, 1e6, 0);
    w.lastWrong = isDateStr(raw.lastWrong) ? raw.lastWrong : null;
  }
  return w;
}

// Ключ для поиска дубликатов: слово без артикля и «sich», без учёта регистра.
// Существительные отделены от остальных (das Essen ≠ essen).
export function keyFor(type, de) {
  const s = String(de ?? '')
    .trim()
    .toLowerCase()
    .replace(/^(der|die|das)\s+/, '')
    .replace(/^sich\s+/, '')
    .replace(/\s+/g, ' ');
  return (type === 'noun' ? 'n:' : 'w:') + s;
}
export const wordKey = (w) => keyFor(w.type, w.de);

export function displayDe(w) {
  if (w.type === 'noun') return `${w.article} ${w.de}`.trim();
  if (w.type === 'verb' && w.reflexive) return `sich ${w.de}`;
  return w.de;
}

// «bewirbt» → «bewirbt sich», «zieht an» → «zieht sich an»
export function withSich(form, w) {
  if (!w.reflexive || !form) return form;
  const parts = form.split(' ');
  parts.splice(1, 0, 'sich');
  return parts.join(' ');
}

export function auxWord(aux) {
  return aux === 'sein' ? 'ist' : aux === 'both' ? 'hat/ist' : 'hat';
}

export function praesensStr(w) {
  return w.praesens ? withSich(w.praesens, w) : '';
}
export function praeteritumStr(w) {
  return w.praeteritum ? withSich(w.praeteritum, w) : '';
}
export function perfektStr(w) {
  if (!w.partizip) return '';
  return `${auxWord(w.aux)}${w.reflexive ? ' sich' : ''} ${w.partizip}`;
}

export function pluralStr(w) {
  if (!w.plural) return '';
  if (w.plural === '—' || /^нет/i.test(w.plural)) return 'нет мн. ч.';
  return `die ${w.plural}`;
}

export function speakText(w) {
  return displayDe(w);
}

export function hasForms(w) {
  return w.type === 'verb' && !!(w.praesens && w.praeteritum && w.partizip);
}
