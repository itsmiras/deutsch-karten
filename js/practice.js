// Ежедневная сессия карточек и режимы тренировки.
import { state } from './store.js';
import { answerDaily, answerPractice, streak } from './srs.js';
import { esc, normAnswer, plural, shuffle } from './util.js';
import { displayDe, pluralStr, praesensStr, praeteritumStr, perfektStr, auxWord } from './model.js';
import { openOverlay, frontHtml, backHtml, deHtml, speakBtn } from './ui.js';

let keyHandler = null;
function setKeys(fn) {
  if (keyHandler) document.removeEventListener('keydown', keyHandler);
  keyHandler = fn;
  if (fn) document.addEventListener('keydown', fn);
}
const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);

function summaryHtml(title, right, total, extra = '') {
  const s = streak();
  return `<div class="summary">
    <div class="big">${right} / ${total}</div>
    <div class="done-msg">${esc(title)}</div>
    <p class="muted">${right === total ? 'Все ответы верные.' : `Верно с первого раза: ${right} из ${total}.`}</p>
    ${s ? `<p class="muted">Серия: ${s} ${plural(s, 'день', 'дня', 'дней')} подряд</p>` : ''}
    ${extra}
  </div>`;
}

// ---------- Карточки «Знаю / Не знаю» ----------
// mode: 'daily' двигает слова по коробкам, 'weak' меняет только статистику ошибок
export function startCards({ cards, mode = 'daily', title = 'Сегодня', onDone }) {
  const ov = openOverlay({
    title,
    onClose: () => {
      setKeys(null);
      onDone?.();
    },
  });
  const queue = cards.map((c) => ({ ...c, relearn: false }));
  const total = queue.length;
  const requeued = {};
  let answered = 0;
  let right = 0;
  let flipped = false;

  function render() {
    while (queue.length && !state.words.get(queue[0].id)) queue.shift();
    if (!queue.length) return finish();
    const c = queue[0];
    const w = state.words.get(c.id);
    flipped = false;
    ov.right.textContent = `${Math.min(answered + 1, total)} / ${total}`;
    ov.body.innerHTML = `
      <div class="progress"><div style="width:${(answered / total) * 100}%"></div></div>
      <div class="card-wrap">
        <div class="card" role="button" tabindex="0" aria-label="Перевернуть карточку">
          <div class="face front">${frontHtml(w, c.reverse)}</div>
          <div class="face back" aria-hidden="true">${backHtml(w)}</div>
        </div>
      </div>
      ${c.relearn ? '<p class="center muted small">Повтор слова, которое вы не вспомнили</p>' : ''}`;
    const card = ov.body.querySelector('.card');
    card.addEventListener('click', flip);
    renderFoot();
  }

  function renderFoot() {
    if (!flipped) {
      ov.foot.innerHTML = `<button type="button" class="btn primary block" data-act="flip">Показать ответ</button>`;
    } else {
      ov.foot.innerHTML = `<div class="btn-row">
        <button type="button" class="btn bad" data-act="no">Не знаю</button>
        <button type="button" class="btn ok" data-act="yes">Знаю</button>
      </div>`;
    }
  }

  function flip() {
    const card = ov.body.querySelector('.card');
    if (!card) return;
    flipped = !flipped;
    card.classList.toggle('flipped', flipped);
    card.querySelector('.front').setAttribute('aria-hidden', String(flipped));
    card.querySelector('.back').setAttribute('aria-hidden', String(!flipped));
    renderFoot();
  }

  function answer(known) {
    const c = queue.shift();
    const w = state.words.get(c.id);
    if (w && !c.relearn) {
      if (mode === 'daily') answerDaily(w, known);
      else answerPractice(w, known);
      answered++;
      if (known) right++;
    }
    if (w && !known && (requeued[c.id] || 0) < 2) {
      requeued[c.id] = (requeued[c.id] || 0) + 1;
      queue.splice(Math.min(3, queue.length), 0, { id: c.id, reverse: false, relearn: true });
    }
    render();
  }

  function finish() {
    setKeys(null);
    ov.right.textContent = '';
    ov.body.innerHTML = summaryHtml('Готово!', right, total);
    ov.foot.innerHTML = `<button type="button" class="btn primary block" data-act="close">Готово</button>`;
  }

  ov.foot.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'flip') flip();
    else if (act === 'yes') answer(true);
    else if (act === 'no') answer(false);
    else if (act === 'close') ov.close();
  });

  setKeys((e) => {
    if (typing(e) || !queue.length) return;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      flip();
    } else if (flipped && (e.key === 'ArrowRight' || e.key === 'k' || e.key === '2')) answer(true);
    else if (flipped && (e.key === 'ArrowLeft' || e.key === 'j' || e.key === '1')) answer(false);
  });

  render();
}

