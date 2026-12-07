'use client';

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Button,
  Checkbox,
  Combobox,
  FormField,
  Input,
  Select,
  Textarea,
  type ComboboxOption,
} from '@sovereignfs/ui';
import {
  currentValues,
  editsOf,
  initialControls,
  problemKey,
  problemsByPath,
  sameControl,
  shownFields,
  type Control,
  type Controls,
  type FormValues,
} from '@/src/entries/form';
import { validateFields } from '@/src/entries/validate';
import { labelFor } from '@/src/site/draft';
import type { Field } from '@/src/site/schema';

/**
 * **The field form** (DESIGN.md §6.2, §14): one control for each shown field of a collection, from `@sovereignfs/ui`, held in the shape
 * `src/entries/form.ts` gives them. It has no state of its own about the entry: `useFieldForm` holds the controls, and what a save gives
 * back, and what 6.3 says beside each field, come from the same pure functions the server runs.
 *
 * Every control is a native one or the design system's own, so it is reached and changed with the keyboard; a list is reordered with
 * buttons, not by dragging alone. The form is a group of fields, not a `<form>`: the page puts it in one, with `noValidate`, since the
 * messages beside the fields are the validator's and not the browser's.
 */

/** What is chosen from, for a field that names another collection: its entries' ids, by the collection's name (6.3). */
export type References = Readonly<Record<string, readonly ComboboxOption[]>>;

/** How a page puts a picker of its own in the place of an `image` field's box, which the media library (7.3) is for. */
export type ImagePicker = (props: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) => ReactNode;

/** What the form holds while a person edits, and what it says of it. */
export function useFieldForm(
  fields: readonly Field[],
  values: FormValues,
  /** The ids of the entries of each collection a `reference` may name; a collection left out makes its references problems. */
  ids: Readonly<Record<string, readonly string[]>> = {},
) {
  const start = useMemo(() => initialControls(fields, values), [fields, values]);
  const [controls, setControls] = useState<Controls>(start);
  const problems = useMemo(
    () => problemsByPath(validateFields(fields, currentValues(fields, values, controls), { ids })),
    [fields, values, controls, ids],
  );
  /** What a save gives back: only the fields whose control changed. */
  const edits = useMemo(() => editsOf(fields, values, controls), [fields, values, controls]);
  return {
    start,
    controls,
    setControls,
    problems,
    edits,
    changed: Object.keys(edits).length > 0,
    valid: Object.keys(problems).length === 0,
  };
}

interface Context {
  readonly problems: Readonly<Record<string, string>>;
  readonly revealAll: boolean;
  readonly references: References;
  readonly imagePicker: ImagePicker | undefined;
  readonly disabled: boolean;
  readonly prominent: boolean;
}

export interface FieldFormProps {
  fields: readonly Field[];
  /** What the controls started with: `useFieldForm`'s `start`. A problem shows beside a field only once its control has changed from this. */
  start: Controls;
  controls: Controls;
  onChange: (controls: Controls) => void;
  /** Problems by path (`problemsByPath`). */
  problems?: Readonly<Record<string, string>>;
  /** Show every problem, as after a save was tried, and not only those of fields a person has changed. */
  revealAll?: boolean;
  references?: References;
  imagePicker?: ImagePicker;
  disabled?: boolean;
  /**
   * The fields are the entry's title (`titleFieldOf`): a text of one line is drawn large, in a box that grows as it wraps rather than
   * scrolling sideways, and takes no line break, which a title has none of.
   */
  prominent?: boolean;
}

/** The form: a field's control for each shown field, in the model's order. */
export function FieldForm({
  fields,
  start,
  controls,
  onChange,
  problems = {},
  revealAll = false,
  references = {},
  imagePicker,
  disabled = false,
  prominent = false,
}: FieldFormProps) {
  const context: Context = { problems, revealAll, references, imagePicker, disabled, prominent };
  return (
    <div className="field-form">
      <Fields
        fields={fields}
        start={start}
        controls={controls}
        onChange={onChange}
        path={[]}
        context={context}
      />
    </div>
  );
}

