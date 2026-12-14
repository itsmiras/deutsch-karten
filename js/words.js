// Список слов, редактор, добавление списком и предпросмотр импорта.
import { state, saveWords, removeWords, allWords, allTags } from './store.js';
import { esc, foldUmlauts, plural, toast, readFileText } from './util.js';
import { blankWord, wordKey, cleanTags, displayDe, TYPE_LABEL } from './model.js';
import { conjugate, splitPerfekt } from './verbs.js';
import { parseText, parseAny, analyze, applyImport, expandPlural } from './io.js';
import { openOverlay, deHtml, boxesHtml, ICON } from './ui.js';

const ui = { q: '', type: '', tag: '' };
let rerender = () => {};

const fold = (s) => foldUmlauts(String(s || '').toLowerCase());

function matches(w, q) {
  if (!q) return true;
  const hay = fold([displayDe(w), w.ru, w.plural, w.praesens, w.praeteritum, w.partizip, (w.tags || []).join(' ')].join(' '));
  return q.split(' ').every((t) => hay.includes(t));
}

// ---------- Список ----------

export function renderWords(view, onChange) {
  rerender = () => renderWords(view, onChange);
  const tags = allTags();
  if (ui.tag && !tags.includes(ui.tag)) ui.tag = '';
  view.innerHTML = `
    <div class="page-head">
      <h1>Слова</h1>
      <div class="btn-row" style="flex:none">
        <button type="button" class="icon-btn" data-act="bulk" aria-label="Добавить списком" title="Добавить списком">${ICON.list}</button>
        <button type="button" class="icon-btn accent" data-act="add" aria-label="Добавить слово" title="Добавить слово">${ICON.plus}</button>
      </div>
    </div>
    <div class="search">${ICON.search}
      <input type="search" placeholder="Поиск по-немецки или по-русски" value="${esc(ui.q)}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="Поиск">
    </div>
    <div class="filters">
      ${[['', 'Все'], ['noun', 'Существительные'], ['verb', 'Глаголы'], ['other', 'Другое']]
        .map(([t, l]) => `<button type="button" class="chip" data-type="${t}" aria-pressed="${ui.type === t}">${l}</button>`)
        .join('')}
      ${
        tags.length
          ? `<label class="chip chip-select" style="padding:8px 14px">${ui.tag ? '#' + esc(ui.tag) : 'Все теги'} ${ICON.chevron}
              <select aria-label="Тег"><option value="">Все теги</option>${tags
                .map((t) => `<option value="${esc(t)}" ${t === ui.tag ? 'selected' : ''}>${esc(t)}</option>`)
                .join('')}</select></label>`
          : ''
      }
    </div>
    <div class="list-meta"></div>
    <ul class="word-list"></ul>`;

  const listEl = view.querySelector('.word-list');
  const meta = view.querySelector('.list-meta');
  const drawList = () => {
    const q = fold(ui.q).trim().replace(/\s+/g, ' ');
    const found = allWords()
      .filter((w) => (!ui.type || w.type === ui.type) && (!ui.tag || (w.tags || []).includes(ui.tag)) && matches(w, q))
      .sort((a, b) => (b.seed ? 0 : 1) - (a.seed ? 0 : 1) || (b.created || 0) - (a.created || 0));
    const total = state.words.size;
    meta.textContent =
      found.length === total
        ? `${total} ${plural(total, 'слово', 'слова', 'слов')}`
        : `Найдено ${found.length} из ${total}`;
    const shown = found.slice(0, 400);
    listEl.hidden = !shown.length;
    listEl.innerHTML = shown
      .map(
        (w) => `<li class="row" data-id="${esc(w.id)}">
          <div class="row-del"><button type="button" data-del tabindex="-1">Удалить</button></div>
          <div class="row-main" role="button" tabindex="0">
            <div class="row-text">
              <div class="row-de">${deHtml(w)}</div>
              <div class="row-ru">${esc(w.ru)}</div>
            </div>
            ${boxesHtml(w.box)}
          </div></li>`
      )
      .join('');
    if (found.length > shown.length) meta.textContent += ' · показаны первые 400, уточните поиск';
    emptyEl.hidden = !!found.length;
    emptyEl.textContent = total ? 'Ничего не найдено' : 'Слов пока нет. Добавьте первое слово кнопкой «+».';
  };
  const emptyEl = document.createElement('div');
  emptyEl.className = 'empty';
  listEl.after(emptyEl);
  drawList();

  const search = view.querySelector('input[type=search]');
  search.addEventListener('input', () => {
    ui.q = search.value;
    drawList();
  });
  view.querySelectorAll('[data-type]').forEach((b) =>
    b.addEventListener('click', () => {
      ui.type = b.dataset.type;
      rerender();
    })
  );
  view.querySelector('.filters select')?.addEventListener('change', (e) => {
    ui.tag = e.target.value;
    rerender();
  });
  view.querySelector('[data-act=add]').addEventListener('click', () => openEditor(null, onChange));
  view.querySelector('[data-act=bulk]').addEventListener('click', () => openBulk(onChange));

  listEl.addEventListener('click', (e) => {
    const row = e.target.closest('.row');
    if (!row) return;
    const id = row.dataset.id;
    if (e.target.closest('[data-del]')) {
      const w = state.words.get(id);
      if (w && confirm(`Удалить «${displayDe(w)}»?`)) {
        removeWords([id]);
        toast('Слово удалено');
        onChange();
      } else closeSwipes(listEl);
      return;
    }
    if (row.classList.contains('open')) return closeSwipes(listEl);
    openEditor(state.words.get(id), onChange);
  });
  listEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.classList.contains('row-main')) {
      openEditor(state.words.get(e.target.closest('.row').dataset.id), onChange);
    }
  });
  wireSwipe(listEl);
}

