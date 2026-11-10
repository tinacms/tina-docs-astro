import type { JSX } from 'react';

/**
 * What Tina passes a custom `ui.component`. `onChange` takes `never` so this one
 * type fits both list and non-list fields; the pickers call it through `setValue`.
 */
export type FieldProps = {
  field: { label?: string | boolean; description?: string };
  input: { name: string; value?: unknown; onChange: (event: never) => void };
};

/** Type-only, so plain Node (the guards tests) can import the files that mention it. */
export type FieldComponent = (props: FieldProps) => JSX.Element;
