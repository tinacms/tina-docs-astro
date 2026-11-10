import type { CustomComponentsMap } from '@tinacms/astro/types';

import Accordion from './Accordion.astro';
import AccordionBlock from './AccordionBlock.astro';
import ApiReference from './ApiReference.astro';
import Callout from './Callout.astro';
import CodeBlock from './CodeBlock.astro';
import CardGrid from './CardGrid.astro';
import CodeTabs from './CodeTabs.astro';
import FileStructure from './FileStructure.astro';
import Heading from './Heading.astro';
import ImageEmbed from './ImageEmbed.astro';
import Recipe from './Recipe.astro';
import ScrollShowcase from './ScrollShowcase.astro';
import TypeDefinition from './TypeDefinition.astro';
import Youtube from './Youtube.astro';

export const components: CustomComponentsMap = {
  Heading,
  code_block: CodeBlock,
  Callout,
  apiReference: ApiReference,
  accordion: Accordion,
  accordionBlock: AccordionBlock,
  cardGrid: CardGrid,
  codeTabs: CodeTabs,
  fileStructure: FileStructure,
  imageEmbed: ImageEmbed,
  recipe: Recipe,
  scrollShowcase: ScrollShowcase,
  typeDefinition: TypeDefinition,
  youtube: Youtube,
};
