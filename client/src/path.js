// Path and remote URL formatting shared by the status bar, projects, and git
// panels.

export function baseName(path = '') {
  return path.split(/[\\/]/).filter(Boolean).pop() || path;
}

// Number of path segments, used to prefer shallower files when ranking.
export function pathDepth(path = '') {
  return path.split(/[\\/]/).filter(Boolean).length;
}

export function prettyRemote(url) {
  const cleaned = url.replace(/\.git$/i, '');
  const github = cleaned.match(/github\.com[:/]+(.+)$/i);
  return github ? github[1] : cleaned;
}

// Join a native OS root path with a (possibly `/`-separated) relative path,
// picking the separator that matches the root so the result stays consistent
// with paths returned by the filesystem layer on every platform.
export function joinPath(root = '', relative = '') {
  if (!relative) return root;
  const sep = root.includes('\\') ? '\\' : '/';
  const rel = relative.replace(/[\\/]/g, sep);
  if (!root) return rel;
  if (root.endsWith(sep)) {
    return root + rel.replace(/^[\\/]+/, '');
  }
  return `${root}${sep}${rel.replace(/^[\\/]+/, '')}`;
}

// Strip `root` from an absolute path, handling both `/` and `\` separators.
export function relativeTo(root = '', path = '') {
  if (!root || !path) return path;
  const windows = root.includes('\\');
  const normalizedRoot = root.replace(/[\\/]+$/, '');
  const lowerPath = windows ? path.toLowerCase() : path;
  const lowerRoot = windows ? normalizedRoot.toLowerCase() : normalizedRoot;
  if (lowerPath.startsWith(lowerRoot)) {
    let rest = path.slice(normalizedRoot.length);
    if (rest.startsWith('/') || rest.startsWith('\\')) rest = rest.slice(1);
    return rest;
  }
  return path;
}