import { createElement, type ReactNode } from 'react';

/**
 * Option row for a docs reference picker: the page title, with its file path
 * underneath so two pages with the same title can be told apart. Tina calls
 * `ui.optionComponent` synchronously, so this imports only `react`. Search
 * still matches the path, which is what Tina filters on.
 */
export function docOption(
  values: { title?: unknown },
  sys: { path?: string }
): ReactNode {
  const title = typeof values?.title === 'string' ? values.title.trim() : '';
  if (!title) return createElement('span', null, sys?.path);
  return createElement(
    'span',
    { className: 'flex min-w-0 flex-col' },
    createElement(
      'span',
      { className: 'truncate font-medium', 'data-doc-title': '' },
      title
    ),
    createElement(
      'span',
      { className: 'truncate text-xs text-gray-500', 'data-doc-path': '' },
      sys?.path
    )
  );
}
