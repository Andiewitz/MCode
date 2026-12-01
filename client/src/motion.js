// One-shot entrance helpers. The keyframes themselves live in styles.css;
// this only replays an animation that already ran, or staggers a fresh list.

export function replay(node, className = 'anim-in') {
  if (!node) return;
  node.classList.remove(className);
  void node.offsetWidth; // restart the keyframe instead of ignoring the class
  node.classList.add(className);
}

// Rows built in one go enter in order. The delay is capped so a long result
// list does not take a second to finish arriving.
export function stagger(container, className = 'anim-in') {
  if (!container) return;
  [...container.children].forEach((child, index) => {
    child.style.setProperty('--i', String(Math.min(index, 10)));
    child.classList.add(className);
  });
}
