/**
 * The rules a settings redirect must pass. The build (`redirects.ts`) and the
 * admin form (`tina/collections/settings.ts`) share them, so an editor sees in
 * the form what would otherwise fail the next build. No Node imports: the
 * admin bundle loads this file.
 */

/** A path on this site: one leading `/`, no whitespace, `\`, encoded `.` `/` `\`, or `.`/`..` segments. */
export const isLocalPath = (value: string) =>
  /^\/(?!\/)[^\s\\]*$/.test(value) &&
  !/%(2e|2f|5c)/i.test(value) &&
  value.split('/').every((part) => part !== '.' && part !== '..');

type Redirects = { redirects?: ({ source?: string | null } | null)[] | null };

/** Admin validation for a redirect's source or destination. */
export const redirectPathError = (value: string | undefined) => {
  if (!value) return 'Required';
  if (!isLocalPath(value)) {
    return 'Use a path on this site, like /docs/page: one leading /, no spaces, backslashes, or . and .. segments';
  }
  return undefined;
};

/** Admin validation for a redirect's source: a path, and not another redirect's source. */
export const redirectSourceError = (
  value: string | undefined,
  form?: Redirects
) => {
  const error = redirectPathError(value);
  if (error) return error;
  const same = (form?.redirects ?? []).filter((r) => r?.source === value);
  return same.length > 1 ? 'Another redirect has this source' : undefined;
};
