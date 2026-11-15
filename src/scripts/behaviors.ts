import { layoutIds } from '../lib/layout-ids';

type PagefindSubResult = {
  url: string;
  excerpt: string;
  locations: number[];
};

type PagefindResult = {
  url: string;
  meta: { title?: string };
  excerpt: string;
  sub_results: PagefindSubResult[];
};

// Link to the section with the most matches, the way Pagefind's own UI ranks
// sub-results, so a result opens at the matching heading, not the page top.
const bestSection = (item: PagefindResult) =>
  item.sub_results.reduce<PagefindSubResult | undefined>(
    (best, sub) =>
      !best || sub.locations.length > best.locations.length ? sub : best,
    undefined
  ) ?? item;

type PagefindApi = {
  search: (
    query: string,
    options: { filters: { locale: string } }
  ) => Promise<{
    results: { data: () => Promise<PagefindResult> }[];
  }>;
};

const root = document.documentElement;

/** Interface text for the page's locale, written by `Base` (see `src/lib/ui-strings.ts`). */
const strings: Record<string, string> = JSON.parse(
  document.querySelector('[data-ui-strings]')?.textContent || '{}'
);

const themeSelect =
  document.querySelector<HTMLSelectElement>('[data-theme-name]');
const activeTheme = [...root.classList]
  .find((cls) => cls.startsWith('theme-'))
  ?.slice(6);
if (themeSelect && activeTheme) themeSelect.value = activeTheme;
themeSelect?.addEventListener('change', (event) => {
  const name = (event.target as HTMLSelectElement).value;
  for (const cls of [...root.classList]) {
    if (cls.startsWith('theme-')) root.classList.remove(cls);
  }
  root.classList.add(`theme-${name}`);
  try {
    localStorage.setItem('theme-name', name);
  } catch {}
});

// The header is a Tina island: in the editor its HTML is replaced on every
// edit, so its controls are looked up when used, never held from page load.
// The mobile menu is a native modal <dialog>: showModal() makes the page behind
// inert and traps focus, and Escape closes it. The page scroll is locked in CSS.
const mobileNavDialog = () =>
  document.getElementById(layoutIds.mobileNav) as HTMLDialogElement | null;
const setMobileNav = (open: boolean) => {
  const dialog = mobileNavDialog();
  if (!dialog) return;
  if (open && !dialog.open) dialog.showModal();
  else if (!open) dialog.close();
  document
    .querySelector('[data-mobile-nav-open]')
    ?.setAttribute('aria-expanded', String(dialog.open));
};
// `close` doesn't bubble, so listen in the capture phase. Fires for Escape too.
document.addEventListener(
  'close',
  (event) => {
    if ((event.target as HTMLElement).id !== layoutIds.mobileNav) return;
    const opener = document.querySelector<HTMLElement>(
      '[data-mobile-nav-open]'
    );
    opener?.setAttribute('aria-expanded', 'false');
    opener?.focus();
  },
  true
);
// The menu is hidden from lg up, so don't leave an invisible modal open after a resize.
matchMedia('(min-width: 1024px)').addEventListener('change', (event) => {
  if (event.matches) mobileNavDialog()?.close();
});

/** Shows or hides a disclosure panel and keeps its toggle's aria-expanded in step. */
const setDisclosure = (
  toggle: Element | null | undefined,
  panel: HTMLElement | null | undefined,
  open: boolean
) => {
  if (!panel) return;
  panel.hidden = !open;
  toggle?.setAttribute('aria-expanded', String(open));
};

const setPickerOpen = (picker: Element, open: boolean) => {
  const toggle = picker.querySelector('[data-tab-picker-toggle]');
  setDisclosure(
    toggle,
    picker.querySelector<HTMLElement>('[data-tab-picker-list]'),
    open
  );
  toggle?.querySelector('svg')?.classList.toggle('rotate-180', open);
};

const setKebabOpen = (kebab: Element, open: boolean) =>
  setDisclosure(
    kebab.querySelector('[data-kebab-toggle]'),
    kebab.querySelector<HTMLElement>('[data-kebab-panel]'),
    open
  );

