import {
  type Endpoint,
  type MediaContent,
  type SchemaNode,
  expandable,
} from './api-schema';
import { fence } from './markdown-fence';

const oneLine = (text: string | undefined) =>
  text ? ` – ${text.replace(/\s+/g, ' ').trim()}` : '';

const typeText = (n: SchemaNode) =>
  n.format ? `${n.type} (${n.format})` : n.type;

/** `string (uuid), required, read-only, enum: a, b, default: a`. */
const details = (n: SchemaNode, required = false) =>
  [
    typeText(n),
    required && 'required',
    n.nullable && 'nullable',
    n.readOnly && 'read-only',
    n.writeOnly && 'write-only',
    n.enumValues && `enum: ${n.enumValues.join(', ')}`,
    n.defaultValue !== undefined && `default: ${n.defaultValue}`,
  ]
    .filter(Boolean)
    .join(', ');

/**
 * The fields of a schema as a nested list, the same tree the page shows:
 * properties (of the node or its array items), then `oneOf`/`anyOf`
 * alternatives. A recursive `$ref` is named, not expanded again.
 */
function fields(node: SchemaNode, pad = ''): string[] {
  const lines: string[] = [];
  for (const prop of expandable(node)?.properties ?? []) {
    const recursive = prop.schema.recursive
      ? prop.schema
      : prop.schema.items?.recursive
        ? prop.schema.items
        : undefined;
    lines.push(
      `${pad}- \`${prop.name}\` (${details(prop.schema, prop.required)})${oneLine(prop.schema.description)}${recursive ? ` (recursive: see \`${recursive.ref}\`)` : ''}`,
      ...fields(prop.schema, `${pad}  `)
    );
  }
  const alternatives = node.oneOf ?? node.anyOf;
  if (alternatives) {
    lines.push(`${pad}- ${node.oneOf ? 'One of' : 'Any of'}:`);
    for (const alt of alternatives) {
      lines.push(`${pad}  - ${typeText(alt)}`, ...fields(alt, `${pad}    `));
    }
  }
  if (node.additionalProperties) {
    lines.push(
      `${pad}- Additional properties: ${typeText(node.additionalProperties)}`
    );
  }
  return lines;
}

const exampleOf = (c: MediaContent) =>
  c.example === undefined
    ? undefined
    : typeof c.example === 'string'
      ? c.example
      : JSON.stringify(c.example, null, 2);

/**
 * Content types with their schema fields and example. Content types with the
 * same schema and example (JSON and XML of one model) share one entry.
 */
function content(list: MediaContent[]): string[] {
  const groups: { types: string[]; item: MediaContent }[] = [];
  for (const item of list) {
    const key = JSON.stringify([item.schema, item.example]);
    const same = groups.find(
      (g) => JSON.stringify([g.item.schema, g.item.example]) === key
    );
    if (same) same.types.push(item.contentType);
    else groups.push({ types: [item.contentType], item });
  }
  return groups.map(({ types, item }) => {
    const head = `- ${types.map((t) => `\`${t}\``).join(', ')}${item.schema ? `: ${details(item.schema)}${oneLine(item.schema.description)}` : ''}`;
    const example = exampleOf(item);
    return [
      head,
      ...(item.schema ? fields(item.schema, '  ') : []),
      ...(example
        ? ['', fence(example, 'json').replace(/^(?=.)/gm, '  ')]
        : []),
    ].join('\n');
  });
}

/**
 * Plain-Markdown form of one endpoint: heading, summary, description, then
 * parameters, request body and responses, with each schema's fields and any
 * example the schema author wrote.
 */
export function endpointMarkdown(e: Endpoint): string {
  const parts = [`### ${e.method} ${e.path}`];
  if (e.summary) parts.push(e.summary);
  if (e.description) parts.push(e.description);
  if (e.parameters.length) {
    parts.push(
      [
        '**Parameters**',
        ...e.parameters.map(
          (p) =>
            `- \`${p.name}\` (${[p.in, details({ ...p.schema, type: p.type, format: undefined }, p.required)].join(', ')})${oneLine(p.description)}`
        ),
      ].join('\n')
    );
  }
  if (e.requestBody) {
    parts.push(
      [
        `**Request body**${e.requestBody.required ? ' (required)' : ''}${oneLine(e.requestBody.description)}`,
        ...content(e.requestBody.content),
      ].join('\n')
    );
  }
  if (e.responses.length) {
    parts.push(
      [
        '**Responses**',
        ...e.responses.flatMap((r) => [
          `- \`${r.status}\`${oneLine(r.description)}`,
          ...content(r.content).map((c) => c.replace(/^(?=.)/gm, '  ')),
        ]),
      ].join('\n')
    );
  }
  return parts.join('\n\n');
}
