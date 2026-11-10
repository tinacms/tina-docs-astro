import type { Collection } from 'tinacms';
import { ApiSchemaError, parse } from '../../src/lib/api-schema';

/**
 * OpenAPI documents, in the same file shape as tina-docs (`{ "apiSchema": "<json text>" }`).
 * `validate` runs the build's own `parse()`, so text the build would reject cannot be saved.
 */
export const apiSchema: Collection = {
  name: 'apiSchema',
  label: 'API Schema',
  path: 'content/apiSchema',
  format: 'json',
  fields: [
    {
      type: 'string',
      name: 'apiSchema',
      label: 'API Schema (OpenAPI JSON)',
      description: 'Paste a Swagger 2.0 or OpenAPI 3.x document as JSON.',
      ui: {
        component: 'textarea',
        validate: (value: string | undefined) => {
          try {
            parse('API Schema', value ?? '');
          } catch (error) {
            if (error instanceof ApiSchemaError) return error.message;
            throw error;
          }
        },
      },
    },
  ],
};
