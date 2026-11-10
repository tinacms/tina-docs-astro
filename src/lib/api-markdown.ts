import type { Endpoint } from './api-schema';

const oneLine = (text: string | undefined) =>
  text ? ` – ${text.replace(/\s+/g, ' ').trim()}` : '';

/**
 * Plain-Markdown form of one endpoint: heading, summary, description, then lists
 * of parameters, request body content types and responses. Schemas are not expanded.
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
            `- \`${p.name}\` (${p.in}, ${p.type}${p.required ? ', required' : ''})${oneLine(p.description)}`
        ),
      ].join('\n')
    );
  }
  if (e.requestBody) {
    parts.push(
      [
        `**Request body**${e.requestBody.required ? ' (required)' : ''}`,
        ...e.requestBody.content.map((c) => `- \`${c.contentType}\``),
      ].join('\n')
    );
  }
  if (e.responses.length) {
    parts.push(
      [
        '**Responses**',
        ...e.responses.map((r) => `- \`${r.status}\`${oneLine(r.description)}`),
      ].join('\n')
    );
  }
  return parts.join('\n\n');
}
