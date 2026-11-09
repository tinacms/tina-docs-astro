import { createElement, type ReactNode } from 'react';

const displayPath = (path: string) => {
  const trimmed = path.replace('/', '');
  return trimmed.length === 0 ? 'home' : trimmed;
};

/**
 * Row label for Settings > Redirects. Tina calls `itemProps().label`
 * synchronously, so this cannot be lazy: the module imports only `react`.
 */
export function redirectLabel(item: {
  source?: string;
  destination?: string;
  permanent?: boolean;
}): ReactNode {
  if (!item.source || !item.destination) return 'Add Redirect';
  // The paths share one line that can shrink; on a narrow form the badge wraps
  // under them instead of squeezing both paths to a letter.
  return createElement(
    'span',
    { className: 'flex w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1' },
    createElement(
      'span',
      { className: 'flex min-w-0 flex-1 basis-[10rem] items-center gap-2' },
      createElement(
        'span',
        {
          className:
            'min-w-0 max-w-[45%] flex-none truncate font-semibold text-orange-600',
        },
        displayPath(item.source)
      ),
      createElement(
        'svg',
        {
          className: 'h-4 w-4 flex-none text-slate-600',
          viewBox: '0 0 20 20',
          fill: 'currentColor',
          'aria-hidden': true,
        },
        createElement('path', {
          fillRule: 'evenodd',
          clipRule: 'evenodd',
          d: 'M10.3 3.3a1 1 0 011.4 0l5 5a1 1 0 010 1.4l-5 5a1 1 0 01-1.4-1.4L13.6 10H4a1 1 0 110-2h9.6l-3.3-3.3a1 1 0 010-1.4z',
        })
      ),
      createElement(
        'span',
        { className: 'min-w-0 truncate font-semibold text-green-600' },
        displayPath(item.destination)
      )
    ),
    createElement(
      'span',
      {
        className: `ml-auto flex-none rounded-full px-2 py-0.5 text-xs ${
          item.permanent ? 'bg-blue-100' : 'border bg-gray-100'
        }`,
        title: item.permanent ? 'Permanent Redirect' : 'Temporary Redirect',
      },
      item.permanent ? 'permanent' : 'temporary'
    )
  );
}
