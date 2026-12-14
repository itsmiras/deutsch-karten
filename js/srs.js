// Повторение по коробкам Лейтнера, ежедневная порция, серия дней, «слабые слова».
import { state, saveWords, saveLog, allWords } from './store.js';
import { todayStr, addDays, shuffle } from './util.js';
import { hasForms } from './model.js';

export const INTERVALS = [1, 3, 7, 14, 30]; // дни для коробок 1–5
export const LEARNED_BOX = 4; // коробки 4 и 5 считаем выученными

export const matchesTag = (w, tag) => !tag || (w.tags || []).includes(tag);

function byNewOrder(a, b) {
  // Свои слова раньше стартового набора, дальше по порядку добавления
  return (a.seed ? 1 : 0) - (b.seed ? 1 : 0) || (a.created || 0) - (b.created || 0);
}

// Распределяет новые карточки между повторениями
function interleave(reviews, news) {
  if (!news.length) return reviews.slice();
  if (!reviews.length) return news.slice();
  const out = [];
  const step = Math.max(1, Math.floor(reviews.length / (news.length + 1)));
  let ni = 0;
  reviews.forEach((r, i) => {
    out.push(r);
    if ((i + 1) % step === 0 && ni < news.length) out.push(news[ni++]);
  });
  while (ni < news.length) out.push(news[ni++]);
  return out;
}

export function dailyPlan({ extra = false } = {}) {
  const t = todayStr();
  const s = state.settings;
  const words = allWords().filter((w) => matchesTag(w, s.tagFilter));
  const due = words
    .filter((w) => w.box > 0 && w.due && w.due <= t)
    .sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.box - b.box));
  const fresh = words.filter((w) => !w.box).sort(byNewOrder);
  const doneToday = state.log[t]?.daily || 0;
  const introducedToday = allWords().filter((w) => w.introduced === t).length;

  const limit = extra ? s.dailyLimit : Math.max(0, s.dailyLimit - doneToday);
  const newQuota = extra ? s.newPerDay : Math.max(0, s.newPerDay - introducedToday);
  const reviews = due.slice(0, limit);
  const news = fresh.slice(0, Math.max(0, Math.min(newQuota, limit - reviews.length)));
  const words2 = interleave(reviews, news);
  return {
    cards: words2.map((w) => ({ id: w.id, reverse: w.box > 0 && Math.random() < s.reverse })),
    reviews: reviews.length,
    news: news.length,
    dueTotal: due.length,
    freshTotal: fresh.length,
    doneToday,
  };
}

function bumpLog(ok, daily) {
  const t = todayStr();
  const e = state.log[t] || { n: 0, ok: 0, daily: 0 };
  e.n += 1;
  if (ok) e.ok += 1;
  if (daily) e.daily = (e.daily || 0) + 1;
  state.log[t] = e;
  saveLog();
}

// Первый ответ по карточке ежедневной порции: двигаем по коробкам
export function answerDaily(w, known) {
  const t = todayStr();
  if (!w.box) w.introduced = t;
  if (known) {
    w.box = Math.min((w.box || 0) + 1, 5);
    w.right = (w.right || 0) + 1;
  } else {
    w.box = 1;
    w.wrong = (w.wrong || 0) + 1;
    w.lastWrong = t;
  }
  w.due = addDays(t, INTERVALS[w.box - 1]);
  w.lastSeen = t;
  saveWords([w]);
  bumpLog(known, true);
}

// Ответ в тренировке: меняет только статистику ошибок, не расписание
export function answerPractice(w, ok) {
  const t = todayStr();
  if (ok) w.right = (w.right || 0) + 1;
  else {
    w.wrong = (w.wrong || 0) + 1;
    w.lastWrong = t;
  }
  w.lastSeen = t;
  saveWords([w]);
  bumpLog(ok, false);
}

export function streak() {
  const t = todayStr();
  let d = state.log[t]?.n > 0 ? t : addDays(t, -1);
  let c = 0;
  while (state.log[d]?.n > 0) {
    c++;
    d = addDays(d, -1);
  }
  return c;
}

export function bestStreak() {
  const days = Object.keys(state.log).filter((d) => state.log[d]?.n > 0).sort();
  let best = 0;
  let cur = 0;
  let prev = null;
  for (const d of days) {
    cur = prev && addDays(prev, 1) === d ? cur + 1 : 1;
    best = Math.max(best, cur);
    prev = d;
  }
  return best;
}

export function weakness(w) {
  return ((w.wrong || 0) + 1) / ((w.right || 0) + (w.wrong || 0) + 2);
}

export function weakWords(limit = 20) {
  const tag = state.settings.tagFilter;
  return allWords()
    .filter((w) => matchesTag(w, tag) && (w.wrong || 0) > 0 && weakness(w) > 0.34)
    .sort((a, b) => weakness(b) - weakness(a) || b.wrong - a.wrong || (b.lastWrong || '').localeCompare(a.lastWrong || ''))
    .slice(0, limit);
}

// Слова для режимов тренировки: сначала уже встречавшиеся, при нехватке добираем остальные
export function practicePool(kind, size = 10) {
  const tag = state.settings.tagFilter;
  let pool = allWords().filter((w) => matchesTag(w, tag));
  if (kind === 'articles') pool = pool.filter((w) => w.type === 'noun' && w.article);
  if (kind === 'forms') pool = pool.filter(hasForms);
  const seen = shuffle(pool.filter((w) => w.box > 0));
  const rest = shuffle(pool.filter((w) => !w.box));
  return seen.concat(rest).slice(0, size);
}

export function poolSize(kind) {
  const tag = state.settings.tagFilter;
  let pool = allWords().filter((w) => matchesTag(w, tag));
  if (kind === 'articles') pool = pool.filter((w) => w.type === 'noun' && w.article);
  if (kind === 'forms') pool = pool.filter(hasForms);
  return pool.length;
}

export function stats() {
  const ws = allWords();
  return {
    total: ws.length,
    learned: ws.filter((w) => w.box >= LEARNED_BOX).length,
    learning: ws.filter((w) => w.box > 0 && w.box < LEARNED_BOX).length,
    fresh: ws.filter((w) => !w.box).length,
    boxes: [1, 2, 3, 4, 5].map((b) => ws.filter((w) => w.box === b).length),
  };
}