const chooseTab = (option: HTMLElement) => {
  const index = option.dataset.tabOption;
  for (const nav of document.querySelectorAll<HTMLElement>('[data-tab-nav]')) {
    nav.hidden = nav.dataset.tabNav !== index;
  }
  const picker = option.closest('[data-tab-picker]');
  if (!picker) return;
  const label = picker.querySelector('[data-tab-picker-label]');
  if (label) label.textContent = option.textContent;
  setPickerOpen(picker, false);
  picker.querySelector<HTMLElement>('[data-tab-picker-toggle]')?.focus();
};

const searchKey = /mac|iphone|ipad|ipod/i.test(navigator.userAgent)
  ? null
  : 'Ctrl + K';
const labelSearchHint = () => {
  const hint = document.querySelector('[data-search-hint]');
  if (hint && searchKey) hint.textContent = searchKey;
};
labelSearchHint();
const headerIsland = document.querySelector('header')?.parentElement;
if (headerIsland && window.self !== window.top) {
  new MutationObserver(labelSearchHint).observe(headerIsland, {
    childList: true,
  });
}

const dialog = document.querySelector<HTMLDialogElement>(
  '[data-search-dialog]'
);
const input = dialog?.querySelector<HTMLInputElement>('[data-search-input]');
const statusEl = dialog?.querySelector<HTMLElement>('[data-search-status]');
const list = dialog?.querySelector<HTMLUListElement>('[data-search-results]');
let pagefind: PagefindApi | undefined;

const pagefindUrl = '/pagefind/pagefind.js';
const loadPagefind = async () => {
  pagefind ??= (await import(/* @vite-ignore */ pagefindUrl)) as PagefindApi;
  return pagefind;
};

const openSearch = () => {
  dialog?.showModal();
  input?.focus();
};

document.addEventListener('click', (event) => {
  const target = event.target as HTMLElement;
  if (target.closest('[data-theme-toggle]')) {
    const dark = root.classList.toggle('dark');
    try {
      localStorage.setItem('theme', dark ? 'dark' : 'light');
    } catch {}
    return;
  }
  if (target.closest('[data-search-open]')) return openSearch();
  if (target.closest('[data-mobile-nav-open]')) return setMobileNav(true);
  if (target.closest('[data-mobile-nav-close]')) return setMobileNav(false);
  const pickerToggle = target.closest('[data-tab-picker-toggle]');
  const picker = pickerToggle?.closest('[data-tab-picker]');
  if (picker) {
    const list = picker.querySelector<HTMLElement>('[data-tab-picker-list]');
    return setPickerOpen(picker, !!list?.hidden);
  }
  const option = target.closest<HTMLElement>('[data-tab-option]');
  if (option) return chooseTab(option);
  const kebab = target.closest('[data-kebab-toggle]')?.closest('[data-kebab]');
  const panel = kebab?.querySelector<HTMLElement>('[data-kebab-panel]');
  if (kebab && panel) setKebabOpen(kebab, panel.hidden);
});
document.addEventListener('mousedown', (event) => {
  const target = event.target as Node;
  const kebab = document.querySelector('[data-kebab]');
  const panel = kebab?.querySelector<HTMLElement>('[data-kebab-panel]');
  if (kebab && panel && !panel.hidden && !kebab.contains(target))
    setKebabOpen(kebab, false);
  const picker = document.querySelector('[data-tab-picker]');
  const list = picker?.querySelector<HTMLElement>('[data-tab-picker-list]');
  if (picker && list && !list.hidden && !picker.contains(target))
    setPickerOpen(picker, false);
});
// Escape closes the open picker, else the open kebab, and returns focus to its
// toggle. The mobile menu dialog closes itself on Escape; cancelling the keydown
// for the picker keeps the menu around it open.
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  const picker = document.querySelector('[data-tab-picker]');
  const list = picker?.querySelector<HTMLElement>('[data-tab-picker-list]');
  if (picker && list && !list.hidden) {
    event.preventDefault();
    setPickerOpen(picker, false);
    picker.querySelector<HTMLElement>('[data-tab-picker-toggle]')?.focus();
    return;
  }
  const kebab = document.querySelector('[data-kebab]');
  const panel = kebab?.querySelector<HTMLElement>('[data-kebab-panel]');
  if (kebab && panel && !panel.hidden) {
    setKebabOpen(kebab, false);
    kebab.querySelector<HTMLElement>('[data-kebab-toggle]')?.focus();
  }
});
document.addEventListener('keydown', (event) => {
  const target = event.target as HTMLElement;
  const shortcut =
    (event.key === '/' && !['INPUT', 'TEXTAREA'].includes(target.tagName)) ||
    (event.key === 'k' && (event.metaKey || event.ctrlKey));
  if (shortcut) {
    event.preventDefault();
    openSearch();
  }
});

