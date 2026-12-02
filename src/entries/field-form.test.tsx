import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FieldForm, type FieldFormProps } from '@/app/projects/field-form';
import type { Field } from '../site/schema';
import { initialControls, problemsByPath, type Controls } from './form';
import { validateFields } from './validate';

const FIELDS: Field[] = [
  { name: 'title', type: 'text', required: true, help: 'Shown in the list.' },
  { name: 'summary', type: 'text', multiline: true },
  { name: 'views', type: 'number', min: 0, step: 1 },
  { name: 'featured', type: 'boolean' },
  { name: 'date', type: 'date' },
  { name: 'at', type: 'date', time: true },
  { name: 'kind', type: 'select', options: ['post', 'note'] },
  { name: 'tags', type: 'select', options: ['a', 'b'], multiple: true },
  { name: 'scores', type: 'list', of: 'number' },
  { name: 'cover', type: 'image' },
  { name: 'author', type: 'reference', collection: 'authors' },
  { name: 'secret', type: 'text', hidden: true },
  {
    name: 'seo',
    type: 'object',
    fields: [
      { name: 'description', type: 'text' },
      { name: 'robots', type: 'text', hidden: true },
    ],
  },
];

const VALUES = {
  title: 'Hello',
  summary: 'A line',
  views: 3,
  featured: true,
  date: '2026-11-30',
  at: '2026-11-30T09:15:00Z',
  kind: 'post',
  tags: ['b'],
  scores: [1, 2],
  cover: '/img/a.png',
  author: 'ada',
  secret: 'kept',
  seo: { description: 'About', robots: 'noindex' },
};

function render(props: Partial<FieldFormProps> = {}, values: Record<string, unknown> = VALUES) {
  const start = initialControls(FIELDS, values);
  return renderToStaticMarkup(
    <FieldForm fields={FIELDS} start={start} controls={start} onChange={() => {}} {...props} />,
  );
}

describe('the field form', () => {
  it('has a labelled control for every type, each reached by its label', () => {
    const html = render();
    for (const label of ['Title', 'Summary', 'Views', 'Date', 'At', 'Kind', 'Cover', 'Author']) {
      expect(html, label).toMatch(new RegExp(`<label[^>]*for="[^"]+"[^>]*>${label}`));
    }
    // A group of boxes and a list are a fieldset with a legend; a switch is a box with its own label.
    for (const legend of ['Tags', 'Scores', 'Seo']) {
      expect(html, legend).toMatch(new RegExp(`<legend[^>]*>${legend}`));
    }
    expect(html).toContain('Featured');
  });

  it('gives each type the control that holds its value', () => {
    const html = render();
    expect(html).toContain('<textarea');
    expect(html).toMatch(/type="number"[^>]*min="0"[^>]*step="1"/);
    expect(html).toContain('type="date"');
    expect(html).toContain('type="datetime-local"');
    expect(html).toContain('value="2026-11-30T09:15"');
    expect(html).toContain('<select');
    expect(html).toContain('value="/img/a.png"');
  });

  it('shows no hidden field, at any depth, and leaves it to survive', () => {
    const html = render();
    expect(html).not.toContain('Secret');
    expect(html).not.toContain('kept');
    expect(html).not.toContain('Robots');
    expect(html).not.toContain('noindex');
    expect(html).toContain('About');
  });

  it('has a way to move, remove and add for a list, named by its place', () => {
    const html = render();
    for (const name of [
      'Move Scores, item 1 up',
      'Move Scores, item 2 down',
      'Remove Scores, item 2',
      'Add to scores',
    ]) {
      expect(html, name).toContain(`aria-label="${name}"`);
    }
    // The first cannot go up and the last cannot go down.
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Move Scores, item 1 up"/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Move Scores, item 2 down"/);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*aria-label="Move Scores, item 1 down"/);
  });

  it('gives no two boxes the same id, even where two fields offer the same choices', () => {
    const twin: Field[] = [
      { name: 'one', type: 'select', options: ['a', 'b'], multiple: true },
      { name: 'two', type: 'select', options: ['a', 'b'], multiple: true },
    ];
    const start = initialControls(twin, {});
    const html = renderToStaticMarkup(
      <FieldForm fields={twin} start={start} controls={start} onChange={() => {}} />,
    );
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((one) => one[1]);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
  });

  it('says a multiple choice as boxes, the chosen ones checked', () => {
    const html = render();
    expect(html.match(/type="checkbox"/g)).toHaveLength(3);
    expect(html).toMatch(/type="checkbox"[^>]*checked[^>]*>[^]*?b</);
  });

  it('shows a value that is no choice as it is, not as nothing', () => {
    const values = { ...VALUES, kind: 'essay' };
    expect(render({}, values)).toContain('<option value="essay"');
  });

  it('chooses a reference from the other collection, or takes its id where there are none to choose', () => {
    const typed = render();
    expect(typed).toContain('value="ada"');
    expect(typed).not.toContain('Clear Author');
    const chosen = render({ references: { authors: [{ value: 'ada', label: 'Ada' }] } });
    expect(chosen).toContain('Clear Author');
  });

  it('says nothing of a field not yet changed, and what 6.3 says of one that was', () => {
    const emptied = { ...VALUES, title: '' };
    const start = initialControls(FIELDS, VALUES);
    const controls: Controls = { ...start, title: '' };
    const problems = problemsByPath(
      validateFields(FIELDS, { ...VALUES, title: undefined }, { ids: { authors: ['ada'] } }),
    );
    expect(Object.keys(problems)).toContain('title');

    const untouched = renderToStaticMarkup(
      <FieldForm
        fields={FIELDS}
        start={initialControls(FIELDS, emptied)}
        controls={initialControls(FIELDS, emptied)}
        onChange={() => {}}
        problems={problems}
      />,
    );
    expect(untouched).not.toContain('role="alert"');

    const touched = renderToStaticMarkup(
      <FieldForm
        fields={FIELDS}
        start={start}
        controls={controls}
        onChange={() => {}}
        problems={problems}
      />,
    );
    expect(touched).toContain(`role="alert"`);
    expect(touched).toContain('aria-invalid="true"');

    const revealed = renderToStaticMarkup(
      <FieldForm
        fields={FIELDS}
        start={initialControls(FIELDS, emptied)}
        controls={initialControls(FIELDS, emptied)}
        onChange={() => {}}
        problems={problems}
        revealAll
      />,
    );
    expect(revealed).toContain('role="alert"');
  });

  it('marks a required field, and turns every control off where the form is', () => {
    const html = render({ disabled: true });
    expect(html).toContain('aria-hidden="true">*');
    expect(html).not.toMatch(/<input(?![^>]*disabled)[^>]*>/);
    expect(html).not.toMatch(/<button(?![^>]*disabled)[^>]*>/);
  });

  it('lets a page put its own picker in the place of an image field’s box', () => {
    const html = render({
      imagePicker: ({ value }) => <span data-picker>{`picking ${value}`}</span>,
    });
    expect(html).toContain('picking /img/a.png');
  });
});
