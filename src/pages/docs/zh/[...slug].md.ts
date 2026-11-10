import type { APIRoute } from 'astro';
import { getApiSchemas, docOf, getDoc } from '../../../lib/data';
import { endpointMarkdown } from '../../../lib/api-markdown';
import { endpointTitle } from '../../../lib/api-schema';
import { docToMarkdown } from '../../../lib/markdown';
import { locales } from '../../../lib/locales';
import { isSafeRelativePath, slugOf, slugOfUrl } from '../../../lib/routes';
import { apiPages, docPathsByLocale } from '../../../lib/site';

export async function getStaticPaths() {
  const paths = (await docPathsByLocale()).zh;
  const docs = paths.filter(isSafeRelativePath).map((relativePath) => ({
    params: { slug: slugOf(relativePath) || 'index' },
    props: { relativePath, page: undefined },
  }));
  const endpoints = (await apiPages())
    .filter((page) => page.locale === 'zh')
    .map((page) => ({
      params: { slug: slugOfUrl(page.locale, page.url) },
      props: { relativePath: undefined, page },
    }));
  return [...docs, ...endpoints];
}

export const GET: APIRoute = async ({ props }) => {
  const markdown = props.page
    ? `# ${endpointTitle(props.page.endpoint)}\n\n${endpointMarkdown(props.page.endpoint)}\n`
    : docToMarkdown(
        docOf((await getDoc('zh', props.relativePath!)).data),
        await getApiSchemas(),
        `${locales['zh'].dir}/${props.relativePath}`
      );
  return new Response(markdown, {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
};
