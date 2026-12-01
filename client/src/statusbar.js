// Status bar: project chip, breadcrumb trail, cursor position, and language
// stats. The editor owns the active-file info; this module only renders it.

import { $, el } from './dom.js';
import { baseName, relativeTo } from './path.js';
import { replay } from './motion.js';

const CHEVRON_SEP =
  '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';

export function createStatusBar() {
  const projectChip = $('project-chip');
  const projectName = $('project-name');
  const breadcrumbs = $('breadcrumbs');
  const sbPos = $('sb-pos');
  const sbSpaces = $('sb-spaces');
  const sbEol = $('sb-eol');
  const sbLang = $('sb-lang');
  let shownPath = null;

  function crumb(className, text) {
    return el('span', className, text);
  }

  function update({ rootPath, rootName, info }) {
    const projectLabel = rootPath ? rootName || baseName(rootPath) : 'Projects';
    if (projectName.textContent !== projectLabel) projectName.textContent = projectLabel;
    projectChip.title = rootPath ? `${rootPath} — switch project` : 'Switch project';
    projectChip.setAttribute(
      'aria-label',
      rootPath ? `Project: ${rootName || baseName(rootPath)}` : 'Projects'
    );

    const rootCrumb = crumb('crumb-dim', rootPath || 'No project');
    rootCrumb.title = rootPath || '';
    breadcrumbs.replaceChildren(rootCrumb);
    if (info?.path && rootPath) {
      let rel = relativeTo(rootPath, info.path);
      const parts = rel.split(/[\\/]/).filter(Boolean);
      for (const part of parts.slice(0, -1)) {
        breadcrumbs.insertAdjacentHTML('beforeend', CHEVRON_SEP);
        breadcrumbs.appendChild(crumb('crumb-dim', part));
      }
      if (parts.length) {
        breadcrumbs.insertAdjacentHTML('beforeend', CHEVRON_SEP);
        breadcrumbs.appendChild(crumb('crumb-file', parts.at(-1)));
      }
    }
    // Only a file switch re-enters; cursor moves leave the trail alone.
    const pathKey = info?.path ?? '';
    if (pathKey !== shownPath) {
      shownPath = pathKey;
      replay(breadcrumbs, 'crumbs-in');
    }

    if (info) {
      sbSpaces.textContent = `Spaces: ${info.spaces}`;
      sbEol.textContent = info.eol;
      sbLang.textContent = info.language;
    } else {
      sbSpaces.textContent = 'Spaces: 2';
      sbEol.textContent = 'LF';
      sbLang.textContent = 'Plain Text';
    }
  }

  function setCursor(pos) {
    sbPos.textContent = `Ln ${pos.line}, Col ${pos.column}`;
  }

  return { update, setCursor };
}
