import type { APIRoute } from 'astro';
import { markdownPaths, markdownResponse } from '../../lib/markdown-routes';

export const getStaticPaths = () => markdownPaths('en');

export const GET: APIRoute = ({ props }) => markdownResponse('en', props);