// ---------- Проверка ответов ----------

function variants(de) {
  const out = new Set([de]);
  de.split('/').forEach((p) => p.trim() && out.add(p.trim()));
  const noParen = de.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
  if (noParen) out.add(noParen);
  return [...out];
}

export function checkWritten(w, input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  if (w.type === 'noun') {
    const m = raw.match(/^(der|die|das)\s+(.+)$/i);
    const art = m ? m[1].toLowerCase() : null;
    const body = m ? m[2] : raw;
    const exact = variants(w.de).some((v) => normAnswer(body, true) === normAnswer(v, true));
    if (!exact) {
      const ci = variants(w.de).some((v) => normAnswer(body) === normAnswer(v));
      return ci ? { ok: false, note: 'Существительные пишутся с большой буквы.' } : { ok: false };
    }
    if (art && art !== w.article) return { ok: false, note: `Неверный артикль: правильно ${w.article}.` };
    if (!art) return { ok: true, note: `Не забывайте артикль: ${w.article} ${w.de}.` };
    return { ok: true };
  }
  const body = w.type === 'verb' ? raw.replace(/^sich\s+/i, '') : raw;
  const ok = variants(w.de).some((v) => normAnswer(body) === normAnswer(v));
  return { ok };
}

const cleanForm = (s) =>
  normAnswer(s)
    .replace(/^(er\/sie\/es|er|sie|es)\s+/, '')
    .split(' ')
    .filter((t) => t && t !== 'sich')
    .join(' ');

export function checkForm(field, w, input) {
  const v = cleanForm(input);
  if (!v) return { ok: false };
  if (field === 'praesens') return { ok: v === cleanForm(w.praesens) };
  if (field === 'praeteritum') return { ok: v === cleanForm(w.praeteritum) };
  const [aux, ...rest] = v.split(' ');
  const part = cleanForm(w.partizip);
  const allowed = w.aux === 'sein' ? ['ist'] : w.aux === 'both' ? ['hat', 'ist'] : ['hat'];
  if (aux !== 'hat' && aux !== 'ist') {
    return v === part ? { ok: false, note: `Нужен вспомогательный глагол: ${auxWord(w.aux)} ${w.partizip}` } : { ok: false };
  }
  if (rest.join(' ') !== part) return { ok: false };
  if (!allowed.includes(aux)) return { ok: false, note: `Вспомогательный глагол: ${auxWord(w.aux)}` };
  return { ok: true };
}

// ---------- «Напиши слово» ----------

const UMLAUTS = ['ä', 'ö', 'ü', 'ß', 'Ä', 'Ö', 'Ü'];
function umlautKeys() {
  return `<div class="umlauts">${UMLAUTS.map((c) => `<button type="button" data-ch="${c}" tabindex="-1">${c}</button>`).join('')}</div>`;
}
function wireUmlauts(root) {
  root.querySelectorAll('[data-ch]').forEach((b) => {
    // pointerdown + preventDefault: поле не теряет фокус, клавиатура iPhone не прячется
    b.addEventListener('pointerdown', (e) => e.preventDefault());
    b.addEventListener('click', () => {
      const input = root.querySelector('input:focus') || root.querySelector('input[data-last]') || root.querySelector('input');
      if (!input || input.readOnly) return;
      const s = input.selectionStart ?? input.value.length;
      const en = input.selectionEnd ?? input.value.length;
      input.setRangeText(b.dataset.ch, s, en, 'end');
      input.focus();
    });
  });
  root.querySelectorAll('input').forEach((i) =>
    i.addEventListener('focus', () => {
      root.querySelectorAll('input[data-last]').forEach((x) => x.removeAttribute('data-last'));
      i.setAttribute('data-last', '');
    })
  );
}

const inputAttrs = 'autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" lang="de" enterkeyhint="done"';

