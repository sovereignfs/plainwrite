'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import { SourceEditor } from '@sovereignfs/ui';
import type { ImageSource, MarkdownEditorProps } from '@sovereignfs/ui/markdown-editor';
import { openBody, type BodyFormat } from './body';

/**
 * **The body editor** (DESIGN.md §7.3, §7.4): the design system's rich Markdown editor with its Markdown view for a `.md` body, and its source
 * editor, with MDX colours, for an `.mdx` one. The text is the person's and is given back only when they change it, whole, with the bytes
 * of what they did not touch (the editors' own promise). Which view a Markdown body opens in is `openBody`'s, once, when it is first shown.
 * The rich editor is loaded in the browser alone: it is ProseMirror, which has no server render.
 */
const MarkdownEditor = dynamic<MarkdownEditorProps>(
  () => import('@sovereignfs/ui/markdown-editor').then((module) => module.MarkdownEditor),
  { ssr: false, loading: () => <p role="status">Loading the editor…</p> },
);

export interface BodyEditorProps {
  /** The body as it is: the draft's, or the file's. */
  value: string;
  onChange: (body: string) => void;
  format: BodyFormat;
  /** What the editor draws an image with for a source in the text; the library's files, by `imageSource`. */
  imageSrc?: ImageSource;
  readOnly?: boolean;
  /** What the editor is called, for people who use a screen reader. */
  label: string;
}

export function BodyEditor({
  value,
  onChange,
  format,
  imageSrc,
  readOnly,
  label,
}: BodyEditorProps) {
  // Decided from the body the editor was opened with, not from each change, so that typing never moves a person between views.
  const [opening] = useState(() => openBody(value, format));
  if (opening.editor === 'source') {
    return (
      <SourceEditor
        value={value}
        onChange={onChange}
        language="mdx"
        aria-label={label}
        readOnly={readOnly}
        lineNumbers
      />
    );
  }
  return (
    <div className="body-editor">
      {opening.reasons.length > 0 ? (
        <div role="note" className="body-editor-note">
          <p>This text is edited as Markdown, since the rich view would change what is in it:</p>
          <ul>
            {opening.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <MarkdownEditor
        value={value}
        onChange={onChange}
        defaultView={opening.editor === 'markdown' ? 'markdown' : 'rich'}
        imageSrc={imageSrc}
        readOnly={readOnly}
        aria-label={label}
      />
    </div>
  );
}
