import type { Collection, Template } from 'tinacms';
import { docOption } from '../admin-fields/doc-option';
import type { FieldComponent } from '../fields/types';

const itemTemplate = (docsCollection: string): Template => ({
  name: 'item',
  label: 'Item',
  ui: {
    itemProps: (item) => ({
      label: `🔗 ${String(item?.slug ?? 'Unnamed Menu Item')
        .split('/')
        .at(-1)
        ?.replace(/\.mdx?$/, '')}`,
    }),
  },
  fields: [
    {
      name: 'slug',
      label: 'Page',
      type: 'reference',
      collections: [docsCollection],
      ui: { optionComponent: docOption },
    },
  ],
});

const submenuTemplate = (templates: Template[], level: number): Template => ({
  name: 'items',
  label: 'Submenu',
  ui: {
    itemProps: (item) => ({
      label: `🗂️ ${level} | ${item?.title ?? 'Unnamed Menu Group'}`,
    }),
  },
  fields: [
    { name: 'title', label: 'Name', type: 'string' },
    {
      name: 'items',
      label: 'Submenu Items',
      type: 'object',
      list: true,
      templates,
    },
  ],
});

/** Same template names and shapes as tina-docs, so its navigation loads unchanged. */
const apiTabTemplate = (
  docsCollection: string,
  apiGroupComponent?: FieldComponent
): Template => ({
  name: 'apiTab',
  label: 'API Tab',
  fields: [
    { name: 'title', label: 'Title Label', type: 'string' },
    {
      name: 'supermenuGroup',
      label: 'Supermenu Group',
      type: 'object',
      list: true,
      templates: [
        {
          name: 'documentSubMenu',
          label: 'Document Sub Menu',
          ui: {
            itemProps: (item) => ({
              label: `🗂️ ${item?.title ?? 'Unnamed Menu Group'}`,
            }),
          },
          fields: [
            { name: 'title', label: 'Name', type: 'string' },
            {
              name: 'items',
              label: 'Page',
              type: 'object',
              list: true,
              templates: [itemTemplate(docsCollection)],
            },
          ],
        },
        {
          name: 'groupOfApiReferences',
          label: 'Group of API References',
          ui: {
            itemProps: (item) => ({
              label: `🔌 ${apiGroupLabel(item?.apiGroup)}`,
            }),
          },
          fields: [
            {
              name: 'apiGroup',
              label: 'API Group',
              type: 'string',
              description:
                'Pick a schema, then a tag, then the endpoints to list in the sidebar.',
              ui: { component: apiGroupComponent },
            },
          ],
        },
      ],
    },
  ],
});

/** List label for a stored `apiGroup` JSON string. */
const apiGroupLabel = (value: unknown) => {
  try {
    const group = JSON.parse(String(value));
    return group.tag ? `${group.tag} (${group.schema})` : 'Unnamed API group';
  } catch {
    return 'Unnamed API group';
  }
};

const buttonFields = (name: string, label: string) => ({
  name,
  label,
  type: 'object' as const,
  fields: [
    { name: 'label', label: 'Label', type: 'string' as const },
    { name: 'link', label: 'Link', type: 'string' as const },
    {
      name: 'variant',
      label: 'Variant',
      type: 'string' as const,
      options: [
        'primary-background',
        'secondary-background',
        'primary-outline',
        'secondary-outline',
      ],
    },
  ],
});

/**
 * One navigation collection per locale. The page picker offers only the single
 * docs collection passed in, so an editor cannot link another locale's page.
 */
export const createNavigationCollection = (
  name: string,
  label: string,
  path: string,
  docsCollection: string,
  apiGroupComponent?: FieldComponent
): Collection => {
  const item = itemTemplate(docsCollection);
  const third = submenuTemplate([item], 3);
  const second = submenuTemplate([third, item], 2);
  const first = submenuTemplate([second, item], 1);
  return {
    name,
    label,
    path,
    format: 'json',
    ui: { allowedActions: { create: false, delete: false } },
    fields: [
      { name: 'lightModeLogo', label: 'Light Mode Logo', type: 'image' },
      {
        name: 'darkModeLogo',
        label: 'Dark Mode Logo',
        type: 'image',
        description:
          'If your light mode logo fits dark-mode, leave this blank.',
      },
      {
        name: 'tabs',
        label: 'Tabs',
        type: 'object',
        list: true,
        ui: {
          itemProps: (tab) => ({ label: `🗂️ ${tab?.title ?? 'Unnamed Tab'}` }),
        },
        templates: [
          {
            name: 'docsTab',
            label: 'Docs Tab',
            fields: [
              { name: 'title', label: 'Title Label', type: 'string' },
              {
                name: 'supermenuGroup',
                label: 'Supermenu Group',
                type: 'object',
                list: true,
                ui: {
                  itemProps: (group) => ({
                    label: `🗂️ ${group?.title ?? 'Unnamed Menu Group'}`,
                  }),
                },
                fields: [
                  { name: 'title', label: 'Name', type: 'string' },
                  {
                    name: 'items',
                    label: 'Page or Submenu',
                    type: 'object',
                    list: true,
                    templates: [first, item],
                  },
                ],
              },
            ],
          },
          apiTabTemplate(docsCollection, apiGroupComponent),
        ],
      },
      {
        name: 'ctaButtons',
        label: 'CTA Buttons',
        type: 'object',
        fields: [
          buttonFields('button1', 'Button 1'),
          buttonFields('button2', 'Button 2'),
        ],
      },
    ],
  };
};
