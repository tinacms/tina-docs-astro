import {
  type ApiSchema,
  ApiSchemaError,
  type Endpoint,
  endpoint,
  endpointSlug,
  endpointsByTag,
  normaliseId,
  schemaFor,
  tagSlug,
} from './api-schema';
import type { Locale } from './locales';
import { docUrl } from './routes';

/** A navigation "Group of API References": a schema, a tag and the endpoint ids to list. */
export type ApiGroup = { schema: string; tag: string; endpoints: string[] };

/**
 * Reads the stored `apiGroup` JSON string. Accepts endpoints as `{ id }` objects
 * or the legacy `"METHOD:/path"` strings. Returns `undefined` for a group with
 * no schema or no tag (skipped, as in tina-docs). Throws on invalid JSON.
 */
export function parseApiGroup(text: string): ApiGroup | undefined {
  const raw: unknown = JSON.parse(text);
  if (typeof raw !== 'object' || raw === null) return undefined;
  const { schema, tag, endpoints } = raw as Record<string, unknown>;
  if (typeof schema !== 'string' || !schema) return undefined;
  if (typeof tag !== 'string' || !tag) return undefined;
  const ids = (Array.isArray(endpoints) ? endpoints : []).flatMap(
    (entry): string[] => {
      const id =
        typeof entry === 'string' ? entry : (entry as { id?: unknown })?.id;
      return typeof id === 'string' && id ? [normaliseId(id)] : [];
    }
  );
  return { schema, tag, endpoints: ids };
}

/** The stored `apiGroup` string, as the admin picker writes it: `{ schema, tag, endpoints: [{ id }] }`. */
export const formatApiGroup = (schema: string, tag: string, ids: string[]) =>
  JSON.stringify({ schema, tag, endpoints: ids.map((id) => ({ id })) });

/**
 * The endpoints a group lists, in the group's order (document order when it
 * lists none). Throws naming the schema file, `where` and the problem.
 */
export function resolveGroup(
  group: ApiGroup,
  schemas: ApiSchema[],
  where: string
): { schema: ApiSchema; endpoints: Endpoint[] } {
  try {
    const schema = schemaFor(schemas, group.schema);
    const tagged = endpointsByTag(schema, group.tag);
    if (!group.endpoints.length) return { schema, endpoints: tagged };
    const endpoints = group.endpoints.map((id) => {
      const found = endpoint(schema, id);
      if (!found.tags.includes(group.tag)) {
        throw new ApiSchemaError(
          `${schema.path}: endpoint "${id}" is not tagged "${group.tag}"`
        );
      }
      return found;
    });
    return { schema, endpoints };
  } catch (error) {
    if (error instanceof ApiSchemaError) {
      throw new Error(`${where}: ${error.message}`);
    }
    throw error;
  }
}

/** `/docs/api-documentation/<tag>/<method>-<path>`, the same URLs tina-docs used. */
export const endpointUrl = (locale: Locale, tag: string, e: Endpoint) =>
  docUrl(locale, `api-documentation/${tagSlug(tag)}/${endpointSlug(e)}`);

export type EndpointPage = {
  locale: Locale;
  url: string;
  schema: ApiSchema;
  endpoint: Endpoint;
  tag: string;
};

/**
 * The endpoint pages to generate for one locale's groups. The same (tag, id)
 * listed twice gives one page. A docs page at the URL wins, so none is
 * generated. Throws for any group problem, an empty tag slug, or two different
 * endpoints on one URL.
 */
export function planApiPages(
  locale: Locale,
  groups: ApiGroup[],
  schemas: ApiSchema[],
  docUrls: ReadonlySet<string>,
  where: string
): EndpointPage[] {
  const byUrl = new Map<string, EndpointPage>();
  for (const group of groups) {
    const { schema, endpoints } = resolveGroup(group, schemas, where);
    if (!tagSlug(group.tag)) {
      throw new Error(
        `${where}: ${schema.path}: tag "${group.tag}" has no URL-safe characters`
      );
    }
    for (const e of endpoints) {
      const url = endpointUrl(locale, group.tag, e);
      const existing = byUrl.get(url);
      if (
        existing &&
        (existing.schema.path !== schema.path || existing.endpoint.id !== e.id)
      ) {
        throw new Error(
          `${where}: "${existing.schema.path} ${existing.endpoint.id}" and "${schema.path} ${e.id}" both map to ${url}`
        );
      }
      byUrl.set(url, { locale, url, schema, endpoint: e, tag: group.tag });
    }
  }
  return [...byUrl.values()].filter((page) => !docUrls.has(page.url));
}
