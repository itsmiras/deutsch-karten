// Полноэкранные окна, иконки и разметка карточки слова.
import { esc } from './util.js';
import { TYPE_LABEL, displayDe, praesensStr, praeteritumStr, perfektStr, pluralStr } from './model.js';

const svg = (inner) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`;

export const ICON = {
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  speaker: svg('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4.2 4.2 0 010 6M18 6.5a7.8 7.8 0 010 11"/>'),
  search: svg('<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>'),
  chevron: svg('<path d="M6 9l6 6 6-6"/>'),
  flame: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12.6 2.5c.3 2.6-.8 4.3-2.3 5.9C8.6 10.1 7 11.9 7 14.8 7 18.3 9.4 21 12.4 21c3.2 0 5.6-2.6 5.6-6.1 0-2.4-1.1-4-2.3-5.3-.2 1.4-.8 2.4-1.8 3 .4-3.6-.4-7-1.3-10.1z"/></svg>',
  list: svg('<path d="M8.5 6.5h12M8.5 12h12M8.5 17.5h12M4 6.5h.5M4 12h.5M4 17.5h.5"/>'),
};

const stack = [];

export function openOverlay({ title = '', right = '', onClose, closeIcon = 'close' } = {}) {
  const el = document.createElement('div');
  el.className = 'overlay';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.innerHTML = `
    <div class="ov-inner">
      <header class="ov-head">
        <button type="button" class="icon-btn ov-close" aria-label="Закрыть">${ICON[closeIcon]}</button>
        <div class="ov-title">${esc(title)}</div>
        <div class="ov-right">${right}</div>
      </header>
      <div class="ov-body"></div>
      <footer class="ov-foot"></footer>
    </div>`;
  document.getElementById('overlays').append(el);
  const entry = { el, onClose };
  stack.push(entry);
  el.querySelector('.ov-close').addEventListener('click', () => closeOverlay(el));
  return {
    el,
    body: el.querySelector('.ov-body'),
    foot: el.querySelector('.ov-foot'),
    right: el.querySelector('.ov-right'),
    title: el.querySelector('.ov-title'),
    close: () => closeOverlay(el),
  };
}

export function closeOverlay(el) {
  const i = el ? stack.findIndex((e) => e.el === el) : stack.length - 1;
  if (i < 0) return;
  const [entry] = stack.splice(i, 1);
  entry.el.remove();
  entry.onClose?.();
}

export const overlayOpen = () => stack.length > 0;
export const topOverlay = () => stack[stack.length - 1]?.el || null;

// ---------- Карточка слова ----------

export function deHtml(w) {
  if (w.type === 'noun') return `<span class="art-${esc(w.article)}">${esc(w.article)}</span> ${esc(w.de)}`;
  if (w.type === 'verb' && w.reflexive) return `<span class="muted">sich</span> ${esc(w.de)}`;
  return esc(w.de);
}

export function speakBtn(text, small = false) {
  return `<button type="button" class="speak${small ? ' sm' : ''}" data-say="${esc(text)}" aria-label="Озвучить">${ICON.speaker}</button>`;
}

export function formsHtml(w) {
  if (w.type !== 'verb') return '';
  const rows = [
    ['Präsens', praesensStr(w) ? 'er ' + praesensStr(w) : ''],
    ['Präteritum', praeteritumStr(w) ? 'er ' + praeteritumStr(w) : ''],
    ['Perfekt', perfektStr(w) ? 'er ' + perfektStr(w) : ''],
  ].filter((r) => r[1]);
  const badges = [];
  if (w.separable) badges.push('отделяемый');
  if (w.reflexive) badges.push('возвратный');
  return `
    ${rows.length ? `<dl class="forms">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : ''}
    ${badges.length ? `<div class="badges">${badges.map((b) => `<span class="badge">${b}</span>`).join('')}</div>` : ''}
    ${w.government ? `<div class="gov">${esc(w.government)}</div>` : ''}`;
}

export function frontHtml(w, reverse) {
  if (reverse) {
    const hint = w.type === 'noun' ? 'существительное, с артиклем' : w.type === 'verb' ? 'глагол' : 'вспомните по-немецки';
    return `<div class="face-inner">
      <div class="kind">${esc(hint)}</div>
      <div class="ru-big">${esc(w.ru)}</div>
      <div class="hint">Вспомните немецкое слово и нажмите на карточку</div>
    </div>`;
  }
  return `<div class="face-inner">
    <div class="kind">${TYPE_LABEL[w.type]}</div>
    <div class="de-big">${deHtml(w)}</div>
    ${speakBtn(displayDe(w))}
    <div class="hint">Нажмите, чтобы увидеть перевод</div>
  </div>`;
}

export function backHtml(w) {
  const pl = w.type === 'noun' ? pluralStr(w) : '';
  return `<div class="face-inner">
    <div class="de-big">${deHtml(w)}</div>
    ${pl ? `<div class="plural">${esc(pl)}</div>` : ''}
    ${speakBtn(displayDe(w))}
    <div class="ru-line">${esc(w.ru)}</div>
    ${formsHtml(w)}
    ${w.example ? `<div class="example">${esc(w.example)}${speakBtn(w.example, true)}</div>` : ''}
  </div>`;
}

export function boxesHtml(box) {
  return `<span class="boxes" title="Коробка ${box || 0} из 5">${[1, 2, 3, 4, 5]
    .map((b) => `<i class="${(box || 0) >= b ? 'on' : ''}"></i>`)
    .join('')}</span>`;
}
