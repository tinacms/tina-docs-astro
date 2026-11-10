import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { assertApiEmbeds, resolveEmbed } from '../src/lib/api-embeds';
import {
  formatApiGroup,
  parseApiGroup,
  planApiPages,
} from '../src/lib/api-pages';
import {
  type ApiSchema,
  ApiSchemaError,
  endpoint,
  endpointSlug,
  endpointsByTag,
  parse,
  tagSlug,
} from '../src/lib/api-schema';
import { parseMDX } from '@tinacms/mdx';
import { embedTemplates } from '../tina/templates/embeds';
import { docToMarkdown } from '../src/lib/markdown';
import { type NavData, navTabs } from '../src/lib/nav';
import { apiSchema } from '../tina/collections/api-schema';
import { createNavigationCollection } from '../tina/collections/navigation-bar';

const read = (path: string) => readFileSync(path, 'utf8');
const textOf = (path: string) =>
  (JSON.parse(read(path)) as { apiSchema: string }).apiSchema;

const petstore = parse(
  'Swagger-Petstore.json',
  textOf('e2e/fixtures/swagger-petstore.json')
);
const fixture = parse(
  'fixture-api.json',
  textOf('e2e/fixtures/site/content/apiSchema/fixture-api.json')
);
const baselineGroups = JSON.parse(
  read('e2e/fixtures/baseline-api-groups.json')
) as { apiGroup: string }[];

/** A schema document with one GET operation, for small targeted cases. */
const minimal = (operation: object, extra: object = {}) =>
  JSON.stringify({
    openapi: '3.0.0',
    paths: { '/a': { get: { tags: ['t'], ...operation } } },
    ...extra,
  });

const errorOf = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return undefined;
};

const navWith = (supermenuGroup: unknown[]) =>
  ({ tabs: [{ title: 'API', supermenuGroup }] }) as unknown as NavData;

