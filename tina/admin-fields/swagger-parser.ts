// Pure OpenAPI/Swagger JSON parser for the file-upload field. No React,
// `tinacms` or DOM: it is also imported by the Node-side `guards` tests.

export type SwaggerEndpoint = {
  path: string;
  method: string;
  summary: string;
  description: string;
  operationId: string;
  tags: string[];
  parameters: unknown[];
  responses: Record<string, unknown>;
  consumes: string[];
  produces: string[];
  security: unknown[];
};

export type SwaggerInfo = {
  title?: string;
  version?: string;
  description?: string;
  [key: string]: unknown;
};

export type SwaggerParseResult = {
  endpoints: SwaggerEndpoint[];
  info: SwaggerInfo | null;
  definitions?: Record<string, unknown>;
  error: string | null;
};

const HTTP_METHODS = new Set([
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
]);

const MISSING_PATHS = 'Invalid Swagger JSON: Missing paths object';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string')
    : [];
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/**
 * Parses a Swagger/OpenAPI JSON string into one endpoint per path and HTTP
 * method, plus `info` and `definitions`. Never throws: failures come back in
 * `error`.
 */
export function parseSwaggerJson(json: string): SwaggerParseResult {
  let doc: unknown;
  try {
    doc = JSON.parse(json);
  } catch (error) {
    return {
      endpoints: [],
      info: null,
      error: error instanceof Error ? error.message : 'Invalid JSON',
    };
  }

  if (!isRecord(doc) || !isRecord(doc.paths)) {
    return { endpoints: [], info: null, error: MISSING_PATHS };
  }

  const endpoints: SwaggerEndpoint[] = [];
  for (const [path, pathItem] of Object.entries(doc.paths)) {
    if (!isRecord(pathItem)) continue;
    for (const [method, operation] of Object.entries(pathItem)) {
      if (!HTTP_METHODS.has(method.toLowerCase()) || !isRecord(operation)) {
        continue;
      }
      endpoints.push({
        path,
        method: method.toUpperCase(),
        summary: str(operation.summary),
        description: str(operation.description),
        operationId: str(operation.operationId),
        tags: strings(operation.tags),
        parameters: list(operation.parameters),
        responses: isRecord(operation.responses) ? operation.responses : {},
        consumes: strings(operation.consumes),
        produces: strings(operation.produces),
        security: list(operation.security),
      });
    }
  }

  return {
    endpoints,
    info: isRecord(doc.info) ? doc.info : {},
    definitions: isRecord(doc.definitions) ? doc.definitions : {},
    error: null,
  };
}
