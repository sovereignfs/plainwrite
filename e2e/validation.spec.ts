import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import ts from 'typescript';
import { CASES } from '../src/entries/validate.cases.ts';

/**
 * **The validator answers in the browser as it does on the server** (DESIGN.md §6.2): the same table of cases that the unit tests hold it to
 * (`src/entries/validate.cases.ts`), run in each browser on the module's own source, with its types taken off and nothing else, so that
 * anything it needed of the server would fail here.
 */
const SOURCE = new URL('../src/', import.meta.url);
/** A site of the test's own, answered here: nothing of the app, and nothing of the network. */
const HERE = 'http://validator.test';

test('a draft’s fields are judged in the browser as on the server', async ({ page }) => {
  await page.route(`${HERE}/**`, async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/') {
      await route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><title>Cases</title>',
      });
      return;
    }
    const source = readFileSync(new URL(`.${pathname}.ts`, SOURCE), 'utf8');
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    await route.fulfill({ contentType: 'text/javascript', body: outputText });
  });
  await page.goto(`${HERE}/`);

  const answers = await page.evaluate(
    async ({ module, cases }) => {
      const { validateFields } = (await import(
        module
      )) as typeof import('../src/entries/validate.ts');
      return cases.map(({ fields, values, ids }) => validateFields(fields, values, { ids }));
    },
    { module: `${HERE}/entries/validate`, cases: CASES },
  );

  expect(answers).toEqual(CASES.map((each) => each.problems));
});
