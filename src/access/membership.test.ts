import { describe, expect, it } from 'vitest';
import { may, type Operation, type Role, ROLES } from './membership';

describe('the roles (DESIGN.md §12)', () => {
  const table: readonly [Operation, boolean, boolean, boolean][] = [
    // operation, owner, editor, contributor
    ['view', true, true, true],
    ['draft', true, true, true],
    ['discardOthers', true, true, false],
    ['upload', true, true, false],
    ['publish', true, true, false],
    ['manage', true, false, false],
  ];

  it.each(table)('%s', (operation, owner, editor, contributor) => {
    const roles: Role[] = ['owner', 'editor', 'contributor'];
    expect(roles.map((role) => may(role, operation))).toEqual([owner, editor, contributor]);
  });

  it('says who for every operation', () => {
    expect(Object.keys(ROLES).sort()).toEqual(table.map(([operation]) => operation).sort());
  });
});
