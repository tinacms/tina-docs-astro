import type { Template, TinaField } from 'tinacms';
import {
  FileStructureField,
  ImageWithMetadataField,
  MonacoCodeField,
} from '../admin-fields';
import { codeFormat, codeParse } from '../admin-fields/code-format';
import type { FieldComponent } from '../fields/types';

/** A rich-text value holding one paragraph: the shape Tina needs for a rich-text `defaultItem`. */
const richText = (text: string) => ({
  type: 'root',
  children: [{ type: 'p', children: [{ type: 'text', text }] }],
});

const emptyParagraph = richText('Default Text. Edit me!');

// The image object's `width`/`height` are filled in by the image field.
const imageUi = { component: ImageWithMetadataField };

const imageFields: TinaField[] = [
  { name: 'src', label: 'Image', type: 'image' },
  {
    name: 'width',
    label: 'Width',
    type: 'number',
    ui: { component: 'hidden' },
  },
  {
    name: 'height',
    label: 'Height',
    type: 'number',
    ui: { component: 'hidden' },
  },
  { name: 'alt', label: 'Alt Text', type: 'string' },
];

const accordionItemFields: TinaField[] = [
  { name: 'heading', label: 'Heading', type: 'string' },
  { name: 'docText', label: 'Body Text', type: 'rich-text', isBody: true },
  {
    name: 'image',
    label: 'Image',
    type: 'object',
    fields: imageFields,
    ui: imageUi,
  },
];

const accordion: Template = {
  name: 'accordion',
  label: 'Accordion',
  ui: {
    defaultItem: {
      heading: 'Click to expand',
      docText: emptyParagraph,
      fullWidth: true,
    },
  },
  fields: [
    ...accordionItemFields,
    { name: 'fullWidth', label: 'Full Width', type: 'boolean' },
  ],
};

const accordionBlock: Template = {
  name: 'accordionBlock',
  label: 'Accordion Block',
  fields: [
    { name: 'fullWidth', label: 'Full Width', type: 'boolean' },
    {
      name: 'accordionItems',
      label: 'Accordion Items',
      type: 'object',
      list: true,
      fields: accordionItemFields,
      ui: {
        itemProps: (item) => ({ label: item.heading ?? 'Accordion Item' }),
        defaultItem: { heading: 'Click to expand', docText: emptyParagraph },
      },
    },
  ],
};

const callout: Template = {
  name: 'Callout',
  label: 'Callout',
  ui: {
    defaultItem: { body: richText('This is a callout'), variant: 'warning' },
  },
  fields: [
    { name: 'body', label: 'Body', type: 'rich-text', isBody: true },
    {
      name: 'variant',
      label: 'Variant',
      type: 'string',
      options: ['warning', 'info', 'success', 'error', 'idea', 'lock', 'api'],
      ui: { defaultValue: 'warning' },
    },
  ],
};

const cardGrid: Template = {
  name: 'cardGrid',
  label: 'Card Grid',
  fields: [
    {
      name: 'cards',
      label: 'Cards',
      type: 'object',
      list: true,
      ui: {
        itemProps: (item) => ({ label: item.title || 'Untitled' }),
        defaultItem: () => ({
          title: 'Card Title',
          description: 'Card Description',
          link: '/docs',
          linkText: 'Read more',
        }),
      },
      fields: [
        { name: 'title', label: 'Title', type: 'string' },
        {
          name: 'description',
          label: 'Description',
          type: 'string',
          ui: { component: 'textarea' },
        },
        { name: 'link', label: 'Link', type: 'string' },
        { name: 'linkText', label: 'Button Text', type: 'string' },
      ],
    },
  ],
};

const codeLanguages = [
  'text',
  'javascript',
  'typescript',
  'python',
  'json',
  'html',
  'css',
  'jsx',
  'tsx',
  'markdown',
  'shell',
  'sql',
  'graphql',
  'yaml',
];

const codeTabs: Template = {
  name: 'codeTabs',
  label: 'Code Tabs',
  fields: [
    {
      name: 'tabs',
      label: 'Tabs',
      type: 'object',
      list: true,
      ui: {
        itemProps: (item) => ({ label: item?.name ?? 'Tab' }),
        defaultItem: {
          name: 'Tab',
          content: "const hello = 'world';",
          language: 'text',
        },
      },
      fields: [
        { name: 'name', label: 'Name', type: 'string' },
        {
          name: 'language',
          label: 'Code Highlighting Language',
          type: 'string',
          options: codeLanguages,
        },
        {
          name: 'content',
          label: 'Content',
          type: 'string',
          ui: {
            component: MonacoCodeField,
            format: codeFormat,
            parse: codeParse,
          },
        },
      ],
    },
    {
      name: 'initialSelectedIndex',
      label: 'Initial Selected Index',
      type: 'number',
      description:
        'The index of the tab to select by default, starting from 0.',
    },
  ],
};

