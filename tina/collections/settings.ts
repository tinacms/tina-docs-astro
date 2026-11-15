import type { Collection } from 'tinacms';
import { ThemeSelectorField } from '../admin-fields';
import { redirectLabel } from '../admin-fields/redirect-label';
import { themeValues } from '../admin-fields/themes';
import {
  redirectPathError,
  redirectSourceError,
} from '../../src/lib/redirect-rules';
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
          ui: { validate: redirectSourceError },
        },
        {
          name: 'destination',
          label: 'Destination',
          type: 'string',
          ui: { validate: redirectPathError },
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
    {
      name: 'title',
      label: 'Title',
      type: 'string',
      description:
        'Site name: og:site_name, and the header text when there is no logo.',
    },
    {
      name: 'description',
      label: 'Description',
      type: 'string',
      description:
        'Meta description for pages that have no description or text of their own.',
    },
    {
      name: 'seoDefaultTitle',
      label: 'SEO Default Title',
      type: 'string',
      description:
        'Added after each page title in the browser tab: "Page | SEO Default Title".',
    },
    {
      name: 'publisher',
      label: 'Publisher',
      type: 'string',
      description: 'Written as the publisher meta tag on every page.',
    },
    {
      name: 'applicationName',
      label: 'Application Name',
      type: 'string',
      description: 'Written as the application-name meta tag on every page.',
    },
    {
      name: 'siteUrl',
      label: 'Site URL',
      type: 'string',
      description:
        'Used for canonical, Open Graph and sitemap URLs when the SITE_URL environment variable is not set. Takes effect after the next build.',
    },
    {
      name: 'keywords',
      label: 'Keywords',
      type: 'string',
      description:
        'Comma-separated. Written as the keywords meta tag on every page.',
    },
    {
      name: 'defaultOGImage',
      label: 'Default OG Image',
      type: 'image',
      description: 'Social preview image for pages that do not set their own.',
    },
    {
      name: 'social',
      label: 'Social',
      type: 'object',
      fields: [
        {
          name: 'twitterHandle',
          label: 'Twitter Handle',
          type: 'string',
          description:
            'Your X (Twitter) handle, like @tinacms. Written as twitter:site.',
        },
      ],
    },
  ],
};
