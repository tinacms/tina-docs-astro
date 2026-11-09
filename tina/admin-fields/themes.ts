/**
 * The site themes the admin offers. Plain data (no React, no `tinacms`) so
 * the schema can derive Settings' `options` from it.
 *
 * `primary` is the theme's light-mode `--brand-primary` in
 * `src/styles/global.css`. `secondary` and `accent` are the tina-docs swatch
 * colours (the CSS secondary would give `default` and `blossom` two identical
 * swatches).
 */
export const themes = [
  {
    value: 'default',
    label: 'Default',
    description: 'Clean monochrome design',
    colors: { primary: '#0f172a', secondary: '#64748b', accent: '#e2e8f0' },
  },
  {
    value: 'tina',
    label: 'Tina',
    description: 'TinaCMS-inspired orange & blue',
    colors: { primary: '#EC4815', secondary: '#0084FF', accent: '#93E9BE' },
  },
  {
    value: 'blossom',
    label: 'Blossom',
    description: 'Elegant pink & rose tones',
    colors: { primary: '#e54666', secondary: '#dc3b5d', accent: '#ffcdcf' },
  },
  {
    value: 'lake',
    label: 'Lake',
    description: 'Professional blue palette',
    colors: { primary: '#0090FF', secondary: '#3b82f6', accent: '#bfdbfe' },
  },
  {
    value: 'pine',
    label: 'Pine',
    description: 'Natural green tones',
    colors: { primary: '#30A46C', secondary: '#5bb98c', accent: '#c4e8d1' },
  },
  {
    value: 'indigo',
    label: 'Indigo',
    description: 'Modern purple & violet',
    colors: { primary: '#6E56CF', secondary: '#b197fc', accent: '#e1d9ff' },
  },
] as const;

export const themeValues = themes.map((theme) => theme.value);
