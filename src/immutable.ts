export function isPlainObject(o: any): boolean {
  if (o == null || typeof o !== 'object') return false;
  const proto = Object.getPrototypeOf(o);
  return proto === Object.prototype || proto === null;
}

export function getIn(obj: any, path: string[]): any {
  let cur = obj;
  for (const key of path) {
    if (cur == null) return undefined;
    cur = cur[key];
  }
  return cur;
}

/** Clones only the levels along the path; untouched subtrees keep their references. */
export function setImmutable(node: any, path: string[], value: any): any {
  if (path.length === 0) return value;

  const key = path[0];
  const isIndex = Array.isArray(node);

  if (node != null && !isIndex && !isPlainObject(node)) {
    throw new Error(`setImmutable: cannot descend into non-plain value at "${key}"`);
  }

  if (path.length === 1) {
    if (isIndex) {
      const next = [...node];
      next[+key] = value;
      return next;
    }
    return { ...(node ?? {}), [key]: value };
  }

  const child = (node ?? {})[key];
  const nextChild = setImmutable(child ?? {}, path.slice(1), value);

  if (isIndex) {
    const next = [...node];
    next[+key] = nextChild;
    return next;
  }
  return { ...(node ?? {}), [key]: nextChild };
}