function Fields({
  fields,
  start,
  controls,
  onChange,
  path,
  context,
}: {
  fields: readonly Field[];
  start: Controls;
  controls: Controls;
  onChange: (controls: Controls) => void;
  path: readonly string[];
  context: Context;
}) {
  return (
    <>
      {shownFields(fields).map((field) => (
        <FieldControl
          key={field.name}
          field={field}
          path={[...path, field.name]}
          start={start[field.name] ?? ''}
          control={controls[field.name] ?? start[field.name] ?? ''}
          onChange={(control) => onChange({ ...controls, [field.name]: control })}
          context={context}
        />
      ))}
    </>
  );
}

/** What is said beside a field: only where its control has changed (or all is revealed), and for a group of items, of any item. */
function messageFor(
  context: Context,
  path: readonly string[],
  touched: boolean,
  deep: boolean,
): string | undefined {
  if (!touched && !context.revealAll) return undefined;
  const key = problemKey(path);
  const exact = context.problems[key];
  if (exact !== undefined || !deep) return exact;
  const inside = Object.keys(context.problems).find((each) => each.startsWith(`${key}/`));
  return inside === undefined ? undefined : context.problems[inside];
}

const asText = (control: Control): string => (typeof control === 'string' ? control : '');

/**
 * Holds a growing box's height to its words when its width changes, too. The design system's `Textarea` measures it only when its value
 * changes, and a page first drawn at another width (the frame lays a phone out as a desktop until it knows) leaves the title as tall as the
 * narrow box it was measured in.
 */
function Prominent({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const area = box.current?.querySelector('textarea');
    if (!box.current || !area) return;
    let width = 0;
    const observer = new ResizeObserver(([seen]) => {
      const now = seen?.contentRect.width ?? 0;
      if (now === width) return;
      width = now;
      area.style.height = 'auto';
      area.style.height = `${area.scrollHeight}px`;
    });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={box} className="field-prominent-box">
      {children}
    </div>
  );
}
const asItems = (control: Control): readonly string[] => (Array.isArray(control) ? control : []);
const asGroup = (control: Control): Controls =>
  typeof control === 'object' && !Array.isArray(control) ? (control as Controls) : {};

