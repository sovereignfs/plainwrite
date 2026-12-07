/** A project's name: what its members call it. Pure, so a form can say the same as the server. */
export const MAX_PROJECT_NAME = 80;

export function checkProjectName(
  name: string,
): { readonly ok: true; readonly value: string } | { readonly ok: false; readonly error: string } {
  const value = name.trim();
  if (value === '') return { ok: false, error: 'Give the project a name.' };
  // Counted as people see characters, not as the machine stores them.
  if ([...value].length > MAX_PROJECT_NAME) {
    return { ok: false, error: `A project’s name is ${MAX_PROJECT_NAME} characters at most.` };
  }
  if (/\p{Cc}/u.test(value)) return { ok: false, error: 'A project’s name is one line of text.' };
  return { ok: true, value };
}

/** What a project's site is, in a line, shown on its tile beneath its name. It may be left out. */
export const MAX_PROJECT_DESCRIPTION = 160;

/** A description as given: none when it is empty, and otherwise one line within the limit. Pure, so a form can say the same as the server. */
export function checkProjectDescription(
  description: string,
):
  | { readonly ok: true; readonly value: string | null }
  | { readonly ok: false; readonly error: string } {
  const value = description.trim();
  if (value === '') return { ok: true, value: null };
  if ([...value].length > MAX_PROJECT_DESCRIPTION) {
    return {
      ok: false,
      error: `A project’s description is ${MAX_PROJECT_DESCRIPTION} characters at most.`,
    };
  }
  if (/\p{Cc}/u.test(value)) {
    return { ok: false, error: 'A project’s description is one line of text.' };
  }
  return { ok: true, value };
}
