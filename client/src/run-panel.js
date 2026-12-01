// Run panel: the built-in cargo presets. Running a preset is delegated to the
// composition root so the panel stays independent of the shell/terminal.

import { $, el } from './dom.js';
import { playIcon, chevronDownIcon, plusIcon } from './icons.js';

export const RUN_PRESETS = [
  { name: 'dev', command: 'cargo run' },
  { name: 'build', command: 'cargo build' },
  { name: 'test', command: 'cargo test' },
  { name: 'check', command: 'cargo check' },
];

export function createRunPanel({ isIpcAvailable, onRun, setStatus }) {
  const listEl = $('run-list');

  $('run-add').innerHTML = plusIcon;
  const runChip = $('run-chip');
  runChip.querySelector('.wg-icon.accent').innerHTML = playIcon(14);
  runChip.querySelector('.wg-icon:last-child').innerHTML = chevronDownIcon;

  function render() {
    listEl.replaceChildren(
      ...RUN_PRESETS.map((preset) => {
        const row = el('button', 'row');
        row.type = 'button';
        row.style.paddingLeft = '8px';
        row.style.height = '30px';
        const icon = el('span');
        icon.innerHTML = playIcon(14);
        icon.style.color = 'var(--green)';
        const name = el('span', null, preset.name);
        name.style.color = preset.name === 'dev' ? 'var(--text-strong)' : '';
        const spacer = el('span');
        spacer.style.flex = '1';
        const cmd = el('span', 'lbl mono', preset.command);
        cmd.style.fontSize = '11px';
        row.append(icon, name, spacer, cmd);
        row.title = `Run "${preset.name}" in the terminal`;
        row.addEventListener('click', () => run(preset));
        return row;
      })
    );
    // Static presets: the side-panel entrance is the only motion they need.
  }

  async function run(preset) {
    if (!isIpcAvailable()) {
      setStatus('Run presets need the Tauri desktop runtime');
      return;
    }
    await onRun(preset);
  }

  return { render, run, presets: RUN_PRESETS };
}
