import { useRef } from 'react';
import { ImageField, wrapFieldsWithMeta } from 'tinacms';

interface ImageValue {
  src?: string;
  width?: number;
  height?: number;
  alt?: string;
}

// Chromium decodes size-less SVGs to a default size that is not the image's
// real size, so SVGs are never measured.
const isSvg = (src: string) => /\.svg$/i.test(src.split(/[?#]/)[0] ?? '');

/** Natural size of an image, or `undefined` when it cannot be measured. */
const measure = async (src: string) => {
  if (isSvg(src)) return undefined;
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      return { width: img.naturalWidth, height: img.naturalHeight };
    }
  } catch {
    // Corrupt or unreachable image: store the src without dimensions.
  }
  return undefined;
};

/**
 * Image object field (`src`, `width`, `height`, `alt`): Tina's image picker
 * plus an alt input. Picking an image measures it and writes all four values
 * in one change; clearing it clears the size and keeps the alt text.
 */
export default wrapFieldsWithMeta((props) => {
  const { input, field } = props;
  const value: ImageValue = input.value ?? {};
  // Latest value for async work: a decode that finishes late must not use the
  // render it started in.
  const valueRef = useRef(value);
  valueRef.current = value;
  const pickRef = useRef(0);
  const altId = `${input.name}-alt`;

  const onPick = async (src: string | undefined) => {
    const pick = ++pickRef.current;
    const current = valueRef.current;
    if (!src) {
      input.onChange({
        src: '',
        width: undefined,
        height: undefined,
        alt: current.alt ?? '',
      });
      return;
    }
    if (src === current.src && current.width && current.height) return;
    const size = await measure(src);
    if (pick !== pickRef.current) return; // a newer pick won
    input.onChange({
      src,
      width: size?.width,
      height: size?.height,
      alt: valueRef.current.alt ?? '',
    });
  };

  return (
    <div className='min-w-0 space-y-4'>
      <ImageField
        {...props}
        // The outer wrapper already shows the label; empty it here.
        field={{
          ...field,
          name: 'src',
          label: ' ',
          path: input.name,
          clearable: true,
        }}
        input={{
          ...input,
          name: `${input.name}.src`,
          value: value.src ?? '',
          onChange: onPick,
        }}
      />
      <div>
        <label
          htmlFor={altId}
          className='mb-1 block text-sm font-medium text-gray-700'
        >
          Alt Text
        </label>
        <input
          id={altId}
          type='text'
          value={value.alt ?? ''}
          onChange={(event) =>
            input.onChange({ ...valueRef.current, alt: event.target.value })
          }
          placeholder='Describe the image for accessibility'
          className='w-full rounded-md border border-gray-200 bg-white px-3 py-2 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-blue-500'
        />
      </div>
      {value.width && value.height ? (
        <div className='rounded bg-gray-50 p-2 text-sm text-gray-500'>
          <strong>Dimensions:</strong> {value.width} × {value.height}px
        </div>
      ) : null}
    </div>
  );
});
