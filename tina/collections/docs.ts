import type { Collection, Template, TinaField } from 'tinacms';
import { SeoDescriptionField, SeoTitleField } from '../admin-fields';
import { embedTemplates } from '../templates/embeds';

const seoField: TinaField = {
  name: 'seo',
  label: 'SEO Values',
  type: 'object',
  fields: [
    {
      name: 'title',
      label: 'Meta - Title',
      type: 'string',
      description: 'Recommended limit of 70 characters',
      ui: {
        component: SeoTitleField,
        validate: (value: string | undefined) =>
          value && value.length > 70
            ? 'Title should be 70 characters or less'
            : undefined,
      },
    },
    {
      name: 'description',
      label: 'Meta - Description',
      type: 'string',
      description: 'Recommended limit of 150 characters',
      ui: { component: SeoDescriptionField },
    },
    {
      name: 'canonicalUrl',
      label: 'Canonical URL',
      type: 'string',
    },
    {
      name: 'ogImage',
      label: 'Open Graph Image',
      type: 'image',
    },
  ],
};

const slugify = (values: Record<string, unknown> | undefined) =>
  String(values?.title ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

// Tina's reference picker writes '' into an empty reference as soon as it renders,
// so a page without one opens as unsaved and saves `previous: ''`. Keep it unset.
// https://tina.io/docs/extending-tina/format-and-parse
const optionalReference = {
  parse: (value: string) => value || undefined,
};

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const createDocsCollection = (
  name: string,
  label: string,
  path: string,
  routePrefix: string,
  templates: Template[] = embedTemplates
): Collection => ({
  name,
  label,
  path,
  format: 'mdx',
  ui: {
    beforeSubmit: async ({ values }) => ({
      ...values,
      last_edited: new Date().toISOString(),
    }),
    router: ({ document }) => {
      const segments = document._sys.breadcrumbs.filter(
        (part, i, all) => !(i === all.length - 1 && part === 'index')
      );
      return segments.length
        ? `${routePrefix}/${segments.join('/')}`
        : routePrefix;
    },
    filename: { slugify },
  },
  fields: [
    seoField,
    {
      name: 'title',
      label: 'Title',
      type: 'string',
      isTitle: true,
      required: true,
    },
    {
      name: 'last_edited',
      label: 'Last Edited',
      type: 'string',
      ui: { component: 'hidden' },
    },
    {
      name: 'tocIsHidden',
      label: 'Hide Table of Contents',
      type: 'boolean',
      description:
        'Hide the Table of Contents on this page and expand the content window.',
    },
    {
      name: 'alias',
      label: 'Alias',
      type: 'string',
      // Tina renders descriptions as HTML, so the angle brackets are escaped.
      description:
        'Stable short link: /docs/r/&lt;alias&gt; redirects to this page.',
      ui: {
        validate: (value: string | undefined) =>
          value && !SLUG_PATTERN.test(value)
            ? 'Use lowercase letters, numbers and dashes'
            : undefined,
      },
    },
    {
      name: 'previous',
      label: 'Previous page',
      type: 'reference',
      collections: [name],
      ui: optionalReference,
    },
    {
      name: 'next',
      label: 'Next page',
      type: 'reference',
      collections: [name],
      ui: optionalReference,
    },
    {
      name: 'body',
      label: 'Body',
      type: 'rich-text',
      isBody: true,
      templates,
    },
  ],
});
