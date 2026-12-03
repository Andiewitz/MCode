// Git panel: branch/remote chips, change list, and the commit flow. Backend
// calls live in git.js; opening a changed file goes through the editor getter.

import { $, el, elSpan } from './dom.js';
import { fetchGitStatus, commit, stage, unstage, diff } from './git.js';
import { invoke, ipcAvailable } from './ipc.js';
import { prettyRemote, joinPath } from './path.js';
import { stagger } from './motion.js';
import { gitIcon, githubIcon, refreshIcon } from './icons.js';

export function createGitPanel({ getRootPath, getEditor, setStatus, logOutput, onChanges }) {
  const branchChip = $('branch-chip');
  const branchName = $('branch-name');
  const remoteChip = $('remote-chip');
  const remoteLabel = $('remote-label');
  const gitDot = $('git-dot');
  const changesEl = $('git-changes');
  const commitMsg = $('commit-msg');
  const commitBtn = $('commit-btn');
  const commitError = $('commit-error');
  const refreshBtn = $('git-refresh');

  let info = null;
  let committing = false;
  let commitFlash = false;
  let commitSuccessTimer = null;
  let timer = null;

  $('branch-icon').innerHTML = gitIcon;
  $('remote-icon').innerHTML = githubIcon;
  refreshBtn.innerHTML = refreshIcon;

  function setRemote(remote) {
    remoteChip.classList.toggle('dim', !remote);
    remoteLabel.textContent = remote ? prettyRemote(remote) : 'no remote found';
    remoteChip.title = remote ? `Remote: ${remote}` : 'No git remote configured';
  }

  // animate only for an explicit click: scheduled refreshes re-render the same
  // rows and must not replay their entrance.
  async function refresh({ animate = false } = {}) {
    const rootPath = getRootPath();
    refreshBtn.classList.add('spinning');
    try {
      info = ipcAvailable() && rootPath ? await fetchGitStatus(rootPath) : null;
    } finally {
      refreshBtn.classList.remove('spinning');
    }
    const changes = info?.changes ?? [];

    branchName.textContent = info?.branch || 'no git';
    branchChip.title = info ? `Branch ${info.branch} — show changes` : 'Git unavailable';
    setRemote(info?.remote ?? null);
    gitDot.classList.toggle('hidden', changes.length === 0);

    onChanges(changes);

    if (!info) {
      changesEl.replaceChildren(elSpan('empty-note', 'Not a git repository\ngit features are off here'));
    } else if (changes.length === 0) {
      changesEl.replaceChildren(elSpan('empty-note', 'Working tree clean'));
    } else {
      changesEl.replaceChildren(
        ...changes.map((change) => {
          const parts = change.path.split('/');
          const row = el('div', `row git-row${change.staged ? ' staged' : ''}`);
          row.tabIndex = 0;
          row.setAttribute('role', 'button');
          row.title = `${change.path} — click for the diff, double-click to open`;

          const stageBtn = el('button', `git-stage${change.staged ? ' on' : ''}`);
          stageBtn.type = 'button';
          stageBtn.setAttribute('aria-pressed', change.staged ? 'true' : 'false');
          stageBtn.setAttribute(
            'aria-label',
            `${change.staged ? 'Unstage' : 'Stage'} ${change.path}`
          );
          stageBtn.appendChild(el('span', 'git-check'));
          stageBtn.addEventListener('click', (event) => {
            event.stopPropagation();
            toggleStage(change);
          });
          row.appendChild(stageBtn);

          row.appendChild(el('span', 'result-file', parts.at(-1)));
          if (parts.length > 1) {
            row.appendChild(el('span', 'lbl', parts.slice(0, -1).join('/')));
          }
          const letter = el('span', 'git-status-letter', change.code);
          letter.dataset.code = change.code;
          row.appendChild(letter);

          row.addEventListener('click', () => openDiff(change));
          row.addEventListener('dblclick', () => openFile(change));
          row.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              openDiff(change);
            }
          });
          return row;
        })
      );
      if (animate) stagger(changesEl);
    }

    if (!committing && !commitFlash) {
      const staged = changes.filter((change) => change.staged).length;
      commitBtn.disabled = changes.length === 0 || !info;
      commitBtn.textContent = !changes.length
        ? 'Commit'
        : staged
          ? `Commit ${staged} staged`
          : `Commit all ${changes.length}`;
    }
  }

  /** Checkbox in the change row: stage / unstage one path. */
  async function toggleStage(change) {
    const rootPath = getRootPath();
    if (!rootPath) return;
    try {
      if (change.staged) await unstage(rootPath, [change.path]);
      else await stage(rootPath, [change.path]);
      await refresh();
    } catch (err) {
      setStatus(`${change.staged ? 'Unstage' : 'Stage'} failed: ${err}`);
    }
  }

  /** Click on a change row: open its unified diff in a read-only tab. */
  async function openDiff(change) {
    const rootPath = getRootPath();
    if (!rootPath) return;
    try {
      const text = await diff(rootPath, change.path, change.staged);
      const scope = change.staged ? 'staged' : 'worktree';
      const fullPath = joinPath(rootPath, change.path);
      getEditor().open({
        name: `${change.path.split('/').pop()} (${scope})`,
        path: `${fullPath} (${scope})`,
        text,
        readOnly: true,
      });
    } catch (err) {
      setStatus(`Diff failed: ${err}`);
    }
  }

  async function openFile(change) {
    try {
      const fullPath = joinPath(getRootPath(), change.path);
      const text = await invoke('fs_read_text_file', { path: fullPath });
      getEditor().open({ name: change.path.split('/').pop(), path: fullPath, text });
    } catch (err) {
      setStatus(`Could not open ${change.path}: ${err}`);
    }
  }

  function reset() {
    info = null;
    branchName.textContent = 'no git';
    setRemote(null);
    gitDot.classList.add('hidden');
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(refresh, 400);
  }

  function showCommitError(message) {
    commitError.textContent = message;
    // Restart the entrance + shake even when the same error fires twice.
    commitError.classList.remove('show');
    commitMsg.classList.remove('invalid');
    void commitError.offsetWidth;
    commitError.classList.add('show');
    commitMsg.classList.add('invalid');
    commitMsg.setAttribute('aria-invalid', 'true');
  }

  function clearCommitError() {
    if (!commitError.textContent) return;
    commitError.textContent = '';
    commitError.classList.remove('show');
    commitMsg.classList.remove('invalid');
    commitMsg.removeAttribute('aria-invalid');
  }

  function flashCommitSuccess() {
    clearTimeout(commitSuccessTimer);
    commitFlash = true;
    commitBtn.textContent = 'Committed';
    commitBtn.classList.add('success');
    commitSuccessTimer = setTimeout(() => {
      commitBtn.classList.remove('success');
      commitFlash = false;
      refresh();
    }, 1400);
  }

  async function doCommit() {
    if (committing) return;
    const message = commitMsg.value.trim();
    if (!message) {
      showCommitError('A commit message is required');
      commitMsg.focus();
      return;
    }
    clearCommitError();
    committing = true;
    commitBtn.disabled = true;
    commitBtn.classList.add('busy');
    commitBtn.setAttribute('aria-busy', 'true');
    commitBtn.textContent = 'Committing…';
    try {
      const result = await commit(getRootPath(), message);
      setStatus(`Committed: ${result || message}`);
      commitMsg.value = '';
      committing = false;
      commitBtn.classList.remove('busy');
      commitBtn.removeAttribute('aria-busy');
      await refresh();
      flashCommitSuccess();
    } catch (err) {
      committing = false;
      commitBtn.classList.remove('busy');
      commitBtn.removeAttribute('aria-busy');
      await refresh();
      showCommitError(`Commit failed: ${err}`);
      logOutput(`Commit failed: ${err}`, 'err');
    }
  }

  function bind() {
    commitBtn.addEventListener('click', doCommit);
    commitMsg.addEventListener('input', clearCommitError);
    commitMsg.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') doCommit();
    });
    refreshBtn.addEventListener('click', () => refresh({ animate: true }));
  }

  return {
    refresh,
    reset,
    schedule,
    bind,
    doCommit,
    get info() {
      return info;
    },
  };
}
