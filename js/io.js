// Импорт (JSON, CSV, TXT, вставленный текст) и экспорт.
import { state, saveWords, saveLog, allWords } from './store.js';
import { blankWord, normalizeWord, wordKey, cleanTags, ARTICLES } from './model.js';
import { conjugate, splitPerfekt, looksLikeRuVerb } from './verbs.js';
import { uid, isDateStr, todayStr } from './util.js';
import { seedWords } from './seed.js';

// ---------- Разбор строк ----------

export function detectDelim(line) {
  if (line.includes('\t')) return '\t';
  if (line.includes(';')) return ';';
  if (line.includes(',')) return ',';
  return null;
}

// Делит строку по разделителю с учётом кавычек ("a; b"; c)
export function splitLine(line, delim) {
  if (!delim) return [line.trim()];
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = false;
      } else cur += c;
    } else if (c === '"' && cur.trim() === '') {
      q = true;
      cur = '';
    } else if (c === delim) {
      out.push(cur.trim());
      cur = '';
    } else cur += c;
  }
  out.push(cur.trim());
  return out;
}

const ALIASES = {
  type: ['type', 'тип', 'wortart'],
  article: ['article', 'артикль', 'artikel'],
  word: ['word', 'de', 'german', 'deutsch', 'слово', 'немецкий', 'wort', 'немецкое слово'],
  plural: ['plural', 'pl', 'pl.', 'мн.ч.', 'мн. ч.', 'мн.ч', 'множественное', 'множественное число'],
  translation: ['translation', 'ru', 'russian', 'перевод', 'русский', 'übersetzung'],
  example: ['example', 'пример', 'beispiel'],
  tags: ['tags', 'tag', 'теги', 'тег', 'папка'],
  praesens: ['praesens', 'präsens', 'er', 'er/sie/es', 'presens'],
  praeteritum: ['praeteritum', 'präteritum', 'prät', 'prät.', 'prateritum'],
  partizip: ['partizip', 'partizip ii', 'partizip2', 'partizip 2', 'perfekt'],
  aux: ['aux', 'hilfsverb', 'вспомогательный', 'вспомогательный глагол'],
  separable: ['separable', 'отделяемый', 'trennbar'],
  reflexive: ['reflexive', 'возвратный', 'reflexiv'],
  government: ['government', 'управление', 'rektion'],
};

function mapHeader(cells) {
  const map = {};
  cells.forEach((c, i) => {
    const name = c.trim().toLowerCase();
    for (const [field, names] of Object.entries(ALIASES)) {
      if (names.includes(name) && !(field in map)) map[field] = i;
    }
  });
  return 'word' in map && 'translation' in map ? map : null;
}

function parseType(s) {
  const t = String(s || '').trim().toLowerCase();
  if (!t) return null;
  if (['noun', 'n', 'сущ', 'сущ.', 'существительное', 'substantiv', 'nomen'].includes(t)) return 'noun';
  if (['verb', 'v', 'глаг', 'глаг.', 'глагол'].includes(t)) return 'verb';
  if (['other', 'o', 'другое', 'др', 'др.'].includes(t)) return 'other';
  return null;
}

const truthy = (s) => /^(1|yes|y|true|да|x|\+|ja)$/i.test(String(s || '').trim());

function parseAux(s) {
  const t = String(s || '').trim().toLowerCase();
  if (!t) return null;
  if (t.includes('/')) return 'both';
  if (['haben', 'hat', 'h'].includes(t)) return 'haben';
  if (['sein', 'ist', 's'].includes(t)) return 'sein';
  return null;
}

export function umlautize(s) {
  const map = { a: 'ä', o: 'ö', u: 'ü', A: 'Ä', O: 'Ö', U: 'Ü' };
  for (let i = s.length - 1; i >= 0; i--) {
    const c = s[i];
    if (c === 'u' && i > 0 && (s[i - 1] === 'a' || s[i - 1] === 'A')) {
      return s.slice(0, i - 1) + map[s[i - 1]] + 'u' + s.slice(i + 1);
    }
    if (map[c]) return s.slice(0, i) + map[c] + s.slice(i + 1);
  }
  return s;
}