export function startWrite(words, onDone) {
  runQuiz({
    title: 'Напиши слово',
    words,
    onDone,
    render(w, ov, api) {
      const hint = w.type === 'noun' ? 'существительное, лучше с артиклем' : w.type === 'verb' ? 'глагол, инфинитив' : '';
      ov.body.innerHTML = `
        ${api.progress()}
        <div class="ask">
          ${hint ? `<div class="kind">${hint}</div>` : ''}
          <div class="ru-big">${esc(w.ru)}</div>
        </div>
        <input class="input answer-input" type="text" ${inputAttrs} placeholder="по-немецки" aria-label="Ответ по-немецки">
        ${umlautKeys()}
        <div class="fb"></div>`;
      const input = ov.body.querySelector('input');
      wireUmlauts(ov.body);
      let done = false;
      const footAsk = () => {
        ov.foot.innerHTML = `<div class="btn-row">
          <button type="button" class="btn" data-a="skip">Не знаю</button>
          <button type="button" class="btn primary" data-a="check">Проверить</button></div>`;
      };
      const show = (res) => {
        done = true;
        input.readOnly = true;
        input.classList.add(res.ok ? 'ok' : 'bad');
        ov.body.querySelector('.fb').innerHTML = `
          <div class="feedback ${res.ok ? 'ok' : 'bad'}">
            <div class="fb-title">${res.ok ? 'Верно' : 'Неверно'}</div>
            <div class="fb-answer">${deHtml(w)} ${speakBtn(displayDe(w), true)}</div>
            ${res.note ? `<div class="fb-note">${esc(res.note)}</div>` : ''}
          </div>`;
        api.answer(res.ok);
        ov.foot.innerHTML = `<button type="button" class="btn primary block" data-a="next">Дальше</button>`;
        ov.foot.querySelector('[data-a=next]').focus({ preventScroll: true });
      };
      const check = () => {
        if (done) return api.next();
        const res = checkWritten(w, input.value);
        if (!res) return input.focus();
        show(res);
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          check();
        }
      });
      footAsk();
      ov.foot.onclick = (e) => {
        const a = e.target.closest('[data-a]')?.dataset.a;
        if (a === 'check') check();
        else if (a === 'skip') show({ ok: false });
        else if (a === 'next') api.next();
      };
      setTimeout(() => input.focus(), 60);
    },
  });
}

// ---------- «Артикли» ----------

export function startArticles(words, onDone) {
  runQuiz({
    title: 'Артикли',
    words,
    onDone,
    render(w, ov, api) {
      ov.body.innerHTML = `
        ${api.progress()}
        <div class="ask" style="margin:auto 0">
          <div class="kind">der, die или das?</div>
          <div class="de-big">${esc(w.de)}</div>
          <div class="ru-line muted">${esc(w.ru)}</div>
          <div class="fb"></div>
        </div>`;
      ov.foot.innerHTML = `<div class="art-btns">
        ${['der', 'die', 'das'].map((a) => `<button type="button" class="btn ${a}" data-art="${a}">${a}</button>`).join('')}
      </div>`;
      let done = false;
      const pick = (a) => {
        if (done) return api.next();
        done = true;
        const ok = a === w.article;
        ov.foot.querySelectorAll('[data-art]').forEach((b) => {
          if (b.dataset.art === w.article) b.classList.add('is-ok');
          else if (b.dataset.art === a) b.classList.add('is-bad');
        });
        const pl = pluralStr(w);
        ov.body.querySelector('.fb').innerHTML = `<div class="feedback ${ok ? 'ok' : 'bad'}">
          <div class="fb-answer">${deHtml(w)} ${speakBtn(displayDe(w), true)}</div>
          ${pl ? `<div class="fb-note">${esc(pl)}</div>` : ''}</div>`;
        api.answer(ok);
        if (ok) setTimeout(() => api.isCurrent(w) && api.next(), 900);
        else {
          ov.foot.insertAdjacentHTML('beforeend', `<button type="button" class="btn primary block" data-next style="margin-top:10px">Дальше</button>`);
        }
      };
      ov.foot.onclick = (e) => {
        if (e.target.closest('[data-next]')) return api.next();
        const b = e.target.closest('[data-art]');
        if (b) pick(b.dataset.art);
      };
      api.keys((e) => {
        if (e.key === '1' || e.key === '2' || e.key === '3') pick(['der', 'die', 'das'][+e.key - 1]);
        else if (done && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          api.next();
        }
      });
    },
  });
}

