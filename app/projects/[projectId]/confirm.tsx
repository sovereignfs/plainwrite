'use client';

import { startTransition, useActionState, useState } from 'react';
import { type ActionResult, Button, ConfirmDialog } from '@sovereignfs/ui';

/** A button whose act is asked about before it is done. `action` is a server action with all it needs bound but the form. */
export function ConfirmedAction({
  action,
  label,
  accessibleLabel,
  title,
  message,
  confirmLabel,
}: {
  action: (previous: ActionResult | null, form: FormData) => Promise<ActionResult>;
  label: string;
  /** Said to those who cannot see which row the button is in. */
  accessibleLabel?: string;
  title: string;
  message: string;
  confirmLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const [result, run, pending] = useActionState(action, null);
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        aria-label={accessibleLabel}
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      <ConfirmDialog
        open={open && !result?.ok}
        onClose={() => setOpen(false)}
        title={title}
        message={message}
        confirmLabel={confirmLabel}
        destructive
        pending={pending}
        error={result && !result.ok ? result.error : undefined}
        onConfirm={() => startTransition(() => run(new FormData()))}
      />
    </>
  );
}
