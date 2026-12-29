/** h('button', { class: 'x', onclick }, 'текст', вузол) */
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === false || v == null) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'class') el.className = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat(2).filter((x) => x != null && x !== false));
  return el;
}

const PREFIX = 'shashky:';
export const store = {
  get(key, fallback = null) { try { return JSON.parse(localStorage.getItem(PREFIX + key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { if (value === null) localStorage.removeItem(PREFIX + key); else localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch { /* приватний режим */ } },
};

let cleanup = [];
export const onLeave = (fn) => cleanup.push(fn);
/** Показує новий екран і зупиняє все, що працювало на попередньому. */
export function show(...nodes) {
  cleanup.forEach((fn) => fn());
  cleanup = [];
  document.title = 'Шашки';
  document.querySelectorAll('dialog').forEach((d) => d.remove());
  document.getElementById('app').replaceChildren(...nodes);
  window.scrollTo(0, 0);
}

/** Дія з кнопки або форми: блокує кнопку на час запиту, помилку пише поруч. */
export async function run(button, action) {
  const box = button.closest('[data-errors]') ?? button.parentElement;
  box.querySelector('.error')?.remove();
  button.disabled = true;
  try { await action(); } catch (e) {
    if (!e.code) throw e;
    if (box.isConnected) box.append(h('p', { class: 'error', role: 'alert' }, e.message));
  } finally { button.disabled = false; }
}

/** Кнопка, яку для важливої дії треба натиснути двічі. */
export function sureButton(label, question, action, cls = 'quiet', ico = null) {
  let armed = false;
  let timer;
  const text = h('span', {}, label);
  const set = (on) => { armed = on; text.textContent = on ? question : label; b.classList.toggle('armed', on); };
  const b = h('button', { type: 'button', class: cls, onclick: () => {
    clearTimeout(timer);
    if (armed) { set(false); action(b); return; }
    set(true);
    timer = setTimeout(() => set(false), 4000);
  } }, ico, text);
  return b;
}

export function choice(name, options, value, onpick) {
  return h('div', { class: 'choice', role: 'radiogroup' }, options.map(([val, text]) => h('label', {},
    h('input', { type: 'radio', name, value: val, checked: val === value, onchange: () => onpick(val) }), h('span', {}, text))));
}
