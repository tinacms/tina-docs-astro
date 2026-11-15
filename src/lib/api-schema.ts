/**
 * OpenAPI model. Pure and synchronous (no Tina or Astro imports), so the build,
 * the page guards and the admin selectors all agree on what a valid schema is.
 *
 * `parse()` accepts Swagger 2.0 and OpenAPI 3.0/3.1 JSON and normalises both to
 * one `ApiSchema`. It expands every endpoint eagerly, so a `$ref` that does not
 * resolve throws here, not later at render time.
 */

/** Thrown for any schema, lookup or reference problem. The message starts with the schema path. */
export class ApiSchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApiSchemaError';
  }
}

export type SchemaNode = {
  /** Display text: `string`, `Pet`, `Pet[]`, `object`. */
  type: string;
  /** Name of the `$ref` this node came from. */
  ref?: string;
  /** A `$ref` already being expanded higher up the branch: shown by name only. */
  recursive?: boolean;
  format?: string;
  description?: string;
  enumValues?: string[];
  defaultValue?: string;
  nullable?: boolean;
  readOnly?: boolean;
  writeOnly?: boolean;
  example?: unknown;
  properties?: { name: string; required: boolean; schema: SchemaNode }[];
  items?: SchemaNode;
  additionalProperties?: SchemaNode;
  oneOf?: SchemaNode[];
  anyOf?: SchemaNode[];
};

export type Parameter = {
  name: string;
  in: string;
  type: string;
  required: boolean;
  description?: string;
  schema: SchemaNode;
};

export type MediaContent = {
  contentType: string;
  schema?: SchemaNode;
  /** An example the schema author wrote. Never synthesised. */
  example?: unknown;
};

export type Response = {
  status: string;
  description?: string;
  content: MediaContent[];
};

export type Endpoint = {
  /** `METHOD:/path`, method upper-case. */
  id: string;
  method: string;
  path: string;
  tags: string[];
  summary?: string;
  description?: string;
  parameters: Parameter[];
  requestBody?: {
    required: boolean;
    description?: string;
    content: MediaContent[];
  };
  responses: Response[];
};

/**
 * `error` is set only on a placeholder for a document that did not parse. The
 * island loader keeps one so the preview can show the problem inline instead
 * of failing the whole render; `schemaFor` throws it.
 */
export type ApiSchema = { path: string; endpoints: Endpoint[]; error?: string };

type Json = Record<string, unknown>;

const OPERATIONS = [
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
] as const;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const str = (value: unknown) =>
  typeof value === 'string' && value ? value : undefined;
const strings = (value: unknown) =>
  Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string')
    : [];
const show = (value: unknown) =>
  typeof value === 'string' ? value : JSON.stringify(value);

/** `get /pet` -> `GET:/pet`. */
export const endpointId = (method: string, path: string) =>
  `${method.toUpperCase()}:${path}`;

/** Splits on the first `:` so a path may contain `:`. */
export const normaliseId = (id: string) => {
  const at = id.indexOf(':');
  return at === -1 ? id : endpointId(id.slice(0, at), id.slice(at + 1));
};

/**
 * `file` or `file|METHOD:/path`, the `apiReference` embed value. Splits on the
 * first `|`; the endpoint id is normalised so the method is case-insensitive.
 */
export function parseSchemaFile(value: string): { file: string; id?: string } {
  const at = value.indexOf('|');
  if (at === -1) return { file: value.trim() };
  const id = value.slice(at + 1).trim();
  return {
    file: value.slice(0, at).trim(),
    id: id ? normaliseId(id) : undefined,
  };
}

const decodePointer = (segment: string) =>
  decodeURIComponent(segment).replaceAll('~1', '/').replaceAll('~0', '~');

const mergeProperties = (
  base: NonNullable<SchemaNode['properties']>,
  extra: NonNullable<SchemaNode['properties']>
) => {
  const merged = [...base];
  for (const prop of extra) {
    const at = merged.findIndex((p) => p.name === prop.name);
    if (at === -1) merged.push({ ...prop });
    else
      merged[at] = {
        ...prop,
        required: prop.required || merged[at].required,
      };
  }
  return merged;
};

