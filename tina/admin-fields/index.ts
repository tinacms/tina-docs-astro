import { lazyField } from './lazy-field';

// One lazy component per field, created once so a field never remounts.
// Schema files import these; they never import a field module directly.
export const ThemeSelectorField = lazyField(() => import('./theme-selector'));
export const SeoTitleField = lazyField(() => import('./seo-title-field'));
export const SeoDescriptionField = lazyField(
  () => import('./seo-description-field')
);
export const MonacoCodeField = lazyField(() => import('./monaco-code-editor'));
export const ImageWithMetadataField = lazyField(
  () => import('./image-with-metadata')
);
export const FileStructureField = lazyField(() => import('./file-structure'));
// Not wired to a field yet: the API Schema collection (#33) sets it as `ui.component`.
export const FileUploadField = lazyField(() => import('./file-upload'));
