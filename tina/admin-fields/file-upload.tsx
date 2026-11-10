import { type DragEvent, useRef, useState } from 'react';
import { wrapFieldsWithMeta } from 'tinacms';
import { parseSwaggerJson } from './swagger-parser';

/** Summary line shown under the file name, e.g. "Petstore v1.0 - 3 endpoints". */
function summarize(json: string): string | null {
  const { endpoints, info, error } = parseSwaggerJson(json);
  if (error) return null;
  const count = `${endpoints.length} endpoint${endpoints.length === 1 ? '' : 's'}`;
  return info?.title
    ? `${info.title} v${info.version ?? 'unknown'} - ${count}`
    : count;
}

function isJsonFile(file: File): boolean {
  return (
    file.type === 'application/json' ||
    file.type === 'text/json' ||
    file.name.toLowerCase().endsWith('.json')
  );
}

/**
 * Field for an OpenAPI/Swagger JSON document. Stores the file text as the
 * string value. Wrong file types and invalid documents show an inline error and
 * leave the value unchanged.
 */
const FileUploadField = wrapFieldsWithMeta(({ input, field }) => {
  const value: string = typeof input.value === 'string' ? input.value : '';
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const summary = value ? summarize(value) : null;

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (!isJsonFile(file)) {
      setError('Please upload a JSON file only.');
      return;
    }
    try {
      const text = await file.text();
      const { error: parseError } = parseSwaggerJson(text);
      if (parseError) {
        setError(`Error parsing Swagger JSON: ${parseError}`);
        return;
      }
      setError(null);
      setFileName(file.name);
      input.onChange(text);
    } catch {
      setError('Could not read the file.');
    }
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    void handleFile(e.dataTransfer.files[0]);
  };

  const clear = () => {
    input.onChange('');
    setFileName('');
    setError(null);
  };

  return (
    <div className='w-full min-w-0 max-w-full'>
      <input
        ref={inputRef}
        type='file'
        accept='.json,application/json'
        className='hidden'
        aria-label={`${field.label ?? 'OpenAPI'} file`}
        onChange={(e) => {
          void handleFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <div
        className={`rounded-md border-2 border-dashed p-4 text-center transition-colors ${
          dragActive ? 'border-blue-400 bg-blue-50' : 'border-gray-200'
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={onDrop}
      >
        {value ? (
          <div className='flex min-w-0 items-center justify-between gap-3 text-left'>
            <div className='min-w-0'>
              <p className='truncate text-sm font-medium text-gray-700'>
                {fileName || 'OpenAPI document'}
              </p>
              <p className='truncate text-sm text-gray-500'>
                {summary ?? 'Stored value is not a valid OpenAPI document'}
              </p>
            </div>
            <div className='flex flex-none gap-2'>
              <button
                type='button'
                aria-label='Replace file'
                onClick={() => inputRef.current?.click()}
                className='rounded border border-gray-200 bg-white px-2 py-1 text-xs text-gray-700 hover:bg-gray-50'
              >
                Replace
              </button>
              <button
                type='button'
                aria-label='Clear file'
                onClick={clear}
                className='rounded border border-gray-200 bg-white px-2 py-1 text-xs text-red-600 hover:bg-red-50'
              >
                Clear
              </button>
            </div>
          </div>
        ) : (
          <div className='py-4 text-gray-500'>
            <p className='text-sm font-medium'>
              {dragActive
                ? 'Drop the JSON file here'
                : 'Drag and drop a Swagger/OpenAPI JSON file here'}
            </p>
            <button
              type='button'
              aria-label='Browse for a JSON file'
              onClick={() => inputRef.current?.click()}
              className='mt-2 rounded bg-blue-500 px-3 py-1 text-xs text-white hover:bg-blue-600'
            >
              Browse
            </button>
          </div>
        )}
      </div>
      {error && (
        <p role='alert' className='mt-2 text-sm text-red-600'>
          {error}
        </p>
      )}
    </div>
  );
});

export default FileUploadField;
