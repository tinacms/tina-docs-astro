import type { APIRoute } from 'astro';
import { indexMarkdown } from '../../lib/markdown-routes';

/** `/docs/zh.md`: the zh index page's Markdown, like `/docs/zh/index.md`. */
export const GET: APIRoute = () => indexMarkdown('zh');
