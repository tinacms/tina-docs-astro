import { type ReactNode, useEffect, useState } from 'react';
import { useCMS } from 'tinacms';
import { formatApiGroup, parseApiGroup } from '../../src/lib/api-pages';
import {
  type ApiSchema,
  type Endpoint,
  parse,
  parseSchemaFile,
} from '../../src/lib/api-schema';
import type { FieldProps } from './types';

/**
 * Admin-only pickers for the `apiReference` embed and the navigation's "Group of
 * API References". Plain React and native controls. They read schemas through the
 * admin's own Tina client and parse them with the build's `parse()`, so the admin
 * and the build agree on what is valid. Everything shown is derived from
 * `input.value` on each render, so a reordered or removed list item never shows
 * another item's choices.
 */

const QUERY = `query ApiSchemas($after: String) {
  apiSchemaConnection(first: 100, after: $after) {
    pageInfo { hasNextPage endCursor }
    edges { node { _sys { relativePath } apiSchema } }
  }
}`;

type Connection = {
  apiSchemaConnection: {
    pageInfo: { hasNextPage: boolean; endCursor: string };
    edges?: ({
      node?: { _sys: { relativePath: string }; apiSchema?: string | null };
    } | null)[];
  };
};

/** One schema document: parsed, or the parse error that makes it unselectable. */
type Entry = { path: string; schema?: ApiSchema; error?: string };
type Loaded =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; entries: Entry[] };

function useApiSchemas(): Loaded {
  const cms = useCMS();
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const entries: Entry[] = [];
      let after: string | undefined;
      for (;;) {
        const client = cms.api.tina;
        if (!client) throw new Error('The Tina client is not available');
        const data = await client.request<Connection>(QUERY, {
          variables: { after },
        });
        const connection = data.apiSchemaConnection;
        for (const edge of connection.edges ?? []) {
          const node = edge?.node;
          if (!node) continue;
          const path = node._sys.relativePath;
          try {
            entries.push({ path, schema: parse(path, node.apiSchema ?? '') });
          } catch (error) {
            entries.push({
              path,
              error: error instanceof Error ? error.message : String(error),
            });
          }
        }
        if (!connection.pageInfo.hasNextPage) break;
        after = connection.pageInfo.endCursor;
      }
      if (!cancelled) setLoaded({ status: 'ready', entries });
    })().catch((error: unknown) => {
      if (!cancelled) {
        setLoaded({
          status: 'error',
          message: error instanceof Error ? error.message : String(error),
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [cms]);
  return loaded;
}

// `minmax(0, 1fr)` keeps long option text from widening the column past the panel.
const box = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr)',
  gap: 8,
} as const;
const control = {
  width: '100%',
  padding: '6px 8px',
  border: '1px solid #d1d5db',
  borderRadius: 6,
  background: 'white',
  color: '#111827',
  font: 'inherit',
} as const;
const warning = { color: '#b45309', fontSize: 13, margin: 0 } as const;
const hint = { color: '#4b5563', fontSize: 13, margin: 0 } as const;

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <label
    style={{
      display: 'grid',
      gridTemplateColumns: 'minmax(0, 1fr)',
      gap: 4,
      fontSize: 13,
    }}
  >
    {label}
    {children}
  </label>
);

/** Shared states: loading, query failure, no schemas. Returns the entries when ready. */
function Gate({
  loaded,
  children,
}: {
  loaded: Loaded;
  children: (entries: Entry[]) => ReactNode;
}) {
  if (loaded.status === 'loading') return <p style={hint}>Loading schemas…</p>;
  if (loaded.status === 'error') {
    return (
      <p role='alert' style={warning}>
        Could not load API schemas: {loaded.message}
      </p>
    );
  }
  if (!loaded.entries.length) {
    return <p style={hint}>Add a schema in API Schema first</p>;
  }
  return <>{children(loaded.entries)}</>;
}

const SchemaSelect = ({
  entries,
  file,
  onPick,
}: {
  entries: Entry[];
  file: string;
  onPick: (file: string) => void;
}) => (
  <Row label='Schema'>
    <select
      style={control}
      value={file}
      onChange={(event) => onPick(event.target.value)}
    >
      <option value=''>Choose a schema</option>
      {entries.map((entry) => (
        <option key={entry.path} value={entry.path} disabled={!!entry.error}>
          {entry.error ? `${entry.path} (cannot be read)` : entry.path}
        </option>
      ))}
      {file && !entries.some((entry) => entry.path === file) && (
        <option value={file}>{file} (missing)</option>
      )}
    </select>
  </Row>
);

