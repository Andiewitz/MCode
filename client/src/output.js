// Output log panel: timestamped status lines and the unread dot on the
// Output tab. `isActive()` lets the panel decide whether a new line is
// unread without knowing about the shell state machine.

import { $ } from './dom.js';

function stamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function createOutput({ isActive = () => false } = {}) {
  const logEl = $('output-log');
  const dotEl = $('out-dot');

  function log(text, kind = '') {
    const line = document.createElement('div');
    line.className = `tl${kind ? ` ${kind}` : ''}`;
    line.textContent = `[${stamp()}] ${text}`;
    const stick = logEl.scrollTop + logEl.clientHeight >= logEl.scrollHeight - 24;
    logEl.appendChild(line);
    if (stick) logEl.scrollTop = logEl.scrollHeight;
    if (!isActive()) dotEl.classList.remove('hidden');
  }

  function markRead() {
    dotEl.classList.add('hidden');
  }

  return { log, markRead, setStatus: log };
}
