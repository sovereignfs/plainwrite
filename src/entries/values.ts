/** The values a frontmatter holds, compared as values: how two are written is no part of it. Pure. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null;
}

/** The same value, whatever order a mapping's keys are in. */
export function same(one: unknown, other: unknown): boolean {
  if (Object.is(one, other)) return true;
  if (Array.isArray(one) || Array.isArray(other)) {
    return (
      Array.isArray(one) &&
      Array.isArray(other) &&
      one.length === other.length &&
      one.every((item, at) => same(item, other[at]))
    );
  }
  if (isRecord(one) && isRecord(other)) {
    const keys = Object.keys(one);
    return (
      keys.length === Object.keys(other).length &&
      keys.every((key) => Object.hasOwn(other, key) && same(one[key], other[key]))
    );
  }
  // What a tag can make of a value (`!!binary`, a set): the same only where it says the same.
  if (typeof one === 'object' && typeof other === 'object' && one !== null && other !== null) {
    return (
      Object.getPrototypeOf(one) === Object.getPrototypeOf(other) &&
      JSON.stringify(plain(one)) === JSON.stringify(plain(other))
    );
  }
  return false;
}

const plain = (value: object): unknown =>
  value instanceof Map || value instanceof Set ? [...value] : value;