const endpointLabel = (e: Endpoint) =>
  `${e.method} ${e.path}${e.summary ? ` – ${e.summary}` : ''}`;

/** Tina's `onChange` is typed for DOM events but takes the raw value, as its own fields do. */
const setValue = (input: FieldProps['input'], value: string) =>
  input.onChange(value as never);

/** Label and description around a picker, as Tina's built-in fields have. */
const Labelled = ({
  field,
  input,
  children,
}: FieldProps & { children: ReactNode }) => (
  <div
    style={{
      display: 'grid',
      gridTemplateColumns: 'minmax(0, 1fr)',
      gap: 6,
      // Same inset as Tina's own fields, so the picker lines up with them.
      padding: '0 8px',
      marginBottom: 12,
      // Tina's form wrapper sets nowrap, which stops long labels wrapping.
      whiteSpace: 'normal',
    }}
  >
    {field.label !== false && (
      <span style={{ fontSize: 13, fontWeight: 600 }}>
        {String(field.label ?? input.name)}
      </span>
    )}
    {field.description && <span style={hint}>{field.description}</span>}
    {children}
  </div>
);
const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** `apiReference` embed: a schema, then one endpoint or "All endpoints". Value: `file` or `file|METHOD:/path`. */
export const ApiReferenceField = ({ field, input }: FieldProps) => {
  const loaded = useApiSchemas();
  const { file, id } = parseSchemaFile(text(input.value));
  return (
    <Labelled field={field} input={input}>
      <div style={box}>
        {!file && <p style={hint}>Choose a schema</p>}
        <Gate loaded={loaded}>
          {(entries) => {
            const entry = entries.find((e) => e.path === file);
            const endpoints = entry?.schema?.endpoints ?? [];
            const missingSchema = !!file && !entry;
            const missingEndpoint =
              !!id && !!entry?.schema && !endpoints.some((e) => e.id === id);
            return (
              <>
                <SchemaSelect
                  entries={entries}
                  file={file}
                  onPick={(next) => setValue(input, next)}
                />
                {missingSchema && (
                  <p role='alert' style={warning}>
                    {file} no longer exists. The value is kept until you change
                    it.
                  </p>
                )}
                {entry?.error && (
                  <p role='alert' style={warning}>
                    {entry.error}
                  </p>
                )}
                {entry?.schema && (
                  <Row label='Endpoint'>
                    <select
                      style={control}
                      value={id ?? ''}
                      onChange={(event) =>
                        setValue(
                          input,
                          event.target.value
                            ? `${file}|${event.target.value}`
                            : file
                        )
                      }
                    >
                      <option value=''>All endpoints</option>
                      {endpoints.map((e) => (
                        <option key={e.id} value={e.id}>
                          {endpointLabel(e)}
                        </option>
                      ))}
                      {missingEndpoint && id && (
                        <option value={id}>{id} (missing)</option>
                      )}
                    </select>
                  </Row>
                )}
                {missingEndpoint && (
                  <p role='alert' style={warning}>
                    {id} is not in {file}. The value is kept until you change
                    it.
                  </p>
                )}
              </>
            );
          }}
        </Gate>
      </div>
    </Labelled>
  );
};

const readGroup = (value: unknown) => {
  try {
    return parseApiGroup(text(value));
  } catch {
    return undefined;
  }
};