let latest = 0;
input?.addEventListener('input', async () => {
  const ticket = ++latest;
  const query = input.value.trim();
  if (!list || !statusEl) return;
  list.replaceChildren();
  if (!query) {
    statusEl.textContent = strings.searchStart;
    return;
  }
  try {
    statusEl.textContent = strings.searchLoading;
    const api = await loadPagefind();
    const { results } = await api.search(query, {
      filters: { locale: root.lang },
    });
    const items = await Promise.all(results.slice(0, 8).map((r) => r.data()));
    if (ticket !== latest) return;
    statusEl.textContent = results.length ? '' : strings.searchEmpty;
    for (const item of items) {
      const section = bestSection(item);
      const li = document.createElement('li');
      const link = document.createElement('a');
      link.href = section.url;
      link.className =
        'group block rounded-lg p-3 transition-colors hover:bg-neutral-background-secondary';
      const title = document.createElement('strong');
      title.className = 'font-medium text-brand-primary';
      title.textContent = item.meta.title ?? item.url;
      const excerpt = document.createElement('span');
      excerpt.className =
        'mt-1 line-clamp-2 block text-sm text-neutral-text-secondary';
      excerpt.innerHTML = section.excerpt;
      link.append(title, excerpt);
      li.append(link);
      list.append(li);
    }
  } catch {
    statusEl.textContent = strings.searchUnavailable;
  }
});

const tocItems = [...document.querySelectorAll<HTMLElement>('.toc-item')];
if (tocItems.length) {
  const byId = new Map(
    tocItems.flatMap((item) =>
      item.dataset.tocId ? [[item.dataset.tocId, item] as const] : []
    )
  );
  const top = tocItems.find((item) => 'tocTop' in item.dataset);
  const activate = (item: HTMLElement | undefined) => {
    for (const other of tocItems) other.removeAttribute('data-active');
    item?.setAttribute('data-active', '');
  };
  const findHeadings = () =>
    [...byId.keys()].flatMap((id) => {
      const heading = document.getElementById(id);
      return heading ? [heading] : [];
    });
  let headings = findHeadings();
  // The current section is the last heading above a line just under where a
  // TOC jump lands it (scroll-mt-4), like Starlight's reading band. At the
  // bottom of the page the last item wins, since a short final section never
  // reaches the line. A TOC link (or a #hash on load) pins its item until the
  // user scrolls again, for short sections near the end.
  const line = 80;
  let pinned: HTMLElement | undefined;
  let settling: ReturnType<typeof setTimeout> | undefined;
  const settle = () => {
    clearTimeout(settling);
    settling = setTimeout(() => {
      settling = undefined;
    }, 150);
  };
  const pin = (item: HTMLElement | undefined) => {
    if (!item) return;
    pinned = item;
    settle();
    activate(item);
  };
  const update = () => {
    if (pinned) return activate(pinned);
    const atBottom =
      window.scrollY > 0 &&
      window.scrollY + window.innerHeight >=
        document.documentElement.scrollHeight - 1;
    let current: HTMLElement | undefined = top;
    if (atBottom && headings.length) {
      current = byId.get(headings[headings.length - 1].id);
    } else {
      for (const heading of headings) {
        if (heading.getBoundingClientRect().top <= line) {
          current = byId.get(heading.id);
        }
      }
    }
    activate(current);
  };
  document.addEventListener(
    'scroll',
    () => {
      // Scroll events while a pinned jump is still moving keep the pin.
      if (settling) settle();
      else pinned = undefined;
      update();
    },
    { passive: true }
  );
  document.querySelector('[data-toc]')?.addEventListener('click', (event) => {
    const link = (event.target as HTMLElement).closest('a');
    if (link) pin(link.closest<HTMLElement>('.toc-item') ?? undefined);
  });
  try {
    pin(byId.get(decodeURIComponent(location.hash.slice(1))));
  } catch {
    // A malformed #hash just leaves nothing pinned.
  }
  update();

  // The Tina bridge swaps the doc island's HTML with no event, so look the
  // headings up again whenever the page changes inside the admin iframe.
  if (window.self !== window.top) {
    new MutationObserver(() => {
      headings = findHeadings();
      update();
    }).observe(document.body, { childList: true, subtree: true });
  }
}

