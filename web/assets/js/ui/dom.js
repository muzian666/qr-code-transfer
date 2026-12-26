/**
 * Small DOM helpers. Everything user-derived goes in through textContent, so
 * a hostile file name or message can never become markup.
 */

import { assetIcon, icon } from './icons.js';

export { assetIcon, icon };

function appendChildren(parent, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false || child === true) continue;
    if (Array.isArray(child)) appendChildren(parent, child);
    else if (child instanceof Node) parent.appendChild(child);
    else parent.appendChild(document.createTextNode(String(child)));
  }
}

function applyProps(el, props) {
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'style') {
      if (typeof value === 'string') el.style.cssText = value;
      else Object.assign(el.style, value);
    } else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key === 'text') el.textContent = String(value);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key in el) el[key] = value;
    else el.setAttribute(key, value === true ? '' : String(value));
  }
}

/**
 * h('button', { class: 'btn', type: 'button', onclick: fn }, 'label', icon('check'))
 */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props) applyProps(el, props);
  appendChildren(el, children);
  return el;
}

/**
 * A button. `variant` is one of primary, danger, ghost; `size` is sm or lg.
 */
export function button(label, { variant, size, iconName, block, class: extraClass, ...props } = {}) {
  const classes = ['btn', variant && `btn--${variant}`, size && `btn--${size}`, block && 'btn--block', extraClass]
    .filter(Boolean)
    .join(' ');
  return h(
    'button',
    { type: 'button', class: classes, ...props },
    iconName && icon(iconName, size === 'sm' ? 16 : 18),
    label,
  );
}

export function clear(el) {
  el.replaceChildren();
}

export function setText(el, text) {
  const next = String(text);
  if (el.textContent !== next) el.textContent = next;
}

export function setHidden(el, hidden) {
  el.hidden = hidden;
}

/** Runs a click handler with double confirmation for destructive actions. */
export function armedButton(label, confirmLabel, onConfirm, props = {}) {
  const btn = button(label, props);
  let armed = false;
  let timer = null;
  btn.addEventListener('click', () => {
    if (!armed) {
      armed = true;
      btn.classList.add('btn--danger');
      clear(btn);
      btn.append(icon('alert', 16), confirmLabel);
      timer = setTimeout(() => disarm(), 3000);
      return;
    }
    disarm();
    onConfirm();
  });
  const disarm = () => {
    armed = false;
    clearTimeout(timer);
    btn.classList.remove('btn--danger');
    clear(btn);
    if (props.iconName) btn.append(icon(props.iconName, 16));
    btn.append(label);
  };
  return btn;
}
