// Code is stored with U+FFFD in place of every space (see
// content/docs/tinadocs-features/code-components.mdx); the embeds decode it.
// The editor shows normal spaces. Saving a snippet that had real spaces
// rewrites them all to U+FFFD, which renders the same.
export const codeFormat = (value: string | undefined) =>
  (value ?? '').replaceAll('�', ' ');

export const codeParse = (value: string | undefined) =>
  (value ?? '').replaceAll(' ', '�');