function FieldControl({
  field,
  path,
  start,
  control,
  onChange,
  context,
}: {
  field: Field;
  path: readonly string[];
  start: Control;
  control: Control;
  onChange: (control: Control) => void;
  context: Context;
}) {
  const label = field.label ?? labelFor(field.name);
  const touched = !sameControl(start, control);
  const required = field.required === true;
  const { disabled } = context;
  // The design system names a box after its label, which two fields (or two groups of choices) can share: each has an id of its own.
  const uid = useId();

  switch (field.type) {
    case 'text': {
      const error = messageFor(context, path, touched, false);
      return (
        <FormField
          label={label}
          required={required}
          {...(field.help ? { hint: field.help } : {})}
          {...(error ? { error } : {})}
        >
          {(props) =>
            field.multiline ? (
              <Textarea
                {...props}
                rows={5}
                disabled={disabled}
                value={asText(control)}
                onChange={(event) => onChange(event.target.value)}
              />
            ) : context.prominent ? (
              <Prominent>
                <Textarea
                  {...props}
                  autoGrow
                  rows={1}
                  className="field-prominent"
                  disabled={disabled}
                  value={asText(control)}
                  onChange={(event) => onChange(event.target.value.replace(/[\r\n]+/gu, ' '))}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.preventDefault();
                  }}
                />
              </Prominent>
            ) : (
              <Input
                {...props}
                disabled={disabled}
                value={asText(control)}
                onChange={(event) => onChange(event.target.value)}
              />
            )
          }
        </FormField>
      );
    }

    case 'number': {
      const error = messageFor(context, path, touched, false);
      return (
        <FormField
          label={label}
          required={required}
          {...(field.help ? { hint: field.help } : {})}
          {...(error ? { error } : {})}
        >
          {(props) => (
            <Input
              {...props}
              type="number"
              inputMode="decimal"
              disabled={disabled}
              {...(field.min !== undefined ? { min: field.min } : {})}
              {...(field.max !== undefined ? { max: field.max } : {})}
              {...(field.step !== undefined ? { step: field.step } : {})}
              value={asText(control)}
              onChange={(event) => onChange(event.target.value)}
            />
          )}
        </FormField>
      );
    }

    case 'boolean': {
      const error = messageFor(context, path, touched, false);
      return (
        <div className="field-group">
          <Checkbox
            id={uid}
            label={label}
            disabled={disabled}
            checked={control === true}
            onChange={(checked) => onChange(checked)}
          />
          {field.help && !error ? <p className="field-hint">{field.help}</p> : null}
          {error ? (
            <p className="field-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      );
    }

    case 'date': {
      const error = messageFor(context, path, touched, false);
      return (
        <FormField
          label={label}
          required={required}
          {...(field.help ? { hint: field.help } : {})}
          {...(error ? { error } : {})}
        >
          {(props) => (
            <Input
              {...props}
              type={field.time ? 'datetime-local' : 'date'}
              disabled={disabled}
              value={asText(control)}
              onChange={(event) => onChange(event.target.value)}
            />
          )}
        </FormField>
      );
    }

    case 'select': {
      const error = messageFor(context, path, touched, field.multiple === true);
      if (field.multiple) {
        const chosen = new Set(asItems(control));
        return (
          <fieldset className="field-group" aria-invalid={error ? true : undefined}>
            <legend className="field-legend">
              {label}
              {required ? <span aria-hidden="true"> *</span> : null}
            </legend>
            {field.options.map((option, at) => (
              <Checkbox
                key={option}
                id={`${uid}-${at}`}
                label={option}
                disabled={disabled}
                checked={chosen.has(option)}
                // The model's order, whatever the order of choosing: what the file would hold is what the form starts with.
                onChange={(checked) =>
                  onChange(
                    field.options.filter((one) => (one === option ? checked : chosen.has(one))),
                  )
                }
              />
            ))}
            {field.help && !error ? <p className="field-hint">{field.help}</p> : null}
            {error ? (
              <p className="field-error" role="alert">
                {error}
              </p>
            ) : null}
          </fieldset>
        );
      }
      const value = asText(control);
      // A value the file has that is no choice is shown as it is, so that it is not lost by looking: the validator says what is wrong.
      const options =
        value === '' || field.options.includes(value) ? field.options : [value, ...field.options];
      return (
        <FormField
          label={label}
          required={required}
          {...(field.help ? { hint: field.help } : {})}
          {...(error ? { error } : {})}
        >
          {(props) => (
            <Select
              {...props}
              disabled={disabled}
              value={value}
              onChange={(event) => onChange(event.target.value)}
            >
              <option value="">{required ? 'Choose…' : 'None'}</option>
              {options.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </Select>
          )}
        </FormField>
      );
    }

    case 'list': {
      const error = messageFor(context, path, touched, true);
      return (
        <ListControl
          field={field}
          label={label}
          items={asItems(control)}
          onChange={onChange}
          path={path}
          context={context}
          error={error}
        />
      );
    }

    case 'image': {
      const error = messageFor(context, path, touched, false);
      return (
        <FormField
          label={label}
          required={required}
          {...(field.help ? { hint: field.help } : {})}
          {...(error ? { error } : {})}
        >
          {(props) =>
            context.imagePicker ? (
              context.imagePicker({
                id: props.id,
                label,
                value: asText(control),
                onChange,
                disabled,
              })
            ) : (
              <Input
                {...props}
                spellCheck={false}
                placeholder="/images/photo.jpg"
                disabled={disabled}
                value={asText(control)}
                onChange={(event) => onChange(event.target.value)}
              />
            )
          }
        </FormField>
      );
    }

    case 'reference': {
      const error = messageFor(context, path, touched, false);
      const choices = context.references[field.collection];
      const value = asText(control);
      return (
        <FormField
          label={label}
          required={required}
          {...(field.help ? { hint: field.help } : {})}
          {...(error ? { error } : {})}
        >
          {(props) =>
            choices ? (
              <div className="field-reference">
                <Combobox
                  aria-label={label}
                  disabled={disabled}
                  options={[...choices]}
                  value={value === '' ? null : value}
                  onChange={onChange}
                  placeholder={`Choose from ${labelFor(field.collection).toLowerCase()}`}
                  searchPlaceholder="Search"
                  emptyMessage="Nothing found"
                />
                {value !== '' ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={disabled}
                    aria-label={`Clear ${label}`}
                    onClick={() => onChange('')}
                  >
                    Clear
                  </Button>
                ) : null}
              </div>
            ) : (
              // The collection's entries were not read: the id is typed, and the validator says whether there is such an entry.
              <Input
                {...props}
                spellCheck={false}
                disabled={disabled}
                value={value}
                onChange={(event) => onChange(event.target.value)}
              />
            )
          }
        </FormField>
      );
    }

    case 'object': {
      const error = messageFor(context, path, touched, false);
      return (
        <fieldset className="field-group field-object">
          <legend className="field-legend">{label}</legend>
          {field.help ? <p className="field-hint">{field.help}</p> : null}
          <Fields
            fields={field.fields}
            start={asGroup(start)}
            controls={asGroup(control)}
            onChange={onChange}
            path={path}
            context={context}
          />
          {error ? (
            <p className="field-error" role="alert">
              {error}
            </p>
          ) : null}
        </fieldset>
      );
    }
  }
}

/** A list: an item to a row, each with the buttons that move and remove it, so that nothing needs a pointer. */
function ListControl({
  field,
  label,
  items,
  onChange,
  path,
  context,
  error,
}: {
  field: Extract<Field, { type: 'list' }>;
  label: string;
  items: readonly string[];
  onChange: (control: Control) => void;
  path: readonly string[];
  context: Context;
  error: string | undefined;
}) {
  // A row keeps its identity as it moves, so that a button pressed is still where the focus is after it has moved its row.
  const [keys, setKeys] = useState<readonly number[]>(() => items.map((_, at) => at));
  const rowKeys = keys.length === items.length ? keys : items.map((_, at) => at);
  const { disabled } = context;
  const noun = label.toLowerCase();

  const change = (next: readonly string[], nextKeys: readonly number[]) => {
    setKeys(nextKeys);
    onChange(next);
  };
  const swap = (at: number, to: number) => {
    const next = [...items];
    const moved = [...rowKeys];
    [next[at], next[to]] = [next[to] as string, next[at] as string];
    [moved[at], moved[to]] = [moved[to] as number, moved[at] as number];
    change(next, moved);
  };

  return (
    <fieldset className="field-group" aria-invalid={error ? true : undefined}>
      <legend className="field-legend">
        {label}
        {field.required ? <span aria-hidden="true"> *</span> : null}
      </legend>
      {field.help && !error ? <p className="field-hint">{field.help}</p> : null}
      <ul className="field-list">
        {items.map((item, at) => {
          const name = `${label}, item ${at + 1}`;
          const itemProblem = context.problems[problemKey([...path, at])];
          return (
            <li key={rowKeys[at]} className="field-item">
              {field.of === 'select' ? (
                <Select
                  aria-label={name}
                  disabled={disabled}
                  value={item}
                  {...(itemProblem ? { 'aria-invalid': true } : {})}
                  onChange={(event) =>
                    change(
                      items.map((one, i) => (i === at ? event.target.value : one)),
                      rowKeys,
                    )
                  }
                >
                  <option value="">Choose…</option>
                  {(field.options ?? []).includes(item) || item === '' ? null : (
                    // Not a choice any more: shown as it is, for the validator to say so.
                    <option value={item}>{item}</option>
                  )}
                  {(field.options ?? []).map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input
                  aria-label={name}
                  type={field.of === 'number' ? 'number' : 'text'}
                  {...(field.of === 'number' ? { inputMode: 'decimal' as const } : {})}
                  disabled={disabled}
                  value={item}
                  {...(itemProblem ? { 'aria-invalid': true } : {})}
                  onChange={(event) =>
                    change(
                      items.map((one, i) => (i === at ? event.target.value : one)),
                      rowKeys,
                    )
                  }
                />
              )}
              <span className="member-acts">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Move ${name} up`}
                  disabled={disabled || at === 0}
                  onClick={() => swap(at, at - 1)}
                >
                  Up
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Move ${name} down`}
                  disabled={disabled || at === items.length - 1}
                  onClick={() => swap(at, at + 1)}
                >
                  Down
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove ${name}`}
                  disabled={disabled}
                  onClick={() =>
                    change(
                      items.filter((_, i) => i !== at),
                      rowKeys.filter((_, i) => i !== at),
                    )
                  }
                >
                  Remove
                </Button>
              </span>
            </li>
          );
        })}
      </ul>
      <div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={disabled}
          aria-label={`Add to ${noun}`}
          onClick={() => change([...items, ''], [...rowKeys, Math.max(-1, ...rowKeys) + 1])}
        >
          Add item
        </Button>
      </div>
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
