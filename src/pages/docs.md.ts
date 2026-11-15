import type { APIRoute } from 'astro';
import { indexMarkdown } from '../lib/markdown-routes';

/** `/docs.md`: the index page's Markdown, like `/docs/index.md`. */
export const GET: APIRoute = () => indexMarkdown('en');
