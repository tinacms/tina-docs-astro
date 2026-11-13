import { getApiSchemas, docOf, getDoc } from './data';
import { endpointMarkdown } from './api-markdown';
import type { EndpointPage } from './api-pages';
import { endpointTitle } from './api-schema';
import { docToMarkdown } from './markdown';
import { type Locale, locales } from './locales';
import { isSafeRelativePath, slugOf, slugOfUrl } from './routes';
import { apiPages, docPathsByLocale } from './site';

type Props = { relativePath?: string; page?: EndpointPage };

/**
 * `getStaticPaths` for `<prefix>/[...slug].md`: every docs page and endpoint
 * page of the locale. The locale index is `<prefix>/index.md`; its other form,
 * `<prefix>.md`, is a static route (`indexMarkdown`).
 */
export async function markdownPaths(locale: Locale) {
  const paths = (await docPathsByLocale())[locale];
  const docs = paths.filter(isSafeRelativePath).map((relativePath) => ({
    params: { slug: slugOf(relativePath) || 'index' },
    props: { relativePath, page: undefined } as Props,
  }));
  const endpoints = (await apiPages())
    .filter((page) => page.locale === locale)
    .map((page) => ({
      params: { slug: slugOfUrl(page.locale, page.url) },
      props: { relativePath: undefined, page } as Props,
    }));
  return [...docs, ...endpoints];
}

/** The `.md` response for a docs page or an endpoint page. */
export async function markdownResponse(locale: Locale, props: Props) {
  const markdown = props.page
    ? `# ${endpointTitle(props.page.endpoint)}\n\n${endpointMarkdown(props.page.endpoint)}\n`
    : docToMarkdown(
        docOf((await getDoc(locale, props.relativePath!)).data),
        await getApiSchemas(),
        `${locales[locale].dir}/${props.relativePath}`
      );
  return new Response(markdown, {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
}

/**
 * `<prefix>.md` (`/docs.md`, `/docs/zh.md`): the README's "append `.md` to any
 * docs URL" for the locale index. Same body as `<prefix>/index.md`. With no
 * index page the response has no body, so the static build writes no file.
 */
export async function indexMarkdown(locale: Locale) {
  const relativePath = 'index.mdx';
  if (!(await docPathsByLocale())[locale].includes(relativePath)) {
    return new Response(null, { status: 404 });
  }
  return markdownResponse(locale, { relativePath });
}