const fileStructure: Template = {
  name: 'fileStructure',
  label: 'File Structure',
  fields: [
    {
      name: 'fileStructure',
      label: 'File Structure',
      type: 'object',
      list: true,
      ui: { component: FileStructureField },
      fields: [
        { name: 'id', label: 'ID', type: 'string' },
        { name: 'name', label: 'Name', type: 'string' },
        {
          name: 'type',
          label: 'Type',
          type: 'string',
          options: ['file', 'folder'],
        },
        { name: 'parentId', label: 'Parent ID', type: 'string' },
      ],
    },
    { name: 'caption', label: 'Caption', type: 'string' },
  ],
};

const imageEmbed: Template = {
  name: 'imageEmbed',
  label: 'Image',
  fields: [
    {
      name: 'image',
      label: 'Image',
      type: 'object',
      fields: imageFields,
      ui: imageUi,
    },
    {
      name: 'caption',
      label: 'Caption',
      type: 'string',
      description: "Displayed as 'Figure: {caption}' below the image",
    },
    {
      name: 'disableLightbox',
      label: 'Disable Lightbox',
      type: 'boolean',
    },
  ],
};

const recipe: Template = {
  name: 'recipe',
  label: 'Code Accordion (Recipe)',
  fields: [
    { name: 'title', label: 'Heading Title', type: 'string' },
    { name: 'description', label: 'Description', type: 'string' },
    {
      name: 'code',
      label: 'Code',
      type: 'string',
      ui: { component: MonacoCodeField, format: codeFormat, parse: codeParse },
    },
    {
      name: 'instruction',
      label: 'Instruction',
      type: 'object',
      list: true,
      ui: { itemProps: (item) => ({ label: item?.header ?? 'Step' }) },
      fields: [
        { name: 'header', label: 'Header', type: 'string' },
        { name: 'itemDescription', label: 'Item Description', type: 'string' },
        {
          name: 'codeLineStart',
          label: 'Code Line Start',
          type: 'number',
          description:
            'Enter negative values to highlight from 0 to your end number',
        },
        { name: 'codeLineEnd', label: 'Code Line End', type: 'number' },
      ],
    },
  ],
};

const scrollShowcase: Template = {
  name: 'scrollShowcase',
  label: 'Scroll Showcase',
  fields: [
    {
      name: 'showcaseItems',
      label: 'Showcase Items',
      type: 'object',
      list: true,
      ui: {
        itemProps: (item) => ({ label: item.title }),
        defaultItem: {
          title: 'Title',
          image: '/img/rico-replacement.jpg',
          content: emptyParagraph,
          useAsSubsection: false,
        },
      },
      fields: [
        { name: 'image', label: 'Image', type: 'image' },
        { name: 'title', label: 'Title', type: 'string' },
        {
          name: 'useAsSubsection',
          label: 'Use as Subsection',
          type: 'boolean',
        },
        { name: 'content', label: 'Content', type: 'rich-text' },
      ],
    },
  ],
};

const typeDefinition: Template = {
  name: 'typeDefinition',
  label: 'Type Definition',
  fields: [
    {
      name: 'property',
      label: 'Property',
      type: 'object',
      list: true,
      ui: { itemProps: (item) => ({ label: item.name }) },
      fields: [
        { name: 'name', label: 'Name', type: 'string' },
        { name: 'description', label: 'Description', type: 'rich-text' },
        { name: 'type', label: 'Type', type: 'string' },
        {
          name: 'typeUrl',
          label: 'Type URL',
          type: 'string',
          description: 'Turns the type into a link for further context.',
        },
        { name: 'required', label: 'Required', type: 'boolean' },
        { name: 'experimental', label: 'Experimental', type: 'boolean' },
      ],
    },
  ],
};

const youtube: Template = {
  name: 'youtube',
  label: 'Youtube Video',
  ui: {
    defaultItem: {
      embedSrc: 'https://www.youtube.com/embed/CsCQS7HIBv0',
      caption: 'Seth goes over the basics of using TinaCMS',
      minutes: '2',
    },
  },
  fields: [
    {
      name: 'embedSrc',
      label: 'Embed URL',
      type: 'string',
      description:
        'Only YouTube embed URLs work, for example https://www.youtube.com/embed/Yoh2c5RUTiY',
    },
    { name: 'caption', label: 'Caption', type: 'string' },
    { name: 'minutes', label: 'Minutes', type: 'string' },
  ],
};

/** `component` is the admin-only picker; it is passed in so this file loads in plain Node. */
const apiReferenceTemplate = (component?: FieldComponent): Template => ({
  name: 'apiReference',
  label: 'API Reference',
  fields: [
    {
      name: 'schemaFile',
      label: 'API Schema',
      type: 'string',
      description:
        'An API Schema file, optionally followed by | and one endpoint: Swagger-Petstore.json|POST:/pet',
      ui: { component },
    },
  ],
});

export const createEmbedTemplates = (
  apiReferenceComponent?: FieldComponent
): Template[] => [
  apiReferenceTemplate(apiReferenceComponent),
  scrollShowcase,
  cardGrid,
  recipe,
  accordion,
  accordionBlock,
  youtube,
  codeTabs,
  callout,
  typeDefinition,
  fileStructure,
  imageEmbed,
];

export const embedTemplates = createEmbedTemplates();