const selectTab = (tab: HTMLElement, focus = false) => {
  const group = tab.closest<HTMLElement>('[data-tabs]');
  if (!group) return;
  const tabs = [...group.querySelectorAll<HTMLElement>('[role="tab"]')];
  const panels = [...group.querySelectorAll<HTMLElement>('[role="tabpanel"]')];
  const index = tabs.indexOf(tab);
  tabs.forEach((other, i) => {
    other.setAttribute('aria-selected', String(i === index));
    other.tabIndex = i === index ? 0 : -1;
    if (panels[i]) panels[i].hidden = i !== index;
  });
  if (focus) tab.focus();
};

/** Shows "Copied" on a button label for a moment, then puts its own text back. */
const flash = (label: HTMLElement) => {
  label.dataset.label ??= label.textContent ?? '';
  label.textContent = strings.copied;
  setTimeout(() => {
    label.textContent = label.dataset.label ?? '';
  }, 1500);
};

/** Hides the Copy menu panel and resets the toggle's aria-expanded. By default focus returns to the toggle if it was inside the panel; `refocus` overrides that. */
const closeCopyPanel = (menu: HTMLElement, refocus?: boolean) => {
  const panel = menu.querySelector<HTMLElement>('[data-copy-panel]');
  const toggle = menu.querySelector<HTMLElement>('[data-copy-toggle]');
  if (!panel) return;
  const hadFocus = panel.contains(document.activeElement);
  panel.hidden = true;
  toggle?.setAttribute('aria-expanded', 'false');
  if (refocus ?? hadFocus) toggle?.focus();
};

const openCopyMenus = () =>
  [...document.querySelectorAll<HTMLElement>('[data-copy-menu]')].filter(
    (menu) => menu.querySelector('[data-copy-panel]:not([hidden])')
  );

// A click outside an open Copy menu closes it, leaving focus where the click put it.
document.addEventListener('mousedown', (event) => {
  for (const menu of openCopyMenus()) {
    if (!menu.contains(event.target as Node)) closeCopyPanel(menu, false);
  }
});

// Escape closes an open Copy menu; focus goes back to the toggle if it was in the menu.
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  for (const menu of openCopyMenus()) {
    closeCopyPanel(menu, menu.contains(document.activeElement));
  }
});

/**
 * Copies the page's Markdown. Safari only allows a clipboard write during the click, so the
 * write starts now and the fetched text is handed to it as a promise. writeText is the
 * fallback for browsers without ClipboardItem.
 */
const copyMarkdown = async (url: string) => {
  const text = fetch(url).then((response) => {
    if (!response.ok) throw new Error(`${response.status} ${url}`);
    return response.text();
  });
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard.write) {
    return navigator.clipboard.writeText(await text);
  }
  const blob = text.then((t) => new Blob([t], { type: 'text/plain' }));
  return navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
};

