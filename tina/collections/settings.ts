import type { Collection } from 'tinacms';
import { ThemeSelectorField } from '../admin-fields';
import { redirectLabel } from '../admin-fields/redirect-label';
import { themeValues } from '../admin-fields/themes';
import { validateHexColor } from '../../src/lib/site-colors';

/** A Tina colour picker (hex). Empty means "use the theme's colour". */
const colorField = (name: string, label: string) => ({
  name,
  label,
  type: 'string' as const,
  ui: {
    component: 'color',
    colorFormat: 'hex',
    validate: validateHexColor,
  },
});

const mustStartWithSlash = (value: string | undefined) =>
  value?.startsWith('/') ? undefined : 'Path must start with /';

export const settings: Collection = {
  name: 'settings',
  label: 'Settings',
  path: 'content/settings',
  format: 'json',
  ui: {
    global: true,
    allowedActions: { create: false, delete: false },
  },
  fields: [
    {
      name: 'redirects',
      label: 'Redirects',
      description: 'Redirect edits take effect after the next site build.',
      type: 'object',
      list: true,
      ui: {
        itemProps: (item) => ({
          // Tina types the label as `string | boolean`, but it renders a
          // React element (tina-docs relies on this).
          label: redirectLabel(item) as string,
        }),
      },
      fields: [
        {
          name: 'source',
          label: 'Source',
          type: 'string',
          ui: { validate: mustStartWithSlash },
        },
        {
          name: 'destination',
          label: 'Destination',
          type: 'string',
          ui: { validate: mustStartWithSlash },
        },
        { name: 'permanent', label: 'Permanent', type: 'boolean' },
      ],
    },
    {
      name: 'selectedTheme',
      label: 'Theme',
      type: 'string',
      options: [...themeValues],
      ui: { component: ThemeSelectorField },
    },
    {
      name: 'colorScheme',
      label: 'Colour Scheme',
      description:
        'Custom colours applied on top of the selected theme, in both light and dark mode. Leave a colour empty to keep the theme colour. Edits show on reload in dev and after the next build in production. Check contrast in both modes.',
      type: 'object',
      fields: [
        {
          name: 'siteColors',
          label: 'Site Colours',
          type: 'object',
          fields: [
            colorField('primaryStart', 'Primary colour'),
            colorField('primaryEnd', 'Primary gradient end'),
            colorField('secondaryStart', 'Secondary colour'),
            colorField('secondaryEnd', 'Secondary gradient end'),
            colorField('rightHandSideActiveColor', 'ToC active colour'),
            colorField('rightHandSideInactiveColor', 'ToC inactive colour'),
          ],
        },
        {
          name: 'customColorToggle',
          label: 'Page Background',
          type: 'object',
          fields: [
            {
              name: 'disableColor',
              label: 'Use the theme background',
              type: 'boolean',
            },
            colorField('colorValue', 'Background colour'),
          ],
        },
        colorField('leftSidebarBackground', 'Left sidebar background'),
      ],
    },
    { name: 'title', label: 'Title', type: 'string' },
    { name: 'description', label: 'Description', type: 'string' },
    { name: 'seoDefaultTitle', label: 'SEO Default Title', type: 'string' },
    { name: 'publisher', label: 'Publisher', type: 'string' },
    { name: 'applicationName', label: 'Application Name', type: 'string' },
    { name: 'siteUrl', label: 'Site URL', type: 'string' },
    { name: 'keywords', label: 'Keywords', type: 'string' },
    { name: 'docsHomepage', label: 'Docs Homepage', type: 'string' },
    { name: 'defaultOGImage', label: 'Default OG Image', type: 'image' },
    {
      name: 'social',
      label: 'Social',
      type: 'object',
      fields: [
        { name: 'twitterHandle', label: 'Twitter Handle', type: 'string' },
        { name: 'twitter', label: 'Twitter', type: 'string' },
        { name: 'github', label: 'GitHub', type: 'string' },
        { name: 'forum', label: 'Forum', type: 'string' },
      ],
    },
  ],
};