/** Parses one OpenAPI document. Throws `ApiSchemaError` starting with `path`. */
export function parse(path: string, jsonText: string): ApiSchema {
  const fail = (message: string): never => {
    throw new ApiSchemaError(`${path}: ${message}`);
  };

  let doc: unknown;
  try {
    doc = JSON.parse(jsonText);
  } catch (error) {
    return fail(
      `not valid JSON (${error instanceof Error ? error.message : String(error)})`
    );
  }
  if (!isObject(doc))
    return fail('not an OpenAPI document (expected a JSON object)');
  const version = str(doc.swagger) ?? str(doc.openapi);
  if (
    !(doc.swagger === '2.0' || /^3\.[01](\.|$)/.test(String(doc.openapi ?? '')))
  ) {
    return fail(
      `not an OpenAPI document this template can read (swagger "${version ?? 'missing'}"; need Swagger 2.0 or OpenAPI 3.0/3.1)`
    );
  }
  const isV2 = doc.swagger === '2.0';
  if (!isObject(doc.paths)) return fail('missing "paths"');
  const paths = doc.paths;

  const deref = (ref: string): unknown => {
    if (!ref.startsWith('#')) {
      return fail(
        `unsupported external $ref "${ref}" (only local "#/..." refs)`
      );
    }
    let current: unknown = doc;
    for (const segment of ref.slice(1).split('/').filter(Boolean)) {
      const key = decodePointer(segment);
      if (!isObject(current) || !(key in current)) {
        return fail(`$ref "${ref}" does not resolve`);
      }
      current = current[key];
    }
    return current;
  };

  /** Follows `$ref` for parameter, response and request-body objects. */
  const resolveObject = (raw: unknown, seen: string[] = []): Json => {
    if (isObject(raw) && typeof raw.$ref === 'string') {
      if (seen.includes(raw.$ref))
        return fail(`$ref "${raw.$ref}" points at itself`);
      return resolveObject(deref(raw.$ref), [...seen, raw.$ref]);
    }
    return isObject(raw) ? raw : {};
  };

  const build = (raw: unknown, stack: string[]): SchemaNode => {
    if (!isObject(raw)) return { type: 'any' };
    if (typeof raw.$ref === 'string') {
      const ref = raw.$ref;
      const name = decodePointer(ref.split('/').at(-1) ?? ref);
      const target = deref(ref);
      if (stack.includes(ref))
        return { type: name, ref: name, recursive: true };
      const inner = build(target, [...stack, ref]);
      return {
        ...inner,
        ref: name,
        type:
          inner.properties || inner.oneOf || inner.anyOf ? name : inner.type,
        description: str(raw.description) ?? inner.description,
      };
    }

    let properties: SchemaNode['properties'];
    const required = strings(raw.required);
    const parts: SchemaNode[] = [];
    if (Array.isArray(raw.allOf)) {
      for (const part of raw.allOf) {
        const merged = build(part, stack);
        parts.push(merged);
        if (merged.properties) {
          properties = mergeProperties(properties ?? [], merged.properties);
        }
      }
    }
    if (isObject(raw.properties)) {
      const own = Object.entries(raw.properties).map(([name, sub]) => ({
        name,
        required: false,
        schema: build(sub, stack),
      }));
      properties = mergeProperties(properties ?? [], own);
    }
    if (properties) {
      properties = properties.map((p) =>
        required.includes(p.name) ? { ...p, required: true } : p
      );
    }

    const rawTypes = Array.isArray(raw.type)
      ? strings(raw.type)
      : [str(raw.type)];
    const types = rawTypes.filter((t): t is string => !!t && t !== 'null');
    const nullable = raw.nullable === true || rawTypes.includes('null');
    const ownItems =
      raw.items === undefined ? undefined : build(raw.items, stack);
    const ownAdditional = isObject(raw.additionalProperties)
      ? build(raw.additionalProperties, stack)
      : undefined;
    const ownOneOf = Array.isArray(raw.oneOf)
      ? raw.oneOf.map((v) => build(v, stack))
      : undefined;
    const ownAnyOf = Array.isArray(raw.anyOf)
      ? raw.anyOf.map((v) => build(v, stack))
      : undefined;

    // `allOf` around a single `$ref` is how OpenAPI 3.0 adds a description to
    // a reference, so the wrapper is the referenced schema, not a new object.
    const sole =
      parts.length === 1 && types.length === 0 && !isObject(raw.properties)
        ? parts[0]
        : undefined;
    // The wrapper's own keywords win; the rest come from the referenced schema.
    const additional = ownAdditional ?? sole?.additionalProperties;
    const items = ownItems ?? sole?.items;
    const oneOf = ownOneOf ?? sole?.oneOf;
    const anyOf = ownAnyOf ?? sole?.anyOf;
    let type = types.join(' | ') || sole?.type || '';
    if (!type) {
      type = properties || parts.length ? 'object' : items ? 'array' : 'any';
    }
    if (type === 'array' && items) type = `${items.type}[]`;
    if (type === 'object' && !properties && additional) {
      type = `map<string, ${additional.type}>`;
    }

    return {
      type,
      format: str(raw.format) ?? sole?.format,
      description:
        str(raw.description) ?? parts.find((p) => p.description)?.description,
      enumValues: Array.isArray(raw.enum)
        ? raw.enum.map(show)
        : sole?.enumValues,
      defaultValue:
        raw.default === undefined ? sole?.defaultValue : show(raw.default),
      nullable: nullable || sole?.nullable,
      readOnly: raw.readOnly === true || sole?.readOnly,
      writeOnly: raw.writeOnly === true || sole?.writeOnly,
      example: raw.example ?? sole?.example,
      properties,
      items,
      additionalProperties: additional,
      oneOf,
      anyOf,
    };
  };

  const media = (
    contentType: string,
    schemaRaw: unknown,
    holder: Json,
    exampleOverride?: unknown
  ): MediaContent => {
    const schema = schemaRaw === undefined ? undefined : build(schemaRaw, []);
    let example = exampleOverride ?? holder.example;
    if (example === undefined && isObject(holder.examples)) {
      const first = Object.values(holder.examples)[0];
      example = isObject(first) && 'value' in first ? first.value : first;
    }
    return { contentType, schema, example: example ?? schema?.example };
  };

  const mediaMap = (content: unknown): MediaContent[] =>
    isObject(content)
      ? Object.entries(content).map(([contentType, holder]) =>
          media(
            contentType,
            isObject(holder) ? holder.schema : undefined,
            isObject(holder) ? holder : {}
          )
        )
      : [];

  const parameterOf = (raw: Json): Parameter => {
    const location = str(raw.in) ?? 'query';
    const schemaRaw = isV2
      ? raw
      : (raw.schema ??
        (isObject(raw.content)
          ? Object.values(raw.content).map((m) =>
              isObject(m) ? m.schema : undefined
            )[0]
          : undefined));
    const schema = build(schemaRaw, []);
    return {
      name: str(raw.name) ?? '',
      in: location,
      type: schema.format ? `${schema.type} (${schema.format})` : schema.type,
      required: location === 'path' || raw.required === true,
      description: str(raw.description) ?? schema.description,
      schema,
    };
  };

  const statusOrder = (status: string) => {
    if (/^\d+$/.test(status)) return [0, Number(status)] as const;
    if (/^\dXX$/i.test(status)) return [1, Number(status[0])] as const;
    return [2, 0] as const;
  };

  const endpoints: Endpoint[] = [];
  for (const [route, item] of Object.entries(paths)) {
    if (!isObject(item)) continue;
    const shared = Array.isArray(item.parameters) ? item.parameters : [];
    for (const method of OPERATIONS) {
      const op = item[method];
      if (!isObject(op)) continue;

      // Path-item parameters first; an operation parameter with the same name and `in` replaces it.
      const merged = new Map<string, Json>();
      for (const raw of [
        ...shared,
        ...(Array.isArray(op.parameters) ? op.parameters : []),
      ]) {
        const param = resolveObject(raw);
        merged.set(`${str(param.in)}:${str(param.name)}`, param);
      }
      const parameters: Parameter[] = [];
      let body: Json | undefined;
      const formFields: {
        name: string;
        required: boolean;
        schema: SchemaNode;
      }[] = [];
      for (const param of merged.values()) {
        if (isV2 && param.in === 'body') body = param;
        else if (isV2 && param.in === 'formData') {
          const built = parameterOf(param);
          formFields.push({
            name: built.name,
            required: built.required,
            schema: built.schema,
          });
        } else parameters.push(parameterOf(param));
      }

      const consumes = strings(op.consumes).length
        ? strings(op.consumes)
        : strings(doc.consumes);
      const produces = strings(op.produces).length
        ? strings(op.produces)
        : strings(doc.produces);
      let requestBody: Endpoint['requestBody'];
      if (isV2) {
        if (body) {
          const types = consumes.length ? consumes : ['application/json'];
          requestBody = {
            required: body.required === true,
            description: str(body.description),
            content: types.map((t) => media(t, body.schema, {})),
          };
        } else if (formFields.length) {
          const hasFile = formFields.some((f) => f.schema.type === 'file');
          const multipart = hasFile || consumes.includes('multipart/form-data');
          requestBody = {
            required: formFields.some((f) => f.required),
            content: [
              {
                contentType: multipart
                  ? 'multipart/form-data'
                  : 'application/x-www-form-urlencoded',
                schema: { type: 'object', properties: formFields },
              },
            ],
          };
        }
      } else if (op.requestBody !== undefined) {
        const rb = resolveObject(op.requestBody);
        requestBody = {
          required: rb.required === true,
          description: str(rb.description),
          content: mediaMap(rb.content),
        };
      }

      const responses: Response[] = isObject(op.responses)
        ? Object.entries(op.responses).map(([status, rawResponse]) => {
            const res = resolveObject(rawResponse);
            const content = isV2
              ? res.schema === undefined
                ? []
                : (produces.length ? produces : ['application/json']).map((t) =>
                    media(
                      t,
                      res.schema,
                      {},
                      isObject(res.examples) ? res.examples[t] : undefined
                    )
                  )
              : mediaMap(res.content);
            return { status, description: str(res.description), content };
          })
        : [];
      responses.sort((a, b) => {
        const [ka, na] = statusOrder(a.status);
        const [kb, nb] = statusOrder(b.status);
        return ka - kb || na - nb;
      });

      endpoints.push({
        id: endpointId(method, route),
        method: method.toUpperCase(),
        path: route,
        tags: strings(op.tags),
        summary: str(op.summary),
        description: str(op.description),
        parameters,
        requestBody,
        responses,
      });
    }
  }
  return { path, endpoints };
}

