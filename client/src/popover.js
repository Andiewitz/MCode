// Anchored popover controller shared by the menu, settings, and projects
// switchers. It handles open/close state, outside clicks, Escape, and the
// anchor's aria-expanded flag; each popover supplies its own placement and
// render callbacks.

export function createPopover({ element, anchor, render, place, closeSiblings }) {
  let open = false;

  const onOutside = (event) => {
    if (element.contains(event.target) || anchor.contains(event.target)) return;
    hide();
  };
  const onKey = (event) => {
    if (event.key === 'Escape') hide();
  };

  function show() {
    closeSiblings?.();
    render?.();
    // Measure and place while the popover is still invisible. A fixed element
    // that has no coordinates yet lays out at its static position, and WebKit
    // can composite that first frame (with its backdrop blur) before the
    // coordinates land, which reads as a flash in the wrong spot.
    element.classList.add('placing');
    element.classList.remove('hidden');
    place?.(anchor.getBoundingClientRect(), element);
    element.getBoundingClientRect(); // flush the placement before the reveal
    element.classList.remove('placing');
    anchor.setAttribute('aria-expanded', 'true');
    open = true;
    setTimeout(() => document.addEventListener('pointerdown', onOutside), 0);
    document.addEventListener('keydown', onKey);
  }

  function hide() {
    if (!open) return;
    open = false;
    element.classList.add('hidden');
    anchor.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onOutside);
    document.removeEventListener('keydown', onKey);
  }

  function toggle() {
    if (open) hide();
    else show();
  }

  return { show, hide, toggle, isOpen: () => open };
}

// Below the anchor, flipping above when there is no room. Used by the menu
// and project switcher.
export function placeBelow(rect, element, { clampLeft = true } = {}) {
  const height = element.offsetHeight;
  if (rect.bottom + height + 8 > window.innerHeight) {
    element.style.top = 'auto';
    element.style.bottom = `${window.innerHeight - rect.top + 6}px`;
    element.style.transformOrigin = 'bottom left';
  } else {
    element.style.bottom = 'auto';
    element.style.top = `${rect.bottom + 6}px`;
    element.style.transformOrigin = 'top left';
  }
  const left = Math.min(rect.left, window.innerWidth - element.offsetWidth - 8);
  element.style.left = `${clampLeft ? Math.max(8, left) : left}px`;
}

// To the right of the anchor, clamped inside the viewport. Used by settings.
export function placeBeside(rect, element) {
  const width = element.offsetWidth;
  const height = element.offsetHeight;
  const left = Math.max(8, Math.min(rect.right + 8, window.innerWidth - width - 8));
  const top = Math.max(8, Math.min(rect.bottom - height, window.innerHeight - height - 8));
  element.style.left = `${left}px`;
  element.style.top = `${top}px`;
  element.style.transformOrigin = 'top left';
}
