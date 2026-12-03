// Explorer policy for entries matched by the project's git ignore rules.
//
// Ignored entries are dimmed by default rather than dropped: a build artifact
// under debug, or a generated file you need to open, stays reachable. Flipping
// the header toggle hides them for good. Keeping the decision here means the
// tree and its tests can't drift apart.

/** Keep `entry` when ignored entries are visible, or when it is not ignored. */
export function passesIgnoreFilter(entry, hideIgnored) {
  return !hideIgnored || !entry?.ignored;
}

/** Row class for a tree entry: ignored rows carry a marker class for dimming. */
export function treeRowClass(base, entry) {
  return entry?.ignored ? `${base} ignored` : base;
}
