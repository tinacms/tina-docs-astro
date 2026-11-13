import { defineConfig } from 'tinacms';

import { apiSchema } from './collections/api-schema';
import { createDocsCollection } from './collections/docs';
import { ApiGroupField, ApiReferenceField } from './fields/api-fields';
import { createEmbedTemplates } from './templates/embeds';
import { createNavigationCollection } from './collections/navigation-bar';
import { settings } from './collections/settings';

// The admin-only pickers are React and import tinacms, so they are wired in here
// and not inside the collection files (which plain Node tests load).
const embedTemplates = createEmbedTemplates(ApiReferenceField);

const branch =
  process.env.GITHUB_BRANCH ||
  process.env.VERCEL_GIT_COMMIT_REF ||
  process.env.HEAD ||
  'main';

// Test-only: a repo-relative folder holding a `content/` tree (see README, Tests).
// Tina resolves localContentPath from this `tina` folder; unset keeps the repo root.
const e2eContentRoot = process.env.E2E_CONTENT_ROOT;

export default defineConfig({
  branch,
  ...(e2eContentRoot && { localContentPath: `../${e2eContentRoot}` }),
  clientId: process.env.TINA_CLIENT_ID || null,
  token: process.env.TINA_TOKEN || null,
  build: { outputFolder: 'admin', publicFolder: 'public' },
  media: {
    tina: { mediaRoot: 'uploads', publicFolder: 'public' },
    // Same types as tina-docs. Tina 3.15 already accepts video and JSON by default;
    // setting this replaces that default, so PDF, text, Office and 3D uploads are refused.
    // tina-docs also lists '.json', which is not a MIME type (the uploader warns and
    // skips it); 'application/json' already covers .json files.
    accept: ['image/*', 'video/*', 'application/json'],
  },
  schema: {
    collections: [
      createDocsCollection(
        'docs',
        'Docs',
        'content/docs',
        '/docs',
        embedTemplates
      ),
      createDocsCollection(
        'docsZh',
        'Docs (中文)',
        'content/docs-zh',
        '/docs/zh',
        embedTemplates
      ),
      createNavigationCollection(
        'navigationBar',
        'Navigation Bar',
        'content/navigation-bar',
        'docs',
        ApiGroupField
      ),
      createNavigationCollection(
        'navigationBarZh',
        'Navigation Bar (中文)',
        'content/navigation-bar-zh',
        'docsZh',
        ApiGroupField
      ),
      apiSchema,
      settings,
    ],
  },
});
