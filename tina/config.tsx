import { defineConfig } from 'tinacms';

import { createDocsCollection } from './collections/docs';
import { createNavigationCollection } from './collections/navigation-bar';
import { settings } from './collections/settings';

const branch =
  process.env.GITHUB_BRANCH ||
  process.env.VERCEL_GIT_COMMIT_REF ||
  process.env.HEAD ||
  'main';

export default defineConfig({
  branch,
  clientId: process.env.TINA_CLIENT_ID || null,
  token: process.env.TINA_TOKEN || null,
  build: { outputFolder: 'admin', publicFolder: 'public' },
  media: { tina: { mediaRoot: 'uploads', publicFolder: 'public' } },
  schema: {
    collections: [
      createDocsCollection('docs', 'Docs', 'content/docs', '/docs'),
      createDocsCollection(
        'docsZh',
        'Docs (中文)',
        'content/docs-zh',
        '/docs/zh'
      ),
      createNavigationCollection(
        'navigationBar',
        'Navigation Bar',
        'content/navigation-bar',
        'docs'
      ),
      createNavigationCollection(
        'navigationBarZh',
        'Navigation Bar (中文)',
        'content/navigation-bar-zh',
        'docsZh'
      ),
      settings,
    ],
  },
});
