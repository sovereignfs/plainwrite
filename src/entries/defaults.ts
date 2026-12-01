import type { Field } from '../site/schema';

/**
 * What a new entry starts with (DESIGN.md §6.2): each field's `default`, where it has one, and a group's fields' defaults inside it.
 * A field with none is left out, so a new entry holds only what was chosen. Pure.
 */
export function defaultsOf(fields: readonly Field[]): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const field of fields) {
    if (field.type === 'object') {
      const inner = defaultsOf(field.fields);
      if (Object.keys(inner).length > 0) values[field.name] = inner;
    } else if ('default' in field && field.default !== undefined) {
      values[field.name] = Array.isArray(field.default) ? [...field.default] : field.default;
    }
  }
  return values;
}
