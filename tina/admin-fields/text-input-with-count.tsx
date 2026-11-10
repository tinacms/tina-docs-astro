import { wrapFieldsWithMeta } from 'tinacms';

/**
 * Text input with a live `n/max` counter, red past the limit. The counter is
 * advice only; any hard limit is the field's own `validate`.
 */
export const textInputWithCount = (max: number, multiline: boolean) =>
  wrapFieldsWithMeta(({ input, field }) => {
    const value = typeof input.value === 'string' ? input.value : '';
    const label = typeof field.label === 'string' ? field.label : field.name;
    return (
      <div className='flex flex-col gap-2'>
        {multiline ? (
          <textarea
            {...input}
            aria-label={label}
            value={value}
            className='block min-h-40 w-full resize-y rounded-md border border-gray-200 px-3 py-2 text-base text-gray-600 shadow-inner focus:border-blue-500 focus:text-gray-900'
          />
        ) : (
          <input
            {...input}
            aria-label={label}
            value={value}
            className='block w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-base text-gray-600 shadow-inner placeholder:text-gray-300 focus:border-blue-500 focus:text-gray-900 focus:outline-none'
          />
        )}
        <p className={value.length > max ? 'text-red-500' : 'text-gray-500'}>
          {value.length}/{max}
        </p>
      </div>
    );
  });
