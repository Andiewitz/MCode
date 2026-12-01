// Problems panel: renders the marker list pushed by the editor.

import { $, el, elSpan } from './dom.js';
import { errorIcon, warningIcon, infoIcon } from './icons.js';

export function createProblemsPanel({ onReveal }) {
  const listEl = $('problems-list');
  const countEl = $('prob-count');
  const dotEl = $('prob-dot');
  let items = [];

  function render() {
    const count = items.length;
    countEl.textContent = String(count);
    countEl.classList.toggle('hidden', count === 0);
    dotEl.classList.toggle('hidden', count === 0);

    if (count === 0) {
      listEl.replaceChildren(elSpan('empty-note', 'No problems detected'));
      return;
    }

    listEl.replaceChildren(
      ...items.map((problem) => {
        const row = el('button', 'problem-row');
        row.type = 'button';
        const icon = el(
          'span',
          `icon ${
            problem.severity >= 8 ? 'sev-error' : problem.severity >= 4 ? 'sev-warning' : 'sev-info'
          }`
        );
        icon.innerHTML =
          problem.severity >= 8 ? errorIcon : problem.severity >= 4 ? warningIcon : infoIcon;
        const msg = el('span', 'p-msg', problem.message);
        const spacer = el('span');
        spacer.style.flex = '1';
        const loc = el('span', 'p-loc', `${problem.name} ${problem.line}:${problem.column}`);
        row.append(icon, msg, spacer, loc);
        row.title = problem.path;
        row.addEventListener('click', () => onReveal(problem));
        return row;
      })
    );
    // No entrance here: the list is rebuilt on every marker sync while the
    // user types. The panel entrance covers arriving at the view.
  }

  return {
    render,
    set(list) {
      items = list;
      render();
    },
    get items() {
      return items;
    },
  };
}