// «-e» → Tische, «¨-er» → Häuser, «-» → как в ед. ч., «Bücher» → Bücher
export function expandPlural(noun, spec) {
  let s = String(spec || '').trim().replace(/^die\s+/i, '');
  if (!s) return '';
  if (/^(нет|—)$/i.test(s)) return '—';
  const m = s.match(/^[-–]?\s*(¨|")?\s*[-–]?\s*([a-zäöüß]*)$/i);
  if (m && /^[-–¨"]/.test(s)) {
    const base = m[1] ? umlautize(noun) : noun;
    return base + m[2];
  }
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const stripSich = (v) => clean(v).replace(/(^|\s)sich(\s|$)/i, ' ').trim();
const stripPronoun = (v) => clean(v).replace(/^(er\/sie\/es|er|sie|es)\s+/i, '');

// Собирает слово из полей. Возвращает { word, auto } или { error }
export function buildWord(f, opts = {}) {
  let raw = clean(f.word);
  const ru = clean(f.translation);
  if (!raw) return { error: 'нет немецкого слова' };
  if (!ru) return { error: 'нет перевода' };
  const forced = opts.forcedType && opts.forcedType !== 'auto' ? opts.forcedType : null;
  let type = parseType(f.type) || forced;
  let article = clean(f.article).toLowerCase();
  if (!ARTICLES.includes(article)) article = '';
  let plural = clean(f.plural);
  let reflexive = truthy(f.reflexive);

  const am = raw.match(/^(der|die|das)\s+(.+)$/i);
  if (am && type !== 'verb' && type !== 'other') {
    article = am[1].toLowerCase();
    raw = am[2];
    type = 'noun';
  }
  if (!type && article) type = 'noun';

  if (type === 'noun') {
    const pm = raw.match(/^([^,(]+?)\s*(?:,\s*(.+)|\((.+)\))$/);
    if (pm) {
      raw = pm[1].trim();
      if (!plural) plural = (pm[2] || pm[3] || '').trim();
    }
    if (!article) return { error: 'не указан артикль (der/die/das)' };
    raw = raw.charAt(0).toUpperCase() + raw.slice(1);
    plural = plural ? expandPlural(raw, plural) : '';
  }

  const sm = raw.match(/^sich\s+(.+)$/i);
  if (sm && type !== 'noun' && type !== 'other') {
    raw = sm[1];
    reflexive = true;
    type = 'verb';
  }
  const anyForms = !!(clean(f.praesens) || clean(f.praeteritum) || clean(f.partizip));
  if (!type && anyForms) type = 'verb';
  if (!type && /^[a-zäöüß]+n$/.test(raw) && looksLikeRuVerb(ru)) type = 'verb';
  if (!type) type = 'other';

  const w = blankWord(type);
  w.de = raw;
  w.ru = ru;
  w.example = clean(f.example);
  w.tags = cleanTags([...cleanTags(f.tags), ...(opts.extraTags || [])]);
  let auto = null;
  if (type === 'noun') {
    w.article = article;
    w.plural = plural;
  }
  if (type === 'verb') {
    w.de = raw.charAt(0).toLowerCase() + raw.slice(1);
    const sug = conjugate(w.de);
    const pf = clean(f.partizip) ? splitPerfekt(stripPronoun(f.partizip)) : null;
    w.praesens = stripSich(stripPronoun(f.praesens)) || sug?.praesens || '';
    w.praeteritum = stripSich(stripPronoun(f.praeteritum)) || sug?.praeteritum || '';
    w.partizip = stripSich(pf?.partizip) || sug?.partizip || '';
    w.aux = parseAux(f.aux) || pf?.aux || sug?.aux || 'haben';
    const sepCell = clean(f.separable);
    w.separable = sepCell ? truthy(sepCell) : w.praesens.includes(' ') || !!sug?.separable;
    w.reflexive = reflexive;
    w.government = clean(f.government);
    if (!anyForms && sug) auto = sug.source;
  }
  return { word: w, auto };
}

// Текст: CSV с заголовком или строки «слово; перевод; пример[; Präsens; Präteritum; Perfekt]»
export function parseText(text, opts = {}) {
  const lines = String(text || '').replace(/^﻿/, '').split(/\r\n|\n|\r/);
  const items = [];
  const errors = [];
  let header = null;
  let fileDelim = null;
  const firstIdx = lines.findIndex((l) => l.trim() && !l.trim().startsWith('#'));
  if (firstIdx >= 0) {
    const d = detectDelim(lines[firstIdx]);
    if (d) {
      const map = mapHeader(splitLine(lines[firstIdx], d));
      if (map) {
        header = map;
        fileDelim = d;
      }
    }
  }
  lines.forEach((line, i) => {
    if (header && i === firstIdx) return;
    const tl = line.trim();
    if (!tl || tl.startsWith('#')) return;
    const delim = fileDelim || detectDelim(line);
    let cells = splitLine(line, delim);
    let f;
    if (header) {
      f = {};
      for (const [field, idx] of Object.entries(header)) f[field] = cells[idx] ?? '';
    } else {
      if (delim === ',' && cells.length > 3) {
        // при запятой как разделителе лишние запятые относятся к примеру
        const forms = cells.length === 6 && /^(hat|ist)\s/i.test(cells[5]);
        if (!forms) cells = [cells[0], cells[1], cells.slice(2).join(', ')];
      }
      f = {
        word: cells[0],
        translation: cells[1],
        example: cells[2],
        praesens: cells[3],
        praeteritum: cells[4],
        partizip: cells[5],
      };
    }
    const r = buildWord(f, opts);
    if (r.error) errors.push({ line: i + 1, text: tl, reason: r.error });
    else items.push({ line: i + 1, word: r.word, auto: r.auto });
  });
  return { items, errors, json: false };
}

export function parseJSON(text, opts = {}) {
  let data;
  try {
    data = JSON.parse(String(text).replace(/^﻿/, ''));
  } catch {
    return { items: [], errors: [{ line: 0, text: '', reason: 'файл не является корректным JSON' }], json: true };
  }
  const arr = Array.isArray(data) ? data : Array.isArray(data?.words) ? data.words : null;
  if (!arr) return { items: [], errors: [{ line: 0, text: '', reason: 'в файле нет списка слов' }], json: true };
  const items = [];
  const errors = [];
  arr.forEach((raw, i) => {
    const w = normalizeWord(raw, { keepProgress: true });
    if (!w) {
      errors.push({ line: i + 1, text: String(raw?.de ?? JSON.stringify(raw)).slice(0, 80), reason: 'неполные данные' });
      return;
    }
    if (opts.extraTags?.length) w.tags = cleanTags([...w.tags, ...opts.extraTags]);
    items.push({ line: i + 1, word: w, auto: null });
  });
  return { items, errors, json: true, log: data && !Array.isArray(data) ? data.log : null };
}

export function parseAny(text, filename = '', opts = {}) {
  const t = String(text || '').replace(/^﻿/, '').trimStart();
  if (/\.json$/i.test(filename) || t.startsWith('{') || t.startsWith('[')) return parseJSON(t, opts);
  return parseText(text, opts);
}

// Делит найденное на новые слова, дубликаты и повторы внутри файла
export function analyze(parsed) {
  const existing = new Map();
  for (const w of state.words.values()) existing.set(wordKey(w), w);
  const seen = new Set();
  const fresh = [];
  const dups = [];
  const repeats = [];
  for (const it of parsed.items) {
    const k = wordKey(it.word);
    if (seen.has(k)) {
      repeats.push(it);
      continue;
    }
    seen.add(k);
    const ex = existing.get(k);
    if (ex) dups.push({ ...it, existing: ex });
    else fresh.push(it);
  }
  return { ...parsed, fresh, dups, repeats };
}

const CONTENT = ['de', 'article', 'plural', 'ru', 'example', 'government'];
const FORMS = ['praesens', 'praeteritum', 'partizip', 'aux', 'separable'];
const PROGRESS = ['box', 'due', 'introduced', 'lastSeen', 'right', 'wrong', 'lastWrong'];
const snapshot = (w) =>
  JSON.stringify([w.type, ...CONTENT.map((f) => w[f]), ...FORMS.map((f) => w[f]), w.reflexive, w.tags, ...PROGRESS.map((f) => w[f])]);

function mergeText(ex, inc, auto) {
  const w = { ...ex, tags: [...(ex.tags || [])] };
  if (ex.type === 'other' && inc.type !== 'other') w.type = inc.type;
  for (const f of CONTENT) if (inc[f]) w[f] = inc[f];
  if (w.type !== 'noun') w.article = '';
  if (w.type === 'verb' && inc.type === 'verb') {
    const hadForms = ex.praesens || ex.praeteritum || ex.partizip;
    if (!auto || !hadForms) for (const f of FORMS) w[f] = inc[f];
    if (inc.reflexive) w.reflexive = true;
  }
  w.tags = cleanTags([...w.tags, ...(inc.tags || [])]);
  return w;
}

export async function applyImport(an, dupMode) {
  const now = Date.now();
  const toSave = [];
  let added = 0;
  let updated = 0;
  let unchanged = 0;
  an.fresh.forEach((it, i) => {
    const w = { ...it.word };
    if (!an.json || state.words.has(w.id)) w.id = uid();
    if (!an.json) {
      w.created = now + i;
      w.updated = now;
    }
    toSave.push(w);
    added++;
  });
  if (dupMode === 'replace') {
    for (const it of an.dups) {
      const ex = it.existing;
      const w = an.json ? { ...it.word, id: ex.id, created: ex.created, seed: ex.seed } : mergeText(ex, it.word, it.auto);
      if (snapshot(w) === snapshot(ex)) {
        unchanged++;
        continue;
      }
      w.updated = now;
      toSave.push(w);
      updated++;
    }
  }
  if (an.json && an.log) mergeLog(an.log);
  if (toSave.length) await saveWords(toSave);
  return { added, updated, unchanged, skipped: dupMode === 'replace' ? 0 : an.dups.length };
}

function mergeLog(log) {
  if (!log || typeof log !== 'object') return;
  let changed = false;
  for (const [d, e] of Object.entries(log)) {
    if (!isDateStr(d) || !e || typeof e !== 'object') continue;
    const cur = state.log[d] || { n: 0, ok: 0, daily: 0 };
    const next = {
      n: Math.max(cur.n || 0, Number(e.n) || 0),
      ok: Math.max(cur.ok || 0, Number(e.ok) || 0),
      daily: Math.max(cur.daily || 0, Number(e.daily) || 0),
    };
    if (next.n !== cur.n || next.ok !== cur.ok || next.daily !== cur.daily) {
      state.log[d] = next;
      changed = true;
    }
  }
  if (changed) saveLog();
}

// Возвращает недостающие слова стартового набора
export function missingSeed() {
  const keys = new Set(allWords().map(wordKey));
  return seedWords().filter((w) => !keys.has(wordKey(w)) && !state.words.has(w.id));
}

// ---------- Экспорт ----------

export function exportJSON() {
  return JSON.stringify(
    {
      format: 'deutsch-karten',
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: state.settings,
      log: state.log,
      words: allWords(),
    },
    null,
    1
  );
}

const CSV_COLS = ['type', 'article', 'word', 'plural', 'translation', 'example', 'tags', 'praesens', 'praeteritum', 'partizip', 'aux', 'separable', 'reflexive', 'government'];

function csvCell(v) {
  const s = String(v ?? '').replace(/[\r\n]+/g, ' ');
  return /[;"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function exportCSV() {
  const rows = [CSV_COLS.join(';')];
  for (const w of allWords()) {
    const v = w.type === 'verb';
    rows.push(
      [
        w.type,
        w.article,
        w.de,
        w.plural,
        w.ru,
        w.example,
        (w.tags || []).join(', '),
        v ? w.praesens : '',
        v ? w.praeteritum : '',
        v ? w.partizip : '',
        v ? w.aux : '',
        v && w.separable ? '1' : '',
        v && w.reflexive ? '1' : '',
        v ? w.government : '',
      ]
        .map(csvCell)
        .join(';')
    );
  }
  return '﻿' + rows.join('\r\n') + '\r\n';
}

export const exportName = (ext) => `deutsch-karten-${todayStr()}.${ext}`;