function closeSwipes(listEl, except) {
  listEl.querySelectorAll('.row.open').forEach((r) => {
    if (r === except) return;
    r.classList.remove('open');
    r.querySelector('.row-main').style.transform = '';
  });
}

// Свайп влево открывает кнопку «Удалить»
function wireSwipe(listEl) {
  const W = 96;
  let s = null;
  listEl.addEventListener(
    'touchstart',
    (e) => {
      const main = e.target.closest('.row-main');
      if (!main) return;
      const row = main.parentElement;
      const t = e.touches[0];
      s = { main, row, x: t.clientX, y: t.clientY, base: row.classList.contains('open') ? -W : 0, dx: 0, mode: null };
    },
    { passive: true }
  );
  listEl.addEventListener(
    'touchmove',
    (e) => {
      if (!s) return;
      const t = e.touches[0];
      const dx = t.clientX - s.x;
      const dy = t.clientY - s.y;
      if (!s.mode) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        s.mode = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v';
        if (s.mode === 'h') {
          closeSwipes(listEl, s.row);
          s.main.classList.add('dragging');
        }
      }
      if (s.mode !== 'h') return;
      e.preventDefault();
      s.dx = dx;
      const x = Math.max(-W - 30, Math.min(0, s.base + dx));
      s.main.style.transform = `translateX(${x}px)`;
    },
    { passive: false }
  );
  const end = () => {
    if (!s) return;
    if (s.mode === 'h') {
      s.main.classList.remove('dragging');
      const open = s.base + s.dx < -W / 2;
      s.row.classList.toggle('open', open);
      s.main.style.transform = open ? `translateX(${-W}px)` : '';
      // не открывать редактор после свайпа
      const stop = (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
      };
      s.main.addEventListener('click', stop, { capture: true, once: true });
      setTimeout(() => s?.main?.removeEventListener('click', stop, { capture: true }), 350);
    }
    setTimeout(() => (s = null), 0);
  };
  listEl.addEventListener('touchend', end);
  listEl.addEventListener('touchcancel', end);
}

// ---------- Редактор слова ----------

