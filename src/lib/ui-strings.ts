import type { Locale } from './locales';

/**
 * Interface text for each locale: the page chrome around the content (search,
 * table of contents, previous/next, Copy menu, last edited, 404). Content and
 * navigation come from Tina. A new locale adds an entry here; the type makes
 * every key required.
 */
const en = {
  /** BCP 47 tag for dates and relative times. */
  dateLocale: 'en-US',
  skipToContent: 'Skip to content',
  search: 'Search...',
  searchDialog: 'Search documentation',
  searchQuery: 'Search query',
  searchStart: 'Start searching the llamas...',
  searchLoading: 'Mustering all the Llamas...',
  searchEmpty: 'No Llamas Found...',
  searchUnavailable: 'Search is available after a production build.',
  breadcrumb: 'Breadcrumb',
  pagination: 'Pagination',
  previous: 'Previous',
  next: 'Next',
  onThisPage: 'On this page',
  overview: 'Overview',
  copy: 'Copy',
  copied: 'Copied',
  moreCopyOptions: 'More copy options',
  copyPage: 'Copy page',
  copyPageHint: 'Copy page as Markdown for LLMs',
  viewMarkdown: 'View as Markdown',
  viewMarkdownHint: 'View this page as plain text',
  openInChatGpt: 'Open in ChatGPT',
  openInClaude: 'Open in Claude',
  askAboutPage: 'Ask questions about this page',
  /** `{date}` is replaced. */
  lastEdited: 'Last Edited: {date}',
  /** `{author}` and `{time}` are replaced. */
  lastUpdatedBy: 'Last updated by {author} {time}.',
  justNow: 'just now',
  seeHistory: 'See history',
  notFoundTitle: 'Page not found',
  notFoundBack: 'Back to the docs',
  notFoundImageAlt: '404 Llama',
  errorTitle: 'Something went wrong',
  errorBody: 'The server hit an error. Try again in a moment.',
};

export type UiStrings = { [K in keyof typeof en]: string };

export const uiStrings: Record<Locale, UiStrings> = {
  en,
  zh: {
    dateLocale: 'zh-CN',
    skipToContent: '跳到正文',
    search: '搜索...',
    searchDialog: '搜索文档',
    searchQuery: '搜索关键词',
    searchStart: '输入关键词开始搜索...',
    searchLoading: '搜索中...',
    searchEmpty: '没有找到结果',
    searchUnavailable: '生产构建后才能使用搜索。',
    breadcrumb: '面包屑导航',
    pagination: '翻页',
    previous: '上一页',
    next: '下一页',
    onThisPage: '本页内容',
    overview: '概览',
    copy: '复制',
    copied: '已复制',
    moreCopyOptions: '更多复制选项',
    copyPage: '复制页面',
    copyPageHint: '将页面复制为 Markdown，供 LLM 使用',
    viewMarkdown: '以 Markdown 查看',
    viewMarkdownHint: '以纯文本查看此页面',
    openInChatGpt: '在 ChatGPT 中打开',
    openInClaude: '在 Claude 中打开',
    askAboutPage: '就此页面提问',
    lastEdited: '最后编辑：{date}',
    lastUpdatedBy: '{author} 于{time}更新。',
    justNow: '刚刚',
    seeHistory: '查看历史',
    notFoundTitle: '页面未找到',
    notFoundBack: '返回文档',
    notFoundImageAlt: '404 羊驼',
    errorTitle: '出错了',
    errorBody: '服务器出错了，请稍后再试。',
  },
};

export const ui = (locale: Locale): UiStrings => uiStrings[locale];

/** The strings the browser scripts need, written into the page as JSON by `Base`. */
export const clientStringKeys = [
  'searchStart',
  'searchLoading',
  'searchEmpty',
  'searchUnavailable',
  'copied',
] as const satisfies (keyof UiStrings)[];

/** Splits a template such as `lastUpdatedBy` into text and `{name}` placeholders, in order. */
export const templateParts = (template: string) =>
  template
    .split(/(\{\w+\})/)
    .filter(Boolean)
    .map((part) =>
      /^\{\w+\}$/.test(part) ? { slot: part.slice(1, -1) } : { text: part }
    );