// ---------- «Формы глаголов» ----------

export function startForms(words, onDone) {
  runQuiz({
    title: 'Формы глаголов',
    words,
    onDone,
    render(w, ov, api) {
      const fields = [
        ['praesens', 'Präsens: er/sie/es …', 'er …', praesensStr(w)],
        ['praeteritum', 'Präteritum: er/sie/es …', 'er …', praeteritumStr(w)],
        ['perfekt', 'Perfekt: er/sie/es … (hat/ist + Partizip II)', 'hat/ist …', perfektStr(w)],
      ];
      ov.body.innerHTML = `
        ${api.progress()}
        <div class="ask">
          <div class="de-big">${deHtml(w)}</div>
          <div class="ru-line muted">${esc(w.ru)}</div>
        </div>
        ${fields
          .map(
            ([f, label, ph]) => `<label class="field"><span>${label}</span>
              <input type="text" data-f="${f}" ${inputAttrs} placeholder="${ph}"></label>`
          )
          .join('')}
        ${umlautKeys()}
        <div class="fb"></div>`;
      wireUmlauts(ov.body);
      const inputs = [...ov.body.querySelectorAll('input[data-f]')];
      let done = false;
      const check = () => {
        if (done) return api.next();
        let all = true;
        const notes = [];
        inputs.forEach((inp, i) => {
          const res = checkForm(inp.dataset.f, w, inp.value);
          inp.readOnly = true;
          inp.classList.add(res.ok ? 'ok' : 'bad');
          if (!res.ok) {
            all = false;
            inp.closest('.field').insertAdjacentHTML('beforeend', `<div class="correct">${esc('er ' + fields[i][3])}</div>`);
            if (res.note) notes.push(res.note);
          }
        });
        done = true;
        ov.body.querySelector('.fb').innerHTML = `<div class="feedback ${all ? 'ok' : 'bad'}">
          <div class="fb-title">${all ? 'Всё верно' : 'Есть ошибки'}</div>
          ${notes.map((n) => `<div class="fb-note">${esc(n)}</div>`).join('')}
        </div>`;
        api.answer(all);
        ov.foot.innerHTML = `<button type="button" class="btn primary block" data-a="next">Дальше</button>`;
        ov.foot.querySelector('[data-a=next]').focus({ preventScroll: true });
      };
      inputs.forEach((inp, i) =>
        inp.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          if (done) return api.next();
          if (i < inputs.length - 1) inputs[i + 1].focus();
          else check();
        })
      );
      ov.foot.innerHTML = `<button type="button" class="btn primary block" data-a="check">Проверить</button>`;
      ov.foot.onclick = (e) => {
        const a = e.target.closest('[data-a]')?.dataset.a;
        if (a === 'check') check();
        else if (a === 'next') api.next();
      };
      setTimeout(() => inputs[0].focus(), 60);
    },
  });
}

// ---------- Общая обвязка тренировок ----------

function runQuiz({ title, words, render, onDone }) {
  const list = shuffle(words);
  const total = list.length;
  let i = 0;
  let right = 0;
  let answered = false;
  const ov = openOverlay({
    title,
    onClose: () => {
      setKeys(null);
      onDone?.();
    },
  });
  const api = {
    progress: () => `<div class="progress"><div style="width:${(i / total) * 100}%"></div></div>`,
    answer(ok) {
      if (answered) return;
      answered = true;
      const w = state.words.get(list[i].id);
      if (w) answerPractice(w, ok);
      if (ok) right++;
    },
    next() {
      i++;
      show();
    },
    isCurrent: (w) => list[i] === w && ov.el.isConnected,
    keys: (fn) => setKeys((e) => !typing(e) && fn(e)),
  };
  function show() {
    setKeys((e) => {
      if (!typing(e) && answered && e.key === 'Enter') {
        e.preventDefault();
        api.next();
      }
    });
    answered = false;
    while (i < total && !state.words.get(list[i].id)) i++;
    if (i >= total) {
      setKeys(null);
      ov.right.textContent = '';
      ov.body.innerHTML = summaryHtml('Тренировка завершена', right, total);
      ov.foot.innerHTML = `<button type="button" class="btn primary block">Готово</button>`;
      ov.foot.onclick = () => ov.close();
      return;
    }
    ov.right.textContent = `${i + 1} / ${total}`;
    render(list[i], ov, api);
  }
  show();
}
