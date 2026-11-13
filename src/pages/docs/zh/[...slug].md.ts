import type { APIRoute } from 'astro';
import { markdownPaths, markdownResponse } from '../../../lib/markdown-routes';

export const getStaticPaths = () => markdownPaths('zh');

export const GET: APIRoute = ({ props }) => markdownResponse('zh', props);
