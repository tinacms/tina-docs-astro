import {
  type ApiSchema,
  ApiSchemaError,
  type Endpoint,
  endpoint,
  parseSchemaFile,
  schemaFor,
} from './api-schema';

type Node = { type?: unknown; name?: unknown; props?: Record<string, unknown> };

const isApiReference = (value: unknown): value is Node =>
  typeof value === 'object' &&
  value !== null &&
  (value as Node).type?.toString().startsWith('mdxJsx') === true &&
  (value as Node).name === 'apiReference';

/** Every `apiReference` node anywhere in a body, including inside other embeds' rich-text props. */
export function apiEmbedsIn(content: unknown): Node[] {
  const found: Node[] = [];
  const walk = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (typeof value !== 'object' || value === null) return;
    if (isApiReference(value)) found.push(value);
    for (const child of Object.values(value)) walk(child);
  };
  walk(content);
  return found;
}

/**
 * The endpoints an `apiReference` value names: one for `file|METHOD:/path`,
 * all for `file`. An empty value is not an error and gives `undefined`.
 * Throws `ApiSchemaError` for a missing schema or endpoint.
 */
export function resolveEmbed(
  schemas: ApiSchema[],
  value: string | null | undefined
): { schema: ApiSchema; endpoints: Endpoint[] } | undefined {
  const { file, id } = parseSchemaFile(value ?? '');
  if (!file) return undefined;
  const schema = schemaFor(schemas, file);
  return { schema, endpoints: id ? [endpoint(schema, id)] : schema.endpoints };
}

/** Page guard: every non-empty `apiReference` in the body must resolve. Throws naming the page. */
export function assertApiEmbeds(
  content: unknown,
  schemas: ApiSchema[],
  where: string
) {
  for (const node of apiEmbedsIn(content)) {
    const value = node.props?.schemaFile;
    try {
      resolveEmbed(schemas, typeof value === 'string' ? value : '');
    } catch (error) {
      if (error instanceof ApiSchemaError) {
        throw new Error(`${where}: ${error.message}`);
      }
      throw error;
    }
  }
}

/**
 * Copies the body with `schemas` and `preview` written onto every `apiReference`
 * node, so the component never loads schemas itself (and so the island preview
 * can pass fresh ones).
 */
export function withApiContext<T>(
  content: T,
  schemas: ApiSchema[],
  preview: boolean
): T {
  const copy = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(copy);
    if (typeof value !== 'object' || value === null) return value;
    const out = Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, copy(v)])
    );
    if (isApiReference(value)) {
      out.props = { ...(value.props ?? {}), schemas, preview };
    }
    return out;
  };
  return copy(content) as T;
}
