// Main menu popover: settings and reload. The menu owns its rows and closes
// itself before invoking the selected action.

import { $, el, elSpan } from './dom.js';
import { menuIcon } from './icons.js';
import { createPopover, placeBelow } from './popover.js';

function menuRow(text, action) {
  const btn = el('button', 'menu-row', text);
  btn.type = 'button';
  btn.addEventListener('click', action);
  return btn;
}

export function createMenuPopover({ getVersion, onSettings, onWebSearch, onPalette, closeSiblings }) {
  const pop = $('menu-pop');
  const anchor = $('menu-btn');

  anchor.innerHTML = menuIcon;

  const popover = createPopover({
    element: pop,
    anchor,
    closeSiblings,
    place: (rect, element) => placeBelow(rect, element, { clampLeft: false }),
    render() {
      const version = getVersion();
      pop.replaceChildren(
        menuRow('Command Palette', () => {
          popover.hide();
          onPalette?.();
        }),
        menuRow('Settings', () => {
          popover.hide();
          onSettings();
        }),
        menuRow('Web Search', () => {
          popover.hide();
          onWebSearch?.();
        }),
        elSpan('menu-note', `Moirai ${version ? `v${version}` : ''}`.trim()),
        menuRow('Reload UI', () => location.reload())
      );
    },
  });

  return popover;
}
