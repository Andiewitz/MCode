// Tiny DOM helpers. The shell builds its UI with document.createElement;
// these keep the repeated class/text setup out of the panel modules.

export const $ = (id) => document.getElementById(id);

export function el(tag, className, textContent) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (textContent !== undefined) node.textContent = textContent;
  return node;
}

export function elSpan(className, textContent) {
  return el('div', className, textContent);
}

export function button(className, textContent) {
  const node = el('button', className, textContent);
  node.type = 'button';
  return node;
}
