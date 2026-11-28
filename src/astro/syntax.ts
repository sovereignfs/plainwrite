/**
 * The syntax tree of a content config, as far as the reader looks at it (`parse.ts`). The parser's nodes are read through these few
 * functions, so that a node of an unexpected shape is nothing rather than a failure. Pure.
 */
export interface Node {
  readonly type: string;
  readonly loc?: { readonly start: { readonly line: number } } | null;
  readonly [key: string]: unknown;
}

export const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && typeof (value as Node).type === 'string';

export const child = (node: Node | undefined, key: string): Node | undefined => {
  const value = node?.[key];
  return isNode(value) ? value : undefined;
};

export const children = (node: Node | undefined, key: string): readonly Node[] => {
  const value = node?.[key];
  return Array.isArray(value) ? value.filter(isNode) : [];
};

export const lineOf = (node: Node | undefined): number => node?.loc?.start.line ?? 0;

/** An expression without what TypeScript or brackets put around it. */
export function bare(node: Node | undefined): Node | undefined {
  let out = node;
  while (
    out &&
    /^(TSAsExpression|TSSatisfiesExpression|TSNonNullExpression|TSTypeAssertion|TSInstantiationExpression|ParenthesizedExpression|TypeCastExpression)$/.test(
      out.type,
    )
  ) {
    out = child(out, 'expression');
  }
  return out;
}

export const nameOf = (node: Node | undefined): string | undefined =>
  node?.type === 'Identifier' && typeof node.name === 'string' ? node.name : undefined;

/** A property's key, written as a name or as a string; nothing for a computed one. */
export function keyOf(property: Node): string | undefined {
  if (property.computed === true) return undefined;
  const key = child(property, 'key');
  if (key?.type === 'StringLiteral') return String(key.value);
  if (key?.type === 'NumericLiteral') return String(key.value);
  return nameOf(key);
}

/** Text written out as it is: a string, or a template with nothing put into it. */
export function textOf(node: Node | undefined): string | undefined {
  const value = bare(node);
  if (value?.type === 'StringLiteral') return String(value.value);
  if (value?.type !== 'TemplateLiteral' || children(value, 'expressions').length > 0) {
    return undefined;
  }
  const [only] = children(value, 'quasis');
  const cooked = (only?.value as { cooked?: unknown } | undefined)?.cooked;
  return typeof cooked === 'string' ? cooked : undefined;
}

export type Literal = string | number | boolean | Literal[];

/** A value written out in the file: text, a number, true or false, or a list of such. */
export function literalOf(node: Node | undefined, depth = 0): Literal | undefined {
  const value = bare(node);
  if (!value || depth > 8) return undefined;
  const text = textOf(value);
  if (text !== undefined) return text;
  if (value.type === 'NumericLiteral') return Number(value.value);
  if (value.type === 'BooleanLiteral') return value.value === true;
  if (value.type === 'UnaryExpression' && value.operator === '-') {
    const inner = literalOf(child(value, 'argument'), depth + 1);
    return typeof inner === 'number' ? -inner : undefined;
  }
  if (value.type !== 'ArrayExpression') return undefined;
  const elements = value.elements as readonly unknown[];
  const out = elements.map((each) => (isNode(each) ? literalOf(each, depth + 1) : undefined));
  return out.every((each): each is Literal => each !== undefined) ? out : undefined;
}