/** Navigation "Group of API References": a schema, a tag, and the endpoints to list. */
export const ApiGroupField = ({ field, input }: FieldProps) => {
  const loaded = useApiSchemas();
  // A group with no schema or tag still has the keys the editor already chose.
  let raw: { schema?: unknown; tag?: unknown } = {};
  try {
    raw = JSON.parse(text(input.value) || '{}') ?? {};
  } catch {}
  const group = readGroup(input.value);
  const file = text(raw.schema);
  const tag = text(raw.tag);
  const chosen = group?.endpoints ?? [];
  return (
    <Labelled field={field} input={input}>
      <div style={box}>
        {(!file || !tag) && <p style={hint}>Choose a schema and tag</p>}
        <Gate loaded={loaded}>
          {(entries) => {
            const entry = entries.find((e) => e.path === file);
            const schema = entry?.schema;
            const tags = [...new Set(schema?.endpoints.flatMap((e) => e.tags))];
            const tagged =
              schema?.endpoints.filter((e) => e.tags.includes(tag)) ?? [];
            const knownIds = new Set(tagged.map((e) => e.id));
            const missing = chosen.filter((id) => !knownIds.has(id));
            const missingSchema = !!file && !entry;
            const missingTag = !!tag && !!schema && !tags.includes(tag);
            // An empty list publishes every tagged endpoint (see resolveGroup), so
            // it shows as everything ticked.
            const all = chosen.length === 0;
            const ticked = (id: string) => all || chosen.includes(id);
            const current = all ? tagged.map((e) => e.id) : chosen;
            // The last tick stays: clearing it would store [] and publish all.
            const toggle = (id: string, on: boolean) => {
              const next = on
                ? [...current, id]
                : current.filter((c) => c !== id);
              if (next.length) setValue(input, formatApiGroup(file, tag, next));
            };
            const isLast = (id: string) => current.length === 1 && ticked(id);
            const lockedWhy =
              'A group needs at least one endpoint: tick another first';
            const locked = current.length === 1;
            const staleLocked = locked && missing.length === 1;
            return (
              <>
                <SchemaSelect
                  entries={entries}
                  file={file}
                  onPick={(next) =>
                    setValue(input, formatApiGroup(next, '', []))
                  }
                />
                {missingSchema && (
                  <p role='alert' style={warning}>
                    {file} no longer exists. The value is kept until you change
                    it.
                  </p>
                )}
                {entry?.error && (
                  <p role='alert' style={warning}>
                    {entry.error}
                  </p>
                )}
                {schema && (
                  <Row label='Tag'>
                    <select
                      style={control}
                      value={tag}
                      onChange={(event) =>
                        setValue(
                          input,
                          formatApiGroup(
                            file,
                            event.target.value,
                            schema.endpoints
                              .filter((e) =>
                                e.tags.includes(event.target.value)
                              )
                              .map((e) => e.id)
                          )
                        )
                      }
                    >
                      <option value=''>Choose a tag</option>
                      {tags.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                      {missingTag && (
                        <option value={tag}>{tag} (missing)</option>
                      )}
                    </select>
                  </Row>
                )}
                {missingTag && (
                  <p role='alert' style={warning}>
                    No endpoint in {file} has the tag {tag}. The value is kept
                    until you change it.
                  </p>
                )}
                {schema && tag && (
                  <fieldset
                    style={{
                      border: '1px solid #d1d5db',
                      borderRadius: 6,
                      padding: 8,
                      margin: 0,
                      maxHeight: 220,
                      overflowY: 'auto',
                      minWidth: 0,
                    }}
                  >
                    <legend style={{ fontSize: 13 }}>Endpoints</legend>
                    {tagged.map((e) => (
                      <label
                        key={e.id}
                        style={{
                          display: 'flex',
                          gap: 8,
                          fontSize: 13,
                          padding: '2px 0',
                        }}
                      >
                        <input
                          type='checkbox'
                          checked={ticked(e.id)}
                          disabled={isLast(e.id)}
                          title={isLast(e.id) ? lockedWhy : undefined}
                          onChange={(event) =>
                            toggle(e.id, event.target.checked)
                          }
                        />
                        <span style={{ overflowWrap: 'anywhere' }}>
                          {endpointLabel(e)}
                        </span>
                      </label>
                    ))}
                    {missing.map((id) => (
                      <label
                        key={id}
                        style={{
                          display: 'flex',
                          gap: 8,
                          fontSize: 13,
                          padding: '2px 0',
                          color: '#b45309',
                        }}
                      >
                        <input
                          type='checkbox'
                          checked
                          disabled={isLast(id)}
                          title={isLast(id) ? lockedWhy : undefined}
                          onChange={() => toggle(id, false)}
                        />
                        <span style={{ overflowWrap: 'anywhere' }}>
                          {id} (missing)
                        </span>
                      </label>
                    ))}
                  </fieldset>
                )}
                {schema && tag && locked && <p style={hint}>{lockedWhy}.</p>}
                {missing.length > 0 && !missingTag && (
                  <p role='alert' style={warning}>
                    {missing.join(', ')} {missing.length > 1 ? 'are' : 'is'} not
                    in {file} with the tag {tag}.{' '}
                    {staleLocked
                      ? 'Tick another endpoint, then untick it to remove.'
                      : 'Untick to remove.'}
                  </p>
                )}
              </>
            );
          }}
        </Gate>
      </div>
    </Labelled>
  );
};
