// Точка входа: загрузка данных, вкладки, экраны «Сегодня», «Тренировка», «Ещё».
import { state, load, saveWords, saveSettings, saveMeta, removeWords, allTags, allWords } from './store.js';
import { dailyPlan, streak, bestStreak, weakWords, practicePool, poolSize, stats } from './srs.js';
import { $, $$, esc, plural, todayStr, addDays, toast, speak, saveFile } from './util.js';
import { seedWords } from './seed.js';
import { SEED_VERSION } from './data.js';
import { wordKey } from './model.js';
import { exportJSON, exportCSV, exportName, missingSeed } from './io.js';
import { ICON, overlayOpen, closeOverlay } from './ui.js';
import { startCards, startWrite, startArticles, startForms } from './practice.js';
import { renderWords, openBulk, pickFile } from './words.js';

const view = $('#view');
let tab = 'today';

function setTab(t) {
  tab = t;
  $$('#tabbar [data-tab]').forEach((b) => {
    if (b.dataset.tab === t) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  render();
  view.scrollTop = 0;
}

function render() {
  if (tab === 'today') renderToday();
  else if (tab === 'train') renderTrain();
  else if (tab === 'words') renderWords(view, render);
  else renderMore();
}

// ---------- Тема ----------
function applyTheme() {
  const t = state.settings.theme;
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
  const dark = t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  $$('meta[name=theme-color]').forEach((m) => {
    m.setAttribute('content', dark ? '#121214' : '#f5f5f2');
    if (t !== 'auto') m.removeAttribute('media');
  });
}

// ---------- Выбор тега для ежедневной тренировки ----------
function tagChip() {
  const tags = allTags();
  const cur = state.settings.tagFilter;
  if (!tags.length && !cur) return '';
  return `<label class="chip-select">${cur ? 'Только: ' + esc(cur) : 'Все слова'} ${ICON.chevron}
    <select data-tagfilter aria-label="Ограничить тренировку тегом">
      <option value="">Все слова</option>
      ${tags.map((t) => `<option value="${esc(t)}" ${t === cur ? 'selected' : ''}>${esc(t)}</option>`).join('')}
    </select></label>`;
}
function wireTagChip(root) {
  root.querySelector('[data-tagfilter]')?.addEventListener('change', (e) => {
    state.settings.tagFilter = e.target.value;
    saveSettings();
    render();
  });
}

// ---------- Сегодня ----------
function renderToday() {
  const plan = dailyPlan();
  const n = plan.cards.length;
  const s = streak();
  const doneToday = (state.log[todayStr()]?.n || 0) > 0;
  const date = new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
  const total = state.words.size;
  const extraAvail = !n && (plan.dueTotal > 0 || plan.freshTotal > 0);

  let hero;
  if (!total) {
    hero = `<div class="today-hero">
      <div class="done-msg">Слов пока нет</div>
      <p class="muted">Добавьте слова на вкладке «Слова» или верните стартовый набор в разделе «Ещё».</p></div>`;
  } else if (n) {
    const br = [];
    if (plan.reviews) br.push(`${plan.reviews} на повторение`);
    if (plan.news) br.push(`${plan.news} ${plural(plan.news, 'новое', 'новых', 'новых')}`);
    hero = `<div class="today-hero">
      <div class="today-count">${n}</div>
      <div class="today-label">${plural(n, 'карточка', 'карточки', 'карточек')} на сегодня</div>
      <div class="today-break">${br.join(' · ')}</div></div>`;
  } else {
    hero = `<div class="today-hero">
      <div class="today-count">✓</div>
      <div class="done-msg">${doneToday ? 'На сегодня всё' : 'На сегодня карточек нет'}</div>
      <div class="today-break">${
        plan.dueTotal ? `Ещё ждут повторения: ${plan.dueTotal}` : plan.freshTotal ? `Новых слов в запасе: ${plan.freshTotal}` : 'Все слова повторены'
      }</div></div>`;
  }

  view.innerHTML = `<div class="today">
    <div class="page-head" style="margin-bottom:0">
      <div><h1>Сегодня</h1><div class="sub">${esc(date)}</div></div>
    </div>
    ${hero}
    <div class="streak ${s ? '' : 'off'}">${ICON.flame}<span>${
      s ? `${s} ${plural(s, 'день', 'дня', 'дней')} подряд` : 'Серия начнётся с первого занятия'
    }</span></div>
    <div class="today-tag">${tagChip()}</div>
    <div class="today-spacer"></div>
    <div class="today-actions">
      ${n ? `<button type="button" class="btn primary block" data-act="start" style="min-height:60px;font-size:19px">Начать</button>` : ''}
      ${extraAvail ? `<button type="button" class="btn block" data-act="extra">Ещё порция</button>` : ''}
      ${!n && total ? `<button type="button" class="btn block" data-act="train">Тренировка</button>` : ''}
    </div>
  </div>`;
  wireTagChip(view);
  view.querySelector('[data-act=start]')?.addEventListener('click', () => startCards({ cards: plan.cards, mode: 'daily', title: 'Сегодня', onDone: render }));
  view.querySelector('[data-act=extra]')?.addEventListener('click', () => {
    const p = dailyPlan({ extra: true });
    if (!p.cards.length) return toast('Больше карточек нет');
    startCards({ cards: p.cards, mode: 'daily', title: 'Ещё порция', onDone: render });
  });
  view.querySelector('[data-act=train]')?.addEventListener('click', () => setTab('train'));
}

// ---------- Тренировка ----------
function renderTrain() {
  const weak = weakWords();
  const modes = [
    { id: 'write', icon: 'Aa', title: 'Напиши слово', desc: 'Перевод → немецкое слово', n: poolSize('write') },
    { id: 'articles', icon: 'der', title: 'Артикли', desc: 'der, die или das', n: poolSize('articles') },
    { id: 'forms', icon: 'ging', title: 'Формы глаголов', desc: 'Präsens, Präteritum, Perfekt', n: poolSize('forms') },
    {
      id: 'weak',
      icon: '!',
      title: 'Слабые слова',
      desc: weak.length ? `${weak.length} ${plural(weak.length, 'слово', 'слова', 'слов')} с частыми ошибками` : 'Пока нет: здесь появятся слова с ошибками',
      n: weak.length,
    },
  ];
  view.innerHTML = `
    <div class="page-head"><h1>Тренировка</h1></div>
    <div class="mode-list">
      ${modes
        .map(
          (m) => `<button type="button" class="mode" data-mode="${m.id}" ${m.n ? '' : 'disabled'}>
            <span class="mode-icon" style="font-size:${m.icon.length > 2 ? 14 : 17}px">${esc(m.icon)}</span>
            <span class="mode-text"><span class="mode-title">${m.title}</span><span class="mode-desc" style="display:block">${esc(m.desc)}</span></span>
          </button>`
        )
        .join('')}
    </div>
    <p class="muted small center" style="margin-top:18px">Тренировки не сдвигают расписание повторений, но учитывают ошибки для «Слабых слов».</p>
    <div class="today-tag">${tagChip()}</div>`;
  wireTagChip(view);
  view.querySelectorAll('[data-mode]').forEach((b) =>
    b.addEventListener('click', () => {
      const m = b.dataset.mode;
      if (m === 'write') startWrite(practicePool('write', 10), render);
      if (m === 'articles') startArticles(practicePool('articles', 15), render);
      if (m === 'forms') startForms(practicePool('forms', 8), render);
      if (m === 'weak') startCards({ cards: weakWords().map((w) => ({ id: w.id, reverse: false })), mode: 'weak', title: 'Слабые слова', onDone: render });
    })
  );
}

// ---------- Ещё: статистика, настройки, данные ----------
function renderMore() {
  const st = stats();
  const s = streak();
  const best = bestStreak();
  const t = todayStr();
  const days = [];
  for (let i = 29; i >= 0; i--) {
    const d = addDays(t, -i);
    days.push({ d, n: state.log[d]?.n || 0 });
  }
  const max = Math.max(1, ...days.map((x) => x.n));
  const totalBox = st.boxes.reduce((a, b) => a + b, 0) || 1;
  const boxColors = ['#e8a33d', '#d9c544', '#8cc152', '#3cae6b', '#1f8a56'];
  const set = state.settings;
  const revOpts = [
    [0, 'Выключен'],
    [0.2, 'Иногда (20%)'],
    [0.5, 'Часто (50%)'],
  ];
  const fmtDay = (d) => {
    const [y, m, dd] = d.split('-').map(Number);
    return new Date(y, m - 1, dd).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
  };

  view.innerHTML = `<div class="more">
    <div class="page-head"><h1>Ещё</h1></div>

    <div class="section-title" style="margin-top:0">Статистика</div>
    <div class="tiles">
      <div class="tile"><b>${st.total}</b><span>всего слов</span></div>
      <div class="tile"><b>${st.learned}</b><span>выучено</span></div>
      <div class="tile"><b>${st.learning}</b><span>в процессе</span></div>
      <div class="tile"><b>${st.fresh}</b><span>новых</span></div>
      <div class="tile"><b>${s}</b><span>серия, ${plural(s, 'день', 'дня', 'дней')}</span></div>
      <div class="tile"><b>${best}</b><span>лучшая серия</span></div>
    </div>
    <div class="chart" style="margin-top:10px">
      <div class="small muted" style="margin-bottom:10px">Ответов за 30 дней</div>
      <div class="bars">${days
        .map(
          (x) =>
            `<div class="${x.n ? '' : 'zero'} ${x.d === t ? 'today' : ''}" style="height:${x.n ? Math.max(4, (x.n / max) * 100) : 2}%" title="${fmtDay(x.d)}: ${x.n}"></div>`
        )
        .join('')}</div>
      <div class="bars-x"><span>${fmtDay(days[0].d)}</span><span>сегодня</span></div>
      ${
        st.total - st.fresh
          ? `<div class="small muted" style="margin-top:16px">Коробки (интервалы 1, 3, 7, 14, 30 дней)</div>
             <div class="boxbar">${st.boxes.map((c, i) => (c ? `<div style="width:${(c / totalBox) * 100}%;background:${boxColors[i]}"></div>` : '')).join('')}</div>
             <div class="legend">${st.boxes.map((c, i) => `<span><i style="background:${boxColors[i]}"></i>${i + 1}: ${c}</span>`).join('')}</div>`
          : ''
      }
    </div>

    <div class="section-title">Настройки</div>
    <div class="list-panel">
      <div class="set-row"><div class="label">Новых слов в день</div>
        <div class="stepper" data-step="newPerDay" data-min="0" data-max="50"><button type="button" data-d="-1" aria-label="Меньше">−</button><output>${set.newPerDay}</output><button type="button" data-d="1" aria-label="Больше">+</button></div></div>
      <div class="set-row"><div class="label">Карточек в день<small>лимит ежедневной порции</small></div>
        <div class="stepper" data-step="dailyLimit" data-min="5" data-max="200" data-inc="5"><button type="button" data-d="-1" aria-label="Меньше">−</button><output>${set.dailyLimit}</output><button type="button" data-d="1" aria-label="Больше">+</button></div></div>
      <div class="set-row"><div class="label">Обратный режим<small>русский → немецкий</small></div>
        <select data-set="reverse">${revOpts.map(([v, l]) => `<option value="${v}" ${Number(set.reverse) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="set-row"><div class="label">Тема</div>
        <select data-set="theme">${[
          ['auto', 'Как в системе'],
          ['light', 'Светлая'],
          ['dark', 'Тёмная'],
        ]
          .map(([v, l]) => `<option value="${v}" ${set.theme === v ? 'selected' : ''}>${l}</option>`)
          .join('')}</select></div>
      <div class="set-row"><div class="label">Тренировать<small>ограничить одним тегом</small></div>
        <select data-set="tagFilter"><option value="">Все слова</option>${allTags()
          .map((tg) => `<option value="${esc(tg)}" ${set.tagFilter === tg ? 'selected' : ''}>${esc(tg)}</option>`)
          .join('')}</select></div>
      <div class="set-row"><div class="label">Проверить озвучку</div>
        <button type="button" class="btn small" data-act="speak">Guten Tag!</button></div>
    </div>

    <div class="section-title">Данные</div>
    <div class="list-panel">
      <button type="button" class="action-row" data-act="export-json"><span>Экспорт в JSON<small>все слова и прогресс, для переноса на другое устройство</small></span></button>
      <button type="button" class="action-row" data-act="export-csv"><span>Экспорт в CSV<small>только слова, для таблиц</small></span></button>
      <button type="button" class="action-row" data-act="import-file"><span>Импорт из файла<small>JSON, CSV или TXT, с предпросмотром</small></span></button>
      <button type="button" class="action-row" data-act="import-text"><span>Вставить текст<small>список слов: слово; перевод; пример</small></span></button>
      <button type="button" class="action-row" data-act="seed"><span>Вернуть стартовый набор<small>добавит только недостающие слова</small></span></button>
      <button type="button" class="action-row danger" data-act="wipe"><span>Удалить все слова</span></button>
    </div>
    <p class="muted small center" style="margin:22px 10px 6px">Все данные хранятся только на этом устройстве. Чтобы перенести слова, сделайте экспорт в JSON и импортируйте файл на другом устройстве.</p></div>`;

  view.querySelectorAll('[data-step]').forEach((el) =>
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-d]');
      if (!b) return;
      const key = el.dataset.step;
      const inc = Number(el.dataset.inc || 1);
      const v = Math.min(Number(el.dataset.max), Math.max(Number(el.dataset.min), set[key] + Number(b.dataset.d) * inc));
      set[key] = v;
      el.querySelector('output').textContent = v;
      saveSettings();
    })
  );
  view.querySelectorAll('[data-set]').forEach((el) =>
    el.addEventListener('change', () => {
      const key = el.dataset.set;
      set[key] = key === 'reverse' ? Number(el.value) : el.value;
      saveSettings();
      if (key === 'theme') applyTheme();
    })
  );
  view.querySelector('.more').addEventListener('click', onMoreAction);
}

async function onMoreAction(e) {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  if (act === 'speak') speak('Guten Tag! Wie geht es dir?');
  if (act === 'export-json') {
    const r = await saveFile(exportName('json'), exportJSON(), 'application/json');
    if (r === 'downloaded') toast('Файл JSON сохранён');
  }
  if (act === 'export-csv') {
    const r = await saveFile(exportName('csv'), exportCSV(), 'text/csv');
    if (r === 'downloaded') toast('Файл CSV сохранён');
  }
  if (act === 'import-file') pickFile({}, render);
  if (act === 'import-text') openBulk(render);
  if (act === 'seed') {
    const miss = missingSeed();
    if (!miss.length) return toast('Все слова стартового набора уже есть');
    if (!confirm(`Добавить ${miss.length} ${plural(miss.length, 'слово', 'слова', 'слов')} из стартового набора?`)) return;
    await saveWords(miss);
    toast(`Добавлено: ${miss.length}`);
    render();
  }
  if (act === 'wipe') {
    const n = state.words.size;
    if (!n) return toast('Список слов уже пуст');
    if (!confirm(`Удалить все слова (${n}) вместе с прогрессом? Это нельзя отменить. Сначала можно сделать экспорт в JSON.`)) return;
    await removeWords(allWords().map((w) => w.id));
    toast('Все слова удалены');
    render();
  }
}

// ---------- Запуск ----------
async function init() {
  await load();
  if (!state.seeded) {
    await saveWords(seedWords());
    await saveMeta('seeded', true);
    await saveMeta('seedVersion', SEED_VERSION);
  } else if (state.seedVersion < SEED_VERSION) {
    // Новые наборы слов после обновления: добавляем только их, удалённое раньше не возвращаем
    const keys = new Set(allWords().map(wordKey));
    const add = seedWords(state.seedVersion + 1).filter((w) => !keys.has(wordKey(w)) && !state.words.has(w.id));
    if (add.length) await saveWords(add);
    await saveMeta('seedVersion', SEED_VERSION);
    if (add.length) setTimeout(() => toast(`Добавлены новые слова: ${add.length} (тег «сложные»)`, 4000), 600);
  }
  applyTheme();
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);

  $('#tabbar').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (b) setTab(b.dataset.tab);
  });

  // Кнопки озвучки внутри карточек: не переворачивать карточку
  document.addEventListener(
    'click',
    (e) => {
      const b = e.target.closest('[data-say]');
      if (!b) return;
      e.stopPropagation();
      e.preventDefault();
      speak(b.dataset.say);
    },
    true
  );
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && overlayOpen()) closeOverlay();
  });

  // Новый день, пока приложение было открыто в фоне
  let lastDay = todayStr();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && todayStr() !== lastDay) {
      lastDay = todayStr();
      if (!overlayOpen()) render();
    }
  });

  setTab('today');

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('SW:', err));
  }
}

init().catch((e) => {
  console.error(e);
  view.innerHTML = `<p class="empty">Не удалось запустить приложение: ${esc(e.message || e)}</p>`;
});
