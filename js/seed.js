// Превращает стартовый набор из data.js в слова приложения.
// Набор 1 — частые слова и основные неправильные глаголы, набор 2 — слова посложнее (B1–B2).
import {
  IRREGULAR, COMMON_NOUNS, COMMON_VERBS, COMMON_OTHER, TAG_COMMON, TAG_IRREGULAR,
  HARD_IRREGULAR, HARD_VERBS, HARD_NOUNS, HARD_OTHER, TAG_HARD,
} from './data.js';
import { blankWord, keyFor } from './model.js';

const BASE = 1700000000000; // фиксированное время, чтобы сохранить порядок набора

function verbFrom(row, tags) {
  const [inf, praesens, praeteritum, partizip, aux, ru, example, government] = row;
  const w = blankWord('verb');
  w.reflexive = inf.startsWith('sich ');
  w.de = inf.replace(/^sich\s+/, '');
  w.praesens = praesens;
  w.praeteritum = praeteritum;
  w.partizip = partizip;
  w.aux = aux === 's' ? 'sein' : 'haben';
  w.separable = praesens.includes(' ');
  w.ru = ru;
  w.example = example || '';
  w.government = government || '';
  w.tags = tags;
  return w;
}

function nounFrom([article, de, plural, ru, example], tags) {
  const w = blankWord('noun');
  Object.assign(w, { article, de, plural, ru, example, tags });
  return w;
}

function otherFrom([de, ru, example], tags) {
  const w = blankWord('other');
  Object.assign(w, { de, ru, example, tags });
  return w;
}

function build() {
  const packs = [
    [
      ...COMMON_NOUNS.map((r) => nounFrom(r, [TAG_COMMON])),
      ...COMMON_VERBS.map((r) => verbFrom(r, [TAG_COMMON])),
      ...COMMON_OTHER.map((r) => otherFrom(r, [TAG_COMMON])),
      ...IRREGULAR.map((r) => verbFrom(r, [TAG_IRREGULAR])),
    ],
    [
      ...HARD_NOUNS.map((r) => nounFrom(r, [TAG_HARD])),
      ...HARD_VERBS.map((r) => verbFrom(r, [TAG_HARD])),
      ...HARD_OTHER.map((r) => otherFrom(r, [TAG_HARD])),
      ...HARD_IRREGULAR.map((r) => verbFrom(r, [TAG_IRREGULAR, TAG_HARD])),
    ],
  ];
  const out = [];
  const seen = new Set();
  packs.forEach((list, p) => {
    for (const w of list) {
      const k = keyFor(w.type, w.de);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ w, pack: p + 1 });
    }
  });
  out.forEach(({ w }, i) => {
    w.id = 's:' + keyFor(w.type, w.de);
    w.seed = true;
    w.created = BASE + i;
    w.updated = BASE + i;
  });
  return out;
}

// Все слова стартовых наборов начиная с набора fromPack
export function seedWords(fromPack = 1) {
  return build()
    .filter((x) => x.pack >= fromPack)
    .map((x) => x.w);
}
