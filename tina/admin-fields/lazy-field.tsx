import {
  type ComponentType,
  createElement,
  type FC,
  lazy,
  Suspense,
} from 'react';
import type { wrapFieldsWithMeta } from 'tinacms';

/** Props Tina passes to a field component (`input`, `field`, `form`, `meta`, `tinaForm`). */
type NoProps = {};
export type AdminFieldProps = Parameters<
  ReturnType<typeof wrapFieldsWithMeta<NoProps, NoProps>>
>[0];

/**
 * What `ui.component` accepts. Tina types it per field type with a narrower
 * props shape than the props it passes at runtime (`form`, `tinaForm`). A
 * component that accepts `unknown` fits every one of those shapes.
 */
export type TinaUiComponent = FC<unknown>;

/**
 * Wraps a field module in `React.lazy` + `Suspense` so schema files can
 * reference it without a static import of `tinacms`. The `guards` e2e tests
 * import the schema in Node, where the `tinacms` runtime cannot load. Type-only
 * imports above are erased, so this module imports only `react` at runtime.
 *
 * This is not code splitting: Tina's esbuild build inlines the module. Call it
 * once per field at module level (see `index.ts`), never during render.
 */
export function lazyField(
  load: () => Promise<{ default: ComponentType<AdminFieldProps> }>
): TinaUiComponent {
  const Field = lazy(load);
  function LazyField(raw: unknown) {
    // Tina passes the full field props at runtime (see `AdminFieldProps`).
    const props = raw as AdminFieldProps;
    const fallback = createElement(
      'div',
      { className: 'text-sm text-gray-500' },
      createElement(
        'div',
        { className: 'mb-1 font-semibold text-gray-700' },
        typeof props.field.label === 'string' ? props.field.label : null
      ),
      'Loading…'
    );
    return createElement(Suspense, { fallback }, createElement(Field, props));
  }
  return LazyField;
}
