/**
 * Ids the layout puts on every page. Heading ids never take these, so the
 * skip link, mobile menu and theme picker keep working whatever a page's
 * headings say.
 */
export const layoutIds = {
  content: 'content',
  mobileNav: 'mobile-nav',
  themeName: 'theme-name',
} as const;