/** The endpoint with this id (method case-insensitive). Throws naming the schema and id. */
export function endpoint(schema: ApiSchema, id: string): Endpoint {
  const wanted = normaliseId(id);
  const found = schema.endpoints.find((e) => e.id === wanted);
  if (!found) {
    throw new ApiSchemaError(`${schema.path}: endpoint "${id}" not found`);
  }
  return found;
}

/** Every endpoint carrying the tag. Throws naming the schema and tag when none does. */
export function endpointsByTag(schema: ApiSchema, tag: string): Endpoint[] {
  const found = schema.endpoints.filter((e) => e.tags.includes(tag));
  if (!found.length) {
    throw new ApiSchemaError(`${schema.path}: no endpoints tagged "${tag}"`);
  }
  return found;
}

/** The loaded schema for a path, or an error naming the missing file. */
export function schemaFor(schemas: ApiSchema[], file: string): ApiSchema {
  const found = schemas.find((s) => s.path === file);
  if (!found)
    throw new ApiSchemaError(`${file}: schema not found in API Schema`);
  if (found.error) throw new ApiSchemaError(found.error);
  return found;
}

/** Same rule as tina-docs. */
export const tagSlug = (tag: string) =>
  tag
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .toLowerCase();

/** `POST:/pet/{petId}/uploadImage` -> `post-pet-petid-uploadimage`. Same rule as tina-docs. */
export const endpointSlug = (e: Pick<Endpoint, 'method' | 'path'>) =>
  `${e.method.toLowerCase()}-${e.path
    .replace(/^\//, '')
    .replace(/\//g, '-')
    .replace(/[^\w-]/g, '')
    .toLowerCase()}`;

export const endpointTitle = (e: Endpoint) =>
  e.summary ?? `${e.method} ${e.path}`;

/** The node whose `properties` a reader can expand: the node itself, or its array items. */
/** A node's enum values; an array's come from its items (`string[]` whose items have an `enum`). */
export function enumValuesOf(node: SchemaNode): string[] | undefined {
  if (node.enumValues) return node.enumValues;
  return node.items ? enumValuesOf(node.items) : undefined;
}

export function expandable(node: SchemaNode): SchemaNode | undefined {
  if (node.recursive) return undefined;
  if (node.properties?.length) return node;
  return node.items ? expandable(node.items) : undefined;
}