/** The LLM prompt needs an absolute .md URL, so the hrefs are built from the current origin each time the menu opens (a build-time localhost siteUrl can't leak). */
const setLlmLinks = (panel: HTMLElement) => {
  for (const link of panel.querySelectorAll<HTMLAnchorElement>('[data-llm]')) {
    const url = new URL(link.dataset.llmPage ?? '', location.origin);
    const prompt = `Read from ${url.href} so I can ask questions about it.`;
    link.href = `${link.dataset.llm}${encodeURIComponent(prompt)}`;
  }
};

/** Click handling for the Copy menu: toggle, close after choosing a link, or copy the page as Markdown. */
const handleCopyMenuClick = async (
  event: MouseEvent,
  target: HTMLElement,
  menu: HTMLElement
) => {
  const panel = menu.querySelector<HTMLElement>('[data-copy-panel]');
  const toggle = target.closest<HTMLElement>('[data-copy-toggle]');
  if (toggle && panel) {
    if (panel.hidden) {
      setLlmLinks(panel);
      panel.hidden = false;
      toggle.setAttribute('aria-expanded', 'true');
    } else {
      closeCopyPanel(menu);
    }
    return;
  }
  if (panel?.contains(target) && target.closest('a')) {
    // Modifier-clicks open a new tab; keep the menu so the next link can be opened too.
    if (!(event.metaKey || event.ctrlKey || event.shiftKey))
      closeCopyPanel(menu);
    return;
  }
  const page = target.closest<HTMLElement>('[data-copy-page]');
  if (!page) return;
  try {
    await copyMarkdown(page.dataset.copyPage ?? '');
    const label = menu.querySelector<HTMLElement>('[data-copy-label]');
    if (label) flash(label);
  } finally {
    closeCopyPanel(menu);
  }
};

document.addEventListener('click', async (event) => {
  const target = event.target as HTMLElement;

  const tab = target.closest<HTMLElement>('[data-tabs] [role="tab"]');
  if (tab) return selectTab(tab);

  const copy = target.closest<HTMLElement>('[data-copy]');
  if (copy) {
    const scope =
      copy.closest('[data-copy-root]') ??
      copy
        .closest('[data-tabs]')
        ?.querySelector('[role="tabpanel"]:not([hidden])');
    const code = scope?.querySelector('pre')?.textContent;
    if (!code) return;
    await navigator.clipboard.writeText(code);
    return flash(copy.querySelector<HTMLElement>('[data-copy-text]') ?? copy);
  }

  const step = target.closest<HTMLElement>('[data-recipe-step]');
  if (step) {
    const section = step.closest<HTMLElement>('[data-recipe]');
    if (!section) return;
    const start = Number(step.dataset.start);
    const end = Number(step.dataset.end);
    for (const other of section.querySelectorAll('[data-recipe-step]')) {
      other.setAttribute('aria-pressed', String(other === step));
    }
    for (const line of section.querySelectorAll<HTMLElement>('[data-line]')) {
      const n = Number(line.dataset.line);
      line.classList.toggle('recipe-hl', n >= start && n <= end);
    }
    return;
  }

  const menu = target.closest<HTMLElement>('[data-copy-menu]');
  if (menu) return handleCopyMenuClick(event, target, menu);
});

document.addEventListener('keydown', (event) => {
  const tab = (event.target as HTMLElement).closest<HTMLElement>(
    '[data-tabs] [role="tab"]'
  );
  if (!tab) return;
  const tabs = [
    ...(tab
      .closest('[data-tabs]')
      ?.querySelectorAll<HTMLElement>('[role="tab"]') ?? []),
  ];
  const i = tabs.indexOf(tab);
  const last = tabs.length - 1;
  const moves: Record<string, number> = {
    ArrowRight: i === last ? 0 : i + 1,
    ArrowLeft: i === 0 ? last : i - 1,
    Home: 0,
    End: last,
  };
  if (event.key in moves) {
    event.preventDefault();
    selectTab(tabs[moves[event.key]], true);
  }
});
