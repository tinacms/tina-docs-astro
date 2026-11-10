import type { SettingsQuery } from '../../tina/__generated__/types';

/** `T` with every key optional and nullable, at every depth (`__typename` is not needed). */
type Loose<T> = T extends object
  ? { [K in Exclude<keyof T, '__typename'>]?: Loose<T[K]> | null }
  : T;

/** The Settings `colorScheme` value, derived from the generated Settings query type. */
export type ColorScheme = Loose<
  NonNullable<SettingsQuery['settings']['colorScheme']>
>;

/** `#rgb`, `#rrggbb` or `#rrggbbaa`, any case, no surrounding whitespace. */
const hexColor = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

const isHexColor = (value: unknown): value is string =>
  typeof value === 'string' && hexColor.test(value);

/** `ui.validate` for the colour fields: empty is fine (the theme colour is used). */
export const validateHexColor = (value: string | null | undefined) =>
  value == null || value === '' || isHexColor(value)
    ? undefined
    : 'Enter a hex colour such as #7C3AED';

// Fields already reported, per `warn` function, so each is reported once per build.
const warnedBy = new WeakMap<(message: string) => void, Set<string>>();

/**
 * Builds the inline CSS that overrides the selected theme with the colours set
 * in Settings, or returns `undefined` when nothing valid is set.
 *
 * Only values that pass `isHexColor` reach the CSS, so a hand-edited Settings
 * file cannot inject markup. Each bad value is reported once per build through
 * `warn`. `:root:root:root` (0,3,0) outranks every theme rule (at most 0,2,0).
 */
export const siteColorsCss = (
  scheme: ColorScheme | null | undefined,
  warn: (message: string) => void = console.warn
): string | undefined => {
  if (!scheme) return undefined;

  const warned = warnedBy.get(warn) ?? new Set<string>();
  warnedBy.set(warn, warned);
  const report = (path: string, message: string) => {
    if (warned.has(path)) return;
    warned.add(path);
    warn(`[site colours] ${path}: ${message}`);
  };
  const pick = (path: string, value: string | null | undefined) => {
    if (value == null || value === '') return undefined;
    if (isHexColor(value)) return value;
    report(path, 'not a hex colour, ignored');
    return undefined;
  };

  const vars: [string, string][] = [];

  const brand = (
    name: 'primary' | 'secondary',
    start?: string,
    end?: string
  ) => {
    if (!start) {
      if (end) {
        report(
          `colorScheme.siteColors.${name}End`,
          `ignored because there is no valid ${name}Start`
        );
      }
      return;
    }
    vars.push(
      [`--brand-${name}`, start],
      [`--brand-${name}-text`, start],
      [`--brand-${name}-hover`, `color-mix(in srgb, ${start} 85%, black)`],
      [`--brand-${name}-gradient-start`, start],
      [`--brand-${name}-gradient-end`, end ?? start]
    );
  };

  const colors = scheme.siteColors;
  const primaryStart = pick(
    'colorScheme.siteColors.primaryStart',
    colors?.primaryStart
  );
  const primaryEnd = pick(
    'colorScheme.siteColors.primaryEnd',
    colors?.primaryEnd
  );
  const secondaryStart = pick(
    'colorScheme.siteColors.secondaryStart',
    colors?.secondaryStart
  );
  const secondaryEnd = pick(
    'colorScheme.siteColors.secondaryEnd',
    colors?.secondaryEnd
  );
  brand('primary', primaryStart, primaryEnd);
  brand('secondary', secondaryStart, secondaryEnd);

  const tocActive = pick(
    'colorScheme.siteColors.rightHandSideActiveColor',
    colors?.rightHandSideActiveColor
  );
  if (tocActive) vars.push(['--toc-active', tocActive]);
  const tocInactive = pick(
    'colorScheme.siteColors.rightHandSideInactiveColor',
    colors?.rightHandSideInactiveColor
  );
  if (tocInactive) vars.push(['--toc-inactive', tocInactive]);

  const toggle = scheme.customColorToggle;
  const background = pick(
    'colorScheme.customColorToggle.colorValue',
    toggle?.colorValue
  );
  if (background && toggle?.disableColor !== true) {
    vars.push(['--background-color', background]);
  }

  const sidebar = pick(
    'colorScheme.leftSidebarBackground',
    scheme.leftSidebarBackground
  );

  const rules: string[] = [];
  if (vars.length) {
    rules.push(
      `:root:root:root{${vars.map(([name, value]) => `${name}:${value}`).join(';')}}`
    );
  }
  if (sidebar) {
    rules.push(
      `:root:root:root [data-site-sidebar]{background-image:none;background-color:${sidebar}}`
    );
  }
  return rules.length ? rules.join('\n') : undefined;
};
