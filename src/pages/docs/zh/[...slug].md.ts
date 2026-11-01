import type { APIRoute } from 'astro';
import { docOf, getDoc } from '../../../lib/data';
import { docToMarkdown } from '../../../lib/markdown';
import { isSafeRelativePath, slugOf } from '../../../lib/routes';
import { docPathsByLocale } from '../../../lib/site';

export async function getStaticPaths() {
  const paths = (await docPathsByLocale()).zh;
  return paths.filter(isSafeRelativePath).map((relativePath) => ({
    params: { slug: slugOf(relativePath) || 'index' },
    props: { relativePath },
  }));
}

export const GET: APIRoute = async ({ props }) => {
  const { data } = await getDoc('zh', props.relativePath);
  return new Response(docToMarkdown(docOf(data)), {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
};