test.describe('API schema model', () => {
  test('Swagger 2.0 petstore: 20 endpoints in document order with the baseline slugs', () => {
    expect(petstore.endpoints).toHaveLength(20);
    expect(petstore.endpoints[0].id).toBe('POST:/pet/{petId}/uploadImage');
    const slugs = petstore.endpoints.map(
      (e) => `${tagSlug(e.tags[0])}/${endpointSlug(e)}`
    );
    expect(slugs).toContain('pet/post-pet-petid-uploadimage');
    expect(slugs).toContain('user/get-user-logout');
    expect(new Set(slugs).size).toBe(20);
  });

  test('Swagger 2.0 body, formData and responses are normalised', () => {
    const upload = endpoint(petstore, 'post:/pet/{petId}/uploadImage');
    expect(upload.requestBody?.content.map((c) => c.contentType)).toEqual([
      'multipart/form-data',
    ]);
    const form = upload.requestBody?.content[0].schema?.properties;
    expect(form?.map((p) => p.name)).toEqual(['additionalMetadata', 'file']);
    const add = endpoint(petstore, 'POST:/pet');
    expect(add.requestBody?.content[0].contentType).toBe('application/json');
    expect(
      add.requestBody?.content[0].schema?.properties?.map((p) => p.name)
    ).toContain('photoUrls');
    const logout = endpoint(petstore, 'GET:/user/logout');
    expect(logout.responses.map((r) => r.status)).toEqual(['default']);
  });

  test('OpenAPI 3: path-item parameters merge and the operation overrides', () => {
    const get = endpoint(fixture, 'GET:/items/{itemId}');
    expect(get.parameters.map((p) => [p.name, p.description])).toEqual([
      ['itemId', 'Overridden item id'],
      ['X-Trace', 'Shared trace header'],
    ]);
    const del = endpoint(fixture, 'DELETE:/items/{itemId}');
    expect(del.parameters.map((p) => p.description)).toEqual([
      'Shared item id',
      'Shared trace header',
    ]);
  });

  test('OpenAPI 3: parameter, response and request body refs resolve', () => {
    const list = endpoint(fixture, 'GET:/items');
    expect(list.parameters.find((p) => p.name === 'limit')?.type).toBe(
      'integer (int32)'
    );
    const post = endpoint(fixture, 'POST:/items');
    expect(post.requestBody?.required).toBe(true);
    expect(post.requestBody?.content[0].schema?.ref).toBe('NewItem');
    expect(post.responses.find((r) => r.status === '404')?.description).toBe(
      'Item not found'
    );
  });

  test('an allOf around one $ref keeps the referenced type, format and enum', () => {
    const item = endpoint(fixture, 'GET:/items/{itemId}').responses[0]
      .content[0].schema;
    const status = item?.properties?.find((p) => p.name === 'status')?.schema;
    expect(status).toMatchObject({
      type: 'string',
      format: 'slug',
      enumValues: ['active', 'archived'],
      description: 'Lifecycle state',
    });
  });

  test('an allOf around one $ref keeps items, alternatives, additionalProperties and flags', () => {
    const schema = parse(
      'wrap.json',
      JSON.stringify({
        openapi: '3.0.3',
        info: { title: 't', version: '1' },
        paths: {
          '/x': {
            get: {
              responses: {
                '200': {
                  description: 'ok',
                  content: {
                    'application/json': {
                      schema: {
                        type: 'object',
                        properties: {
                          list: {
                            allOf: [{ $ref: '#/components/schemas/Pets' }],
                            description: 'wrapped',
                          },
                          choice: {
                            allOf: [{ $ref: '#/components/schemas/Choice' }],
                          },
                          tags: {
                            allOf: [{ $ref: '#/components/schemas/Tags' }],
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        components: {
          schemas: {
            Pet: { type: 'object', properties: { name: { type: 'string' } } },
            Pets: {
              type: 'array',
              items: { $ref: '#/components/schemas/Pet' },
            },
            Choice: {
              oneOf: [{ type: 'string' }, { type: 'integer' }],
              readOnly: true,
            },
            Tags: {
              type: 'object',
              additionalProperties: { type: 'integer' },
              nullable: true,
            },
          },
        },
      })
    );
    const props = endpoint(schema, 'GET:/x').responses[0].content[0].schema
      ?.properties;
    const node = (name: string) => props?.find((p) => p.name === name)?.schema;
    expect(node('list')).toMatchObject({
      type: 'Pet[]',
      description: 'wrapped',
    });
    expect(node('list')?.items?.properties?.[0].name).toBe('name');
    expect(node('choice')?.oneOf?.map((a) => a.type)).toEqual([
      'string',
      'integer',
    ]);
    expect(node('choice')?.readOnly).toBe(true);
    expect(node('tags')).toMatchObject({
      type: 'map<string, integer>',
      nullable: true,
    });
    expect(node('tags')?.additionalProperties?.type).toBe('integer');
  });

  test('a recursive $ref ends at its second occurrence, shown by name', () => {
    const root = endpoint(fixture, 'GET:/tree').responses[0].content[0].schema;
    const children = root?.properties?.find((p) => p.name === 'children');
    const inner = children?.schema.items;
    expect(inner?.recursive).toBe(true);
    expect(inner?.ref).toBe('Node');
    expect(inner?.properties).toBeUndefined();
  });

  test('responses sort numeric, then range, then default', () => {
    const list = endpoint(fixture, 'GET:/items');
    expect(list.responses.map((r) => r.status)).toEqual(['200', 'default']);
    const text = minimal({
      responses: { default: {}, '2XX': {}, '404': {}, '200': {} },
    });
    expect(
      parse('x.json', text).endpoints[0].responses.map((r) => r.status)
    ).toEqual(['200', '404', '2XX', 'default']);
  });

  test('an operation with two tags is listed under each; an untagged one under none', () => {
    expect(endpointsByTag(fixture, 'admin').map((e) => e.id)).toEqual([
      'DELETE:/items/{itemId}',
    ]);
    expect(endpointsByTag(fixture, 'items')).toHaveLength(4);
    expect(endpoint(fixture, 'GET:/health').tags).toEqual([]);
  });

  test('path-item keys other than operations are not endpoints', () => {
    const text = JSON.stringify({
      openapi: '3.1.0',
      paths: {
        '/a': {
          summary: 's',
          servers: [],
          'x-note': {},
          parameters: [],
          get: {},
        },
      },
    });
    expect(parse('x.json', text).endpoints.map((e) => e.id)).toEqual([
      'GET:/a',
    ]);
  });

  test('every bad document throws an error that starts with the file name', () => {
    const cases: [string, string, RegExp][] = [
      ['not json', '{nope', /not valid JSON/],
      ['{}', '{}', /not an OpenAPI document/],
      ['no paths', '{"openapi":"3.0.0"}', /missing "paths"/],
      ['swagger 1', '{"swagger":"1.2","paths":{}}', /not an OpenAPI document/],
      [
        'bad ref',
        minimal({
          responses: { 200: { $ref: '#/components/responses/Gone' } },
        }),
        /\$ref "#\/components\/responses\/Gone" does not resolve/,
      ],
      [
        'external ref',
        minimal({
          responses: {
            200: {
              description: 'x',
              content: { 'a/b': { schema: { $ref: 'other.json#/X' } } },
            },
          },
        }),
        /unsupported external \$ref/,
      ],
    ];
    for (const [, text, pattern] of cases) {
      const message = errorOf(() => parse('bad.json', text));
      expect(message).toMatch(/^bad\.json: /);
      expect(message).toMatch(pattern);
    }
  });

  test('lookups name the schema and the missing id or tag', () => {
    expect(errorOf(() => endpoint(fixture, 'GET:/nope'))).toBe(
      'fixture-api.json: endpoint "GET:/nope" not found'
    );
    expect(errorOf(() => endpointsByTag(fixture, 'nope'))).toBe(
      'fixture-api.json: no endpoints tagged "nope"'
    );
  });

  test('a placeholder for a document that did not parse throws its error, and the sidebar skips its group', () => {
    const broken: ApiSchema = {
      path: 'broken.json',
      endpoints: [],
      error: 'broken.json: not valid JSON (Unexpected token)',
    };
    expect(() => resolveEmbed([broken], 'broken.json')).toThrow(ApiSchemaError);
    expect(errorOf(() => resolveEmbed([broken], 'broken.json|GET:/a'))).toBe(
      'broken.json: not valid JSON (Unexpected token)'
    );
    const tree = navTabs(
      navWith([
        { apiGroup: formatApiGroup('broken.json', 'items', []) },
        {
          apiGroup: formatApiGroup('fixture-api.json', 'items', ['GET:/items']),
        },
      ]),
      'en',
      [broken, fixture]
    )[0].tree;
    expect(tree.map((n) => n.kind === 'group' && n.title)).toEqual(['Items']);
  });

  test('the schema field blocks text the build would reject', () => {
    const validate = (
      apiSchema.fields?.[0] as unknown as {
        ui: { validate: (v: string) => string | undefined };
      }
    ).ui.validate;
    expect(validate('{nope')).toMatch(/not valid JSON/);
    expect(validate('{}')).toMatch(/not an OpenAPI document/);
    expect(validate('{"openapi":"3.0.0"}')).toMatch(/missing "paths"/);
    expect(
      validate(textOf('e2e/fixtures/swagger-petstore.json'))
    ).toBeUndefined();
  });
});

test.describe('endpoint pages and navigation', () => {
  const schemas: ApiSchema[] = [fixture];
  const group = (tag: string, ids: string[]) => ({
    schema: 'fixture-api.json',
    tag,
    endpoints: ids,
  });
  const plan = (groups: ReturnType<typeof group>[], docs: string[] = []) =>
    planApiPages(
      'en',
      groups,
      schemas,
      new Set(docs),
      'content/navigation-bar/n.json'
    );

  test('each listed (tag, id) gives one page at the tina-docs URL; repeats collapse', () => {
    const pages = plan([
      group('items', ['GET:/items', 'POST:/items']),
      group('items', ['GET:/items']),
    ]);
    expect(pages.map((p) => p.url)).toEqual([
      '/docs/api-documentation/items/get-items',
      '/docs/api-documentation/items/post-items',
    ]);
  });

  test('an empty endpoint list means every endpoint with the tag', () => {
    expect(plan([group('items', [])])).toHaveLength(4);
  });

  test('the same id under two tags gives two pages', () => {
    const pages = plan([
      group('items', ['DELETE:/items/{itemId}']),
      group('admin', ['DELETE:/items/{itemId}']),
    ]);
    expect(pages.map((p) => p.url)).toEqual([
      '/docs/api-documentation/items/delete-items-itemid',
      '/docs/api-documentation/admin/delete-items-itemid',
    ]);
  });

  test('a docs page at the URL wins: no page is generated', () => {
    const pages = plan(
      [group('items', ['GET:/items', 'POST:/items'])],
      ['/docs/api-documentation/items/get-items']
    );
    expect(pages.map((p) => p.endpoint.id)).toEqual(['POST:/items']);
  });

  test('group problems throw naming the schema, the navigation and the problem', () => {
    const cases: [ReturnType<typeof group>, RegExp][] = [
      [
        { ...group('items', []), schema: 'gone.json' },
        /gone\.json: schema not found/,
      ],
      [group('nope', []), /fixture-api\.json: no endpoints tagged "nope"/],
      [
        group('items', ['GET:/nope']),
        /fixture-api\.json: endpoint "GET:\/nope" not found/,
      ],
      [
        group('items', ['GET:/tree']),
        /endpoint "GET:\/tree" is not tagged "items"/,
      ],
    ];
    for (const [bad, pattern] of cases) {
      const message = errorOf(() => plan([bad]));
      expect(message).toMatch(/^content\/navigation-bar\/n\.json: /);
      expect(message).toMatch(pattern);
    }
  });

  test('two different endpoints on one URL fail the build naming both', () => {
    const twin = parse(
      'twin.json',
      JSON.stringify({
        openapi: '3.0.0',
        paths: {
          '/a-b': { get: { tags: ['t'] } },
          '/a/b': { get: { tags: ['t'] } },
        },
      })
    );
    const message = errorOf(() =>
      planApiPages(
        'en',
        [{ schema: 'twin.json', tag: 't', endpoints: [] }],
        [twin],
        new Set(),
        'content/navigation-bar/n.json'
      )
    );
    expect(message).toContain('GET:/a-b');
    expect(message).toContain('GET:/a/b');
    expect(message).toContain('/docs/api-documentation/t/get-a-b');
  });

  test('a tag with an empty slug fails the build naming the tag', () => {
    const odd = parse(
      'odd.json',
      JSON.stringify({
        openapi: '3.0.0',
        paths: { '/a': { get: { tags: ['日本語'] } } },
      })
    );
    const message = errorOf(() =>
      planApiPages(
        'en',
        [{ schema: 'odd.json', tag: '日本語', endpoints: [] }],
        [odd],
        new Set(),
        'content/navigation-bar/n.json'
      )
    );
    expect(message).toContain('tag "日本語"');
  });

  test('the stored group is {schema, tag, endpoints:[{id}]} and reads back', () => {
    const stored = formatApiGroup('fixture-api.json', 'items', [
      'GET:/items',
      'POST:/items',
    ]);
    expect(JSON.parse(stored)).toEqual({
      schema: 'fixture-api.json',
      tag: 'items',
      endpoints: [{ id: 'GET:/items' }, { id: 'POST:/items' }],
    });
    expect(parseApiGroup(stored)).toEqual({
      schema: 'fixture-api.json',
      tag: 'items',
      endpoints: ['GET:/items', 'POST:/items'],
    });
  });

  test('a group with no schema or tag is skipped, not an error', () => {
    expect(
      parseApiGroup('{"schema":"a.json","tag":"","endpoints":[]}')
    ).toBeUndefined();
    expect(parseApiGroup('{}')).toBeUndefined();
    expect(parseApiGroup('{"tag":"t","endpoints":[]}')).toBeUndefined();
  });

  test('the baseline groups (full endpoint objects) and the legacy string form build the same tree', () => {
    const tabsOf = (groups: unknown[]) =>
      navTabs(navWith(groups), 'en', [petstore])[0].tree;
    const baseline = tabsOf(baselineGroups.map((g) => ({ ...g })));
    const legacy = tabsOf(
      baselineGroups.map((g) => {
        const parsed = JSON.parse(g.apiGroup) as {
          endpoints: { id: string }[];
        };
        return {
          apiGroup: JSON.stringify({
            ...parsed,
            endpoints: parsed.endpoints.map((e) => e.id),
          }),
        };
      })
    );
    expect(legacy).toEqual(baseline);
    expect(baseline.map((n) => n.kind === 'group' && n.title)).toEqual([
      'User',
      'Pet',
    ]);
    const urls = baseline.flatMap((n) =>
      n.kind === 'group'
        ? n.children.map((c) => c.kind === 'page' && c.url)
        : []
    );
    expect(urls).toContain(
      '/docs/api-documentation/pet/post-pet-petid-uploadimage'
    );
    expect(urls).toContain('/docs/api-documentation/user/get-user-logout');
    // The page title is the summary from the schema, not a stored copy
    const first = baseline[0];
    expect(first.kind === 'group' && first.children[0]).toMatchObject({
      title: 'Create user',
      method: 'POST',
    });
  });

  test('the sidebar skips a group that does not resolve and keeps the others', () => {
    const tree = navTabs(
      navWith([
        { apiGroup: JSON.stringify(group('nope', [])) },
        { apiGroup: JSON.stringify(group('', [])) },
        { apiGroup: JSON.stringify(group('items', ['GET:/items'])) },
        { title: 'Intro', items: [] },
      ]),
      'en',
      schemas
    )[0].tree;
    expect(tree.map((n) => n.kind === 'group' && n.title)).toEqual([
      'Items',
      'Intro',
    ]);
  });

  test('both locale navigations offer the API tab with the baseline templates', () => {
    for (const docs of ['docs', 'docsZh']) {
      const collection = createNavigationCollection('n', 'N', 'p', docs);
      const tabs = collection.fields?.find((f) => f.name === 'tabs') as {
        templates: {
          name: string;
          fields: { templates?: { name: string }[] }[];
        }[];
      };
      const api = tabs.templates.find((t) => t.name === 'apiTab');
      expect(api).toBeDefined();
      expect(
        api?.fields.find((f) => f.templates)?.templates?.map((t) => t.name)
      ).toEqual(['documentSubMenu', 'groupOfApiReferences']);
    }
  });
});

test.describe('apiReference in page bodies', () => {
  const embed = (schemaFile: string) => ({
    type: 'mdxJsxFlowElement',
    name: 'apiReference',
    props: { schemaFile },
    children: [],
  });
  const schemas = [fixture];

  test('a missing schema or endpoint throws naming the page, the file and the problem', () => {
    expect(
      errorOf(() =>
        assertApiEmbeds(
          { children: [embed('gone.json')] },
          schemas,
          'content/docs/a.mdx'
        )
      )
    ).toBe('content/docs/a.mdx: gone.json: schema not found in API Schema');
    expect(
      errorOf(() =>
        assertApiEmbeds(
          { children: [embed('fixture-api.json|GET:/nope')] },
          schemas,
          'content/docs/a.mdx'
        )
      )
    ).toBe(
      'content/docs/a.mdx: fixture-api.json: endpoint "GET:/nope" not found'
    );
  });

  test('an empty value and a valid one are not errors', () => {
    expect(() =>
      assertApiEmbeds(
        {
          children: [
            embed(''),
            embed('fixture-api.json'),
            embed('fixture-api.json|get:/items'),
          ],
        },
        schemas,
        'p'
      )
    ).not.toThrow();
  });

  test('the guard finds an embed nested in another embed’s rich text', () => {
    const callout = {
      type: 'mdxJsxFlowElement',
      name: 'Callout',
      props: { body: { type: 'root', children: [embed('gone.json')] } },
      children: [],
    };
    expect(
      errorOf(() => assertApiEmbeds({ children: [callout] }, schemas, 'p'))
    ).toContain('gone.json');
  });

  test('the Markdown form lists method, path, summary, parameters and responses', () => {
    const markdown = docToMarkdown(
      {
        title: 'Doc',
        body: {
          type: 'root',
          children: [embed('fixture-api.json|GET:/items')],
        },
      },
      schemas
    );
    expect(markdown).toContain('### GET /items');
    expect(markdown).toContain('List items');
    expect(markdown).toContain(
      '- `limit` (query, integer (int32)) – Maximum number of items'
    );
    expect(markdown).toContain('- `200` – A list of items');
    expect(markdown).toContain('- `default` – Unexpected error');
  });

  test('the Markdown form of a bad reference throws', () => {
    expect(
      errorOf(() =>
        docToMarkdown(
          {
            title: 'Doc',
            body: { type: 'root', children: [embed('gone.json')] },
          },
          schemas
        )
      )
    ).toContain('gone.json');
  });
});

test('an apiReference inside another embed’s rich text is not an embed, so no picker can be nested', () => {
  // Rich-text props of an embed carry no templates, so the parser keeps the tag as plain html.
  const field = {
    type: 'rich-text',
    name: 'body',
    parser: { type: 'mdx' },
    templates: embedTemplates,
  } as Parameters<typeof parseMDX>[1];
  const mdx =
    '<Callout\n  body={<>\n    <apiReference schemaFile="fixture-api.json" />\n  </>}\n/>\n';
  const callout = (
    parseMDX(mdx, field, (url) => url) as unknown as {
      children: { props: { body: { children: { type: string }[] } } }[];
    }
  ).children[0];
  expect(callout.props.body.children.map((n) => n.type)).toEqual(['html']);
});
