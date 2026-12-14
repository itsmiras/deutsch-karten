// Предложение форм глагола: таблица неправильных глаголов (в том числе с приставками)
// или правила для правильных глаголов. Результат всегда можно поправить вручную.
import { IRREGULAR, HARD_IRREGULAR } from './data.js';

const TABLE = new Map();
for (const [inf, praesens, praeteritum, partizip, aux] of [...IRREGULAR, ...HARD_IRREGULAR]) {
  const bare = inf.replace(/^sich\s+/, '');
  TABLE.set(bare, {
    praesens,
    praeteritum,
    partizip,
    aux: aux === 's' ? 'sein' : 'haben',
    separable: praesens.includes(' '),
  });
}

// Отделяемые и неотделяемые приставки (самые длинные проверяем первыми)
const SEP = [
  'zurück', 'zusammen', 'spazieren', 'kennen', 'weiter', 'vorbei', 'herein', 'heraus', 'hinein',
  'hinaus', 'herunter', 'hinunter', 'herauf', 'hinauf', 'entgegen', 'statt', 'teil', 'fern',
  'fest', 'fort', 'frei', 'los', 'weg', 'her', 'hin', 'nach', 'vor', 'mit', 'bei', 'ein',
  'auf', 'aus', 'ab', 'an', 'zu', 'um', 'dar', 'heim',
].sort((a, b) => b.length - a.length);
const INSEP = ['hinter', 'unter', 'durch', 'wider', 'über', 'miss', 'zer', 'ver', 'ent', 'emp', 'be', 'er', 'ge'].sort(
  (a, b) => b.length - a.length
);

const ONSETS = new Set([
  '', 'b', 'c', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'm', 'n', 'p', 'q', 'r', 's', 't', 'v', 'w', 'z',
  'bl', 'br', 'ch', 'chr', 'dr', 'fl', 'fr', 'gl', 'gr', 'kl', 'kn', 'kr', 'pf', 'pfl', 'pfr', 'pl',
  'pr', 'ph', 'sch', 'schl', 'schm', 'schn', 'schr', 'schw', 'sk', 'sp', 'spr', 'st', 'str', 'tr',
  'tsch', 'zw', 'wr', 'gn',
]);

// Похоже ли окончание слова после приставки на самостоятельный глагол
function plausibleVerb(rest, allowVowelStart) {
  if (rest.length < 4 || !/(en|eln|ern|n)$/.test(rest)) return false;
  const stem = rest.replace(/(en|n)$/, '');
  if (!/[aeiouäöüy]/.test(stem)) return false;
  const onset = rest.match(/^[^aeiouäöüy]*/)[0];
  if (onset === '') return allowVowelStart;
  return ONSETS.has(onset);
}

function stemOf(inf) {
  if (/[^aeiouäöü](el|er)n$/.test(inf)) return inf.slice(0, -1); // lächeln → lächel, wandern → wander
  if (inf.endsWith('en')) return inf.slice(0, -2);
  if (inf.endsWith('n')) return inf.slice(0, -1);
  return inf;
}

// Нужна ли соединительная -e-: arbeitet, findet, öffnet, atmet (но lernt, wohnt, filmt)
function needsE(stem) {
  return /[td]$/.test(stem) || /[^aeiouäöülrhmn][mn]$/.test(stem);
}

function regular(inf, noGe) {
  const stem = stemOf(inf);
  const e = needsE(stem) && !/(el|er)$/.test(stem) ? 'e' : '';
  const ieren = /ieren$/.test(inf);
  return {
    praesens: stem + e + 't',
    praeteritum: stem + e + 'te',
    partizip: (noGe || ieren ? '' : 'ge') + stem + e + 't',
    aux: 'haben',
    separable: false,
  };
}

// Возвращает { praesens, praeteritum, partizip, aux, separable, source: 'table'|'derived'|'rules' }
export function conjugate(input, depth = 0) {
  const inf = String(input || '')
    .trim()
    .toLowerCase()
    .replace(/^sich\s+/, '');
  if (!inf || /\s/.test(inf)) return null;

  const t = TABLE.get(inf);
  if (t) return { ...t, source: 'table' };

  if (depth < 2) {
    // Отделяемая приставка: an+fangen → fängt an, fing an, angefangen
    for (const p of SEP) {
      if (!inf.startsWith(p) || inf.length <= p.length) continue;
      const rest = inf.slice(p.length);
      const inTable = TABLE.has(rest);
      // abonnieren — не «ab» + «onnieren»; zusammenarbeiten — «zusammen» + «arbeiten»
      const vowelOk = rest.length >= 5 && !/ieren$/.test(rest);
      if (!inTable && !plausibleVerb(rest, vowelOk)) continue;
      const r = conjugate(rest, depth + 1);
      if (!r || r.separable) continue;
      return {
        praesens: `${r.praesens} ${p}`,
        praeteritum: `${r.praeteritum} ${p}`,
        partizip: p + r.partizip,
        aux: r.aux,
        separable: true,
        source: r.source === 'rules' ? 'rules' : 'derived',
      };
    }
    // Неотделяемая приставка: ver+stehen → versteht, verstand, verstanden
    for (const p of INSEP) {
      if (!inf.startsWith(p) || inf.length <= p.length) continue;
      const rest = inf.slice(p.length);
      const inTable = TABLE.has(rest);
      if (!inTable && !plausibleVerb(rest, true)) continue;
      let r = conjugate(rest, depth + 1);
      // be+antragen: «antragen» отделяемый, но после неотделяемой приставки глагол правильный
      if (r && r.separable) r = { ...regular(rest, false), source: 'rules' };
      if (!r) continue;
      const part = r.partizip.startsWith('ge') ? r.partizip.slice(2) : r.partizip;
      return {
        praesens: p + r.praesens,
        praeteritum: p + r.praeteritum,
        partizip: p + part,
        aux: 'haben',
        separable: false,
        source: r.source === 'rules' ? 'rules' : 'derived',
      };
    }
  }
  if (!/(en|eln|ern|n)$/.test(inf)) return null;
  return { ...regular(inf, false), source: 'rules' };
}

export function isKnownIrregular(inf) {
  return TABLE.has(String(inf || '').trim().toLowerCase().replace(/^sich\s+/, ''));
}

// «hat gemacht» / «ist gegangen» / «gemacht» → { aux, partizip }
export function splitPerfekt(s) {
  const t = String(s || '').trim().replace(/\s+/g, ' ');
  const m = t.match(/^(hat|ist|haben|sein|hat\/ist|ist\/hat)\s+(?:sich\s+)?(.+)$/i);
  if (!m) return { aux: null, partizip: t.replace(/^sich\s+/i, '') };
  const a = m[1].toLowerCase();
  const aux = a.includes('/') ? 'both' : a === 'ist' || a === 'sein' ? 'sein' : 'haben';
  return { aux, partizip: m[2] };
}

// Похож ли русский перевод на глагол (делать, идти, мочь, учиться)
export function looksLikeRuVerb(ru) {
  const first = String(ru || '').trim().toLowerCase().split(/[\s,;(]/)[0];
  return /(ть|ться|ти|тись|чь|чься)$/.test(first);
}