export function openEditor(word, onChange) {
  const isNew = !word;
  const w = word ? JSON.parse(JSON.stringify(word)) : blankWord('noun');
  if (isNew && ui.tag) w.tags = [ui.tag];
  const ov = openOverlay({ title: isNew ? 'Новое слово' : 'Редактировать' });
  // для подсказки форм глагола
  const auto = { praesens: '', praeteritum: '', partizip: '', aux: '', separable: null };
  let irregularTouched = !isNew;
  let irregular = false;
  if (!isNew && w.type === 'verb') {
    const s = conjugate(w.de);
    irregular = !(s && s.source === 'rules' && s.praesens === w.praesens && s.praeteritum === w.praeteritum && s.partizip === w.partizip);
  }

  function readForm() {
    const f = (n) => ov.body.querySelector(`[name="${n}"]`);
    const val = (n) => (f(n) ? f(n).value.replace(/\s+/g, ' ').trim() : '');
    w.ru = val('ru');
    w.example = val('example');
    w.tags = cleanTags(val('tags'));
    if (w.type === 'noun') {
      w.de = val('de').replace(/^(der|die|das)\s+/i, '');
      w.plural = val('plural');
    } else if (w.type === 'verb') {
      let de = val('de');
      if (/^sich\s+/i.test(de)) {
        de = de.replace(/^sich\s+/i, '');
        w.reflexive = true;
        const r = f('reflexive');
        if (r) r.checked = true;
      }
      w.de = de;
      w.praesens = val('praesens').replace(/^(er\/sie\/es|er|sie|es)\s+/i, '');
      w.praeteritum = val('praeteritum').replace(/^(er\/sie\/es|er|sie|es)\s+/i, '');
      const pf = splitPerfekt(val('partizip'));
      w.partizip = pf.partizip;
      if (pf.aux) w.aux = pf.aux;
      w.separable = !!f('separable')?.checked;
      w.reflexive = !!f('reflexive')?.checked;
      w.government = val('government');
    } else {
      w.de = val('de');
    }
  }

  function seg(name, options, current) {
    return `<div class="seg" data-seg="${name}">${options
      .map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${v === current}">${l}</button>`)
      .join('')}</div>`;
  }

  const inp = (name, label, value, extra = '') =>
    `<label class="field"><span>${label}</span><input type="text" name="${name}" value="${esc(value)}" ${extra}></label>`;
  const deAttrs = 'autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" lang="de"';

  function draw() {
    const tags = allTags();
    let typeFields = '';
    if (w.type === 'noun') {
      typeFields = `
        <div class="field"><span>Артикль</span>${seg('article', [['der', 'der'], ['die', 'die'], ['das', 'das']], w.article)}</div>
        ${inp('de', 'Слово', w.de, deAttrs + ' placeholder="Tisch"')}
        ${inp('plural', 'Множественное число', w.plural, deAttrs + ' placeholder="Tische, или -e, ¨-er, — (нет)"')}`;
    } else if (w.type === 'verb') {
      typeFields = `
        ${inp('de', 'Инфинитив', (w.reflexive ? 'sich ' : '') + w.de, deAttrs + ' placeholder="machen"')}
        <label class="check"><input type="checkbox" name="irregular" ${irregular ? 'checked' : ''}> Неправильный глагол</label>
        <div class="form-note" data-note></div>
        ${inp('praesens', 'Präsens (er/sie/es)', w.praesens, deAttrs + ' placeholder="macht"')}
        ${inp('praeteritum', 'Präteritum', w.praeteritum, deAttrs + ' placeholder="machte"')}
        ${inp('partizip', 'Partizip II', w.partizip, deAttrs + ' placeholder="gemacht"')}
        <div class="field"><span>Вспомогательный глагол</span>${seg('aux', [['haben', 'haben'], ['sein', 'sein'], ['both', 'оба']], w.aux)}</div>
        <div class="checks">
          <label class="check"><input type="checkbox" name="separable" ${w.separable ? 'checked' : ''}> Отделяемый</label>
          <label class="check"><input type="checkbox" name="reflexive" ${w.reflexive ? 'checked' : ''}> Возвратный (sich)</label>
        </div>
        ${inp('government', 'Управление (необязательно)', w.government, deAttrs + ' placeholder="warten auf + Akk."')}`;
    } else {
      typeFields = inp('de', 'Слово или выражение', w.de, deAttrs + ' placeholder="vielleicht"');
    }
    ov.body.innerHTML = `
      ${seg('type', [['noun', 'Существительное'], ['verb', 'Глагол'], ['other', 'Другое']], w.type)}
      ${typeFields}
      ${inp('ru', 'Перевод', w.ru, 'autocomplete="off" lang="ru"')}
      ${inp('example', 'Пример (необязательно)', w.example, deAttrs)}
      ${inp('tags', 'Теги через запятую', (w.tags || []).join(', '), 'autocomplete="off" autocapitalize="off" placeholder="работа, поездка"')}
      ${tags.length ? `<div class="tag-sugg">${tags.map((t) => `<button type="button" class="chip" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : ''}
      ${
        !isNew
          ? `<div class="word-meta">${
              word.box ? `Коробка ${word.box} из 5 · повтор ${esc(fmtDate(word.due))}` : 'Ещё не изучалось'
            }${word.right || word.wrong ? ` · верно ${word.right || 0}, ошибок ${word.wrong || 0}` : ''}</div>`
          : ''
      }`;
    ov.foot.innerHTML = `
      <button type="button" class="btn primary block" data-act="save">Сохранить</button>
      ${!isNew ? '<button type="button" class="btn danger block" data-act="delete">Удалить слово</button>' : ''}`;
    wire();
    if (w.type === 'verb') suggest(false);
  }

  function wire() {
    ov.body.querySelectorAll('[data-seg]').forEach((sg) =>
      sg.addEventListener('click', (e) => {
        const b = e.target.closest('[data-v]');
        if (!b) return;
        readForm();
        const name = sg.dataset.seg;
        if (name === 'type') {
          w.type = b.dataset.v;
          if (w.type === 'verb' && w.de) w.de = w.de.charAt(0).toLowerCase() + w.de.slice(1);
          draw();
          return;
        }
        w[name] = b.dataset.v;
        sg.querySelectorAll('[data-v]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        if (name === 'aux') auto.aux = null; // выбрано вручную, больше не подставляем
      })
    );
    ov.body.querySelectorAll('[data-tag]').forEach((b) =>
      b.addEventListener('click', () => {
        const input = ov.body.querySelector('[name=tags]');
        const cur = cleanTags(input.value);
        if (!cur.includes(b.dataset.tag)) cur.push(b.dataset.tag);
        input.value = cur.join(', ');
      })
    );
    const de = ov.body.querySelector('[name=de]');
    if (w.type === 'verb') {
      de.addEventListener('input', () => suggest(true));
      ov.body.querySelector('[name=irregular]').addEventListener('change', (e) => {
        irregular = e.target.checked;
        irregularTouched = true;
        suggest(true);
      });
    }
    if (w.type === 'noun') {
      const pl = ov.body.querySelector('[name=plural]');
      pl.addEventListener('blur', () => {
        const noun = de.value.trim().replace(/^(der|die|das)\s+/i, '');
        if (noun && /^[-–¨"]/.test(pl.value.trim())) pl.value = expandPlural(noun, pl.value);
      });
      de.addEventListener('input', () => {
        const m = de.value.match(/^(der|die|das)\s+/i);
        if (m) {
          w.article = m[1].toLowerCase();
          de.value = de.value.slice(m[0].length);
          ov.body.querySelectorAll('[data-seg=article] [data-v]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.v === w.article)));
        }
      });
    }
    if (isNew) setTimeout(() => (w.type === 'noun' && !w.article ? null : de?.focus()), 80);
  }

  // Подставляет формы, пока пользователь их не правил
  function suggest(fromInput) {
    const de = ov.body.querySelector('[name=de]');
    const note = ov.body.querySelector('[data-note]');
    const inf = de.value.trim().replace(/^sich\s+/i, '');
    const sug = inf ? conjugate(inf) : null;
    if (fromInput && !irregularTouched) {
      irregular = !!sug && sug.source !== 'rules';
      ov.body.querySelector('[name=irregular]').checked = irregular;
    }
    const known = sug && sug.source !== 'rules';
    let use = null;
    if (!inf) note.textContent = '';
    else if (!irregular && sug) {
      use = sug.source === 'rules' ? sug : null;
      note.className = 'form-note';
      note.textContent = use ? 'Формы предложены по правилам. Проверьте и при необходимости исправьте.' : '';
      if (!use) {
        note.className = 'form-note warn';
        note.textContent = 'Похоже на неправильный глагол: отметьте «Неправильный глагол».';
      }
    } else if (irregular && known) {
      use = sug;
      note.className = 'form-note';
      note.textContent =
        sug.source === 'table' ? 'Формы взяты из таблицы неправильных глаголов.' : 'Формы составлены по таблице неправильных глаголов с учётом приставки. Проверьте.';
    } else if (irregular) {
      note.className = 'form-note';
      note.textContent = 'Введите формы неправильного глагола вручную.';
    } else {
      note.textContent = '';
    }
    if (!fromInput) {
      // при открытии готового слова только запоминаем подсказку
      if (use) Object.assign(auto, { praesens: use.praesens, praeteritum: use.praeteritum, partizip: use.partizip });
      return;
    }
    for (const f of ['praesens', 'praeteritum', 'partizip']) {
      const el = ov.body.querySelector(`[name=${f}]`);
      const cur = el.value.trim();
      if (cur === '' || cur === auto[f]) {
        el.value = use ? use[f] : '';
        auto[f] = el.value;
      }
    }
    if (use) {
      if (auto.aux !== null && (auto.aux === '' || auto.aux === w.aux)) {
        w.aux = use.aux;
        auto.aux = use.aux;
        ov.body.querySelectorAll('[data-seg=aux] [data-v]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.v === w.aux)));
      }
      const sep = ov.body.querySelector('[name=separable]');
      if (auto.separable === null || sep.checked === auto.separable) {
        sep.checked = use.separable;
        auto.separable = use.separable;
      }
    }
  }

  ov.foot.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'save') save();
    if (act === 'delete') {
      if (confirm(`Удалить «${displayDe(word)}»? Прогресс по слову тоже удалится.`)) {
        removeWords([word.id]);
        toast('Слово удалено');
        ov.close();
        onChange();
      }
    }
  });
  ov.body.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type === 'text') {
      e.preventDefault();
      save();
    }
  });

  function save() {
    readForm();
    if (w.type === 'noun') {
      if (!w.article) return toast('Выберите артикль: der, die или das');
      w.de = w.de.charAt(0).toUpperCase() + w.de.slice(1);
      if (/^[-–¨"]/.test(w.plural)) w.plural = expandPlural(w.de, w.plural);
    }
    if (!w.de) return toast('Введите немецкое слово');
    if (!w.ru) return toast('Введите перевод');
    if (w.type !== 'noun') {
      w.article = '';
      w.plural = '';
    }
    if (w.type !== 'verb') {
      Object.assign(w, { praesens: '', praeteritum: '', partizip: '', aux: 'haben', separable: false, reflexive: false, government: '' });
    }
    const k = wordKey(w);
    const dup = allWords().find((x) => x.id !== w.id && wordKey(x) === k);
    if (dup && !confirm(`Слово «${displayDe(dup)}» уже есть в списке. Всё равно сохранить?`)) return;
    w.updated = Date.now();
    if (isNew) w.created = Date.now();
    saveWords([w]);
    toast(isNew ? 'Слово добавлено' : 'Сохранено');
    ov.close();
    onChange();
  }

  draw();
}

function fmtDate(d) {
  if (!d) return '';
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, m - 1, day).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
}

// ---------- Добавление списком ----------

export function openBulk(onChange) {
  const ov = openOverlay({ title: 'Добавить списком' });
  ov.body.innerHTML = `
    <p class="muted small" style="margin:0 4px">По одному слову на строку: <b>слово; перевод; пример</b>. Разделитель: точка с запятой, запятая или табуляция. Существительные пишите с артиклем: <b>der Tisch; стол</b>, можно с мн. ч.: <b>der Tisch, -e; стол</b> (с разделителем «;»). Для глаголов можно добавить формы: <b>gehen; идти; ; geht; ging; ist gegangen</b>.</p>
    <label class="field"><span>Слова</span>
      <textarea name="text" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="der Bahnhof; вокзал; Der Bahnhof ist dort.&#10;warten; ждать; Ich warte auf dich.&#10;pünktlich; пунктуальный"></textarea></label>
    <div class="field"><span>Тип слов</span>
      <select name="type">
        <option value="auto">Определить автоматически</option>
        <option value="noun">Все существительные</option>
        <option value="verb">Все глаголы</option>
        <option value="other">Все «другое»</option>
      </select></div>
    <label class="field"><span>Добавить тег (необязательно)</span>
      <input type="text" name="tag" autocomplete="off" autocapitalize="off" placeholder="поездка"></label>
    <p class="form-note">Тип «автоматически»: слово с артиклем станет существительным; слово на -en с русским глаголом в переводе (идти, делать) станет глаголом, формы подставятся.</p>`;
  ov.foot.innerHTML = `
    <button type="button" class="btn primary block" data-act="parse">Проверить и добавить</button>
    <button type="button" class="btn block" data-act="file">Импорт из файла (JSON, CSV, TXT)</button>`;
  ov.foot.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    const tag = cleanTags(ov.body.querySelector('[name=tag]').value);
    if (act === 'parse') {
      const text = ov.body.querySelector('[name=text]').value;
      if (!text.trim()) return toast('Вставьте список слов');
      const parsed = parseText(text, { forcedType: ov.body.querySelector('[name=type]').value, extraTags: tag });
      openImportPreview(parsed, () => {
        ov.close();
        onChange();
      });
    }
    if (act === 'file') pickFile({ extraTags: tag }, () => {
      ov.close();
      onChange();
    });
  });
  setTimeout(() => ov.body.querySelector('textarea').focus(), 80);
}

export function pickFile(opts, onDone) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,.csv,.txt,.tsv,application/json,text/csv,text/plain,text/tab-separated-values';
  input.style.display = 'none';
  document.body.append(input);
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.remove();
    if (!file) return;
    try {
      const text = await readFileText(file);
      openImportPreview(parseAny(text, file.name, opts), onDone, file.name);
    } catch (e) {
      console.error(e);
      toast('Не удалось прочитать файл');
    }
  });
  input.click();
}

// ---------- Предпросмотр импорта ----------

export function openImportPreview(parsed, onDone, filename = '') {
  const an = analyze(parsed);
  const ov = openOverlay({ title: filename ? `Импорт: ${filename}` : 'Предпросмотр' });
  let dupMode = 'skip';
  const item = (it, extra = '') => {
    const w = it.word;
    const forms =
      w.type === 'verb' && w.praesens
        ? ` <small>(${esc(w.praesens)}, ${esc(w.praeteritum)}, ${w.aux === 'sein' ? 'ist' : 'hat'} ${esc(w.partizip)}${it.auto ? ', формы подставлены' : ''})</small>`
        : '';
    return `<li>${deHtml(w)} — ${esc(w.ru)}${forms}${extra}</li>`;
  };
  const list = (arr, fn, max = 200) =>
    `<ul class="imp-list">${arr.slice(0, max).map(fn).join('')}${arr.length > max ? `<li class="muted">…и ещё ${arr.length - max}</li>` : ''}</ul>`;

  function draw() {
    const willAdd = an.fresh.length + (dupMode === 'replace' ? an.dups.length : 0);
    ov.body.innerHTML = `
      <div class="imp-summary">
        <div class="imp-line"><span>Найдено слов</span><b>${an.items.length}</b></div>
        <div class="imp-line"><span>Новых</span><b>${an.fresh.length}</b></div>
        <div class="imp-line"><span>Уже есть в списке</span><b>${an.dups.length}</b></div>
        ${an.repeats.length ? `<div class="imp-line"><span>Повторы внутри файла (пропустятся)</span><b>${an.repeats.length}</b></div>` : ''}
        <div class="imp-line"><span>Не удалось разобрать</span><b style="color:${an.errors.length ? 'var(--bad)' : 'inherit'}">${an.errors.length}</b></div>
      </div>
      ${
        an.dups.length
          ? `<div class="section-title">Слова, которые уже есть</div>
             <div class="seg" data-seg="dup">
               <button type="button" data-v="skip" aria-pressed="${dupMode === 'skip'}">Пропустить</button>
               <button type="button" data-v="replace" aria-pressed="${dupMode === 'replace'}">Заменить</button>
             </div>
             <p class="form-note">${
               dupMode === 'skip'
                 ? 'Существующие слова останутся без изменений.'
                 : parsed.json
                   ? 'Слова и прогресс заменятся данными из файла.'
                   : 'Перевод, пример и формы обновятся из файла, прогресс сохранится. Пустые поля в файле ничего не стирают.'
             }</p>
             ${list(an.dups, (it) => item(it))}`
          : ''
      }
      ${an.fresh.length ? `<div class="section-title">Новые слова</div>${list(an.fresh, (it) => item(it))}` : ''}
      ${
        an.errors.length
          ? `<div class="section-title">Не удалось разобрать</div>${list(
              an.errors,
              (e) => `<li class="err">${e.line ? `Строка ${e.line}: ` : ''}${esc(e.reason)}${e.text ? `<br><small>${esc(e.text)}</small>` : ''}</li>`
            )}`
          : ''
      }`;
    ov.foot.innerHTML = `<button type="button" class="btn primary block" data-act="go" ${willAdd ? '' : 'disabled'}>${
      willAdd ? `Импортировать (${willAdd})` : 'Нечего импортировать'
    }</button>`;
    ov.body.querySelector('[data-seg=dup]')?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]');
      if (!b) return;
      dupMode = b.dataset.v;
      draw();
    });
  }

  ov.foot.addEventListener('click', async (e) => {
    if (!e.target.closest('[data-act=go]')) return;
    e.target.disabled = true;
    const r = await applyImport(an, dupMode);
    const parts = [];
    if (r.added) parts.push(`добавлено ${r.added}`);
    if (r.updated) parts.push(`обновлено ${r.updated}`);
    if (r.unchanged) parts.push(`без изменений ${r.unchanged}`);
    if (r.skipped) parts.push(`пропущено ${r.skipped}`);
    toast(parts.length ? parts.join(', ').replace(/^./, (c) => c.toUpperCase()) : 'Ничего не изменилось', 3000);
    ov.close();
    onDone?.();
  });
  draw();
}
