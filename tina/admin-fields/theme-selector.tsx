import { type KeyboardEvent, useRef } from 'react';
import { wrapFieldsWithMeta } from 'tinacms';
import { themes } from './themes';

const README_URL = 'https://github.com/tinacms/tina-docs-astro#look-and-feel';

/**
 * Settings > Theme: a radio group of theme cards with colour swatches.
 * One Tab stop (roving tabindex); arrow keys move and pick, Space picks.
 */
export default wrapFieldsWithMeta(({ input, field }) => {
  const stored = typeof input.value === 'string' ? input.value : '';
  // Empty shows `default` selected but writes nothing until the editor picks.
  const current = stored || 'default';
  const known = themes.some((theme) => theme.value === current);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const label = typeof field.label === 'string' ? field.label : 'Theme';

  const pick = (index: number) => {
    const next = themes[(index + themes.length) % themes.length];
    input.onChange(next.value);
    refs.current[(index + themes.length) % themes.length]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      pick(index + 1);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      pick(index - 1);
    }
  };

  // Unknown stored value: no card is checked, so the first card is the Tab stop.
  const tabStopIndex = known
    ? themes.findIndex((theme) => theme.value === current)
    : 0;

  return (
    <div className='w-full min-w-0'>
      <div
        role='radiogroup'
        aria-label={label}
        className='grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3'
      >
        {themes.map((theme, index) => {
          const selected = known && theme.value === current;
          return (
            <button
              key={theme.value}
              ref={(el) => {
                refs.current[index] = el;
              }}
              type='button'
              role='radio'
              aria-checked={selected}
              tabIndex={index === tabStopIndex ? 0 : -1}
              onClick={() => input.onChange(theme.value)}
              onKeyDown={(event) => onKeyDown(event, index)}
              className={`relative min-w-0 rounded-lg border bg-white p-4 text-left shadow-sm transition-all duration-200 hover:shadow-md ${
                selected
                  ? 'border-blue-500 shadow-md'
                  : 'border-gray-200 hover:border-gray-300'
              }`}
            >
              <span className='mb-3 flex space-x-2'>
                {(['primary', 'secondary', 'accent'] as const).map((role) => (
                  <span
                    key={role}
                    className='h-6 w-6 rounded-full border border-gray-200 shadow-sm'
                    style={{ backgroundColor: theme.colors[role] }}
                    title={`${role}: ${theme.colors[role]}`}
                    aria-hidden='true'
                  />
                ))}
              </span>
              <span className='mb-1 block font-semibold text-gray-800'>
                {theme.label}
              </span>
              <span className='block text-sm text-gray-600'>
                {theme.description}
              </span>
              {selected && (
                <span className='absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-blue-500'>
                  <svg
                    className='h-3 w-3 text-white'
                    fill='currentColor'
                    viewBox='0 0 20 20'
                    aria-hidden='true'
                  >
                    <path
                      fillRule='evenodd'
                      d='M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z'
                      clipRule='evenodd'
                    />
                  </svg>
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className='mt-4 rounded-md bg-gray-50 p-3 text-sm text-gray-600'>
        Current theme:{' '}
        <span className='font-semibold text-gray-800'>
          {themes.find((theme) => theme.value === current)?.label ?? current}
        </span>
      </div>

      <div className='mb-6 mt-4 text-wrap rounded-lg border border-blue-200 bg-blue-50 p-4'>
        <h3 className='mb-1 text-sm font-semibold text-blue-800'>
          Want to create a custom theme?
        </h3>
        <p className='mb-2 text-sm text-blue-700'>
          Add a theme by editing the CSS variables in the global stylesheet. See
          the theming section of the{' '}
          <a
            href={README_URL}
            target='_blank'
            rel='noopener noreferrer'
            className='font-medium text-blue-600 underline hover:text-blue-800'
          >
            README
          </a>{' '}
          for the steps.
        </p>
        <div className='break-words text-xs text-blue-600'>
          <strong>Files to modify:</strong>{' '}
          <code className='rounded bg-blue-100 px-1'>
            src/styles/global.css
          </code>
          ,{' '}
          <code className='rounded bg-blue-100 px-1'>
            tina/admin-fields/themes.ts
          </code>
          , and{' '}
          <code className='rounded bg-blue-100 px-1'>
            src/components/layout/ThemeSelector.astro
          </code>
        </div>
      </div>
    </div>
  );
});
