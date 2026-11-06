export {};

const root = document.documentElement;
const isDark = () => root.classList.contains('dark');
const rendered = new Map<string, string>();
let count = 0;

const sourceOf = (node: HTMLElement) =>
  node.querySelector<HTMLElement>('[data-mermaid-source]');
const outputOf = (node: HTMLElement) =>
  node.querySelector<HTMLElement>('[data-mermaid-output]');
const cacheKey = (dark: boolean, node: HTMLElement) =>
  `${dark}:${sourceOf(node)?.textContent ?? ''}`;

const show = (node: HTMLElement, svg: string) => {
  const source = sourceOf(node);
  const output = outputOf(node);
  if (!source || !output) return;
  output.innerHTML = svg;
  source.hidden = true;
  node.dataset.mermaidState = 'rendered';
  // Mermaid only names a diagram that sets accTitle or accDescr. The hidden
  // source is still read as the description.
  const graphic = output.querySelector('svg');
  if (!graphic) return;
  if (!graphic.hasAttribute('aria-labelledby')) {
    graphic.setAttribute('aria-label', 'Diagram');
  }
  if (!graphic.hasAttribute('aria-describedby')) {
    source.id = `${graphic.id}-source`;
    graphic.setAttribute('aria-describedby', source.id);
  }
};

const fail = (node: HTMLElement) => {
  outputOf(node)?.replaceChildren();
  const source = sourceOf(node);
  if (source) source.hidden = false;
  node.dataset.mermaidState = 'failed';
};

const render = async (all = false) => {
  const dark = isDark();
  const pending: HTMLElement[] = [];
  for (const node of document.querySelectorAll<HTMLElement>('[data-mermaid]')) {
    if (!all && node.dataset.mermaidState) continue;
    node.dataset.mermaidState ??= 'loading';
    // A bridge swap brings back the same source. Restoring it here happens
    // before the browser paints, so live edits don't flash or move the page.
    const svg = rendered.get(cacheKey(dark, node));
    if (svg) show(node, svg);
    else pending.push(node);
  }
  if (!pending.length) return;

  let mermaid: typeof import('mermaid').default;
  try {
    ({ default: mermaid } = await import('mermaid'));
  } catch {
    for (const node of pending) fail(node);
    return;
  }
  mermaid.initialize({
    startOnLoad: false,
    suppressErrorRendering: true,
    theme: dark ? 'dark' : 'default',
  });
  for (const node of pending) {
    // A theme change started a newer render that covers these nodes.
    if (isDark() !== dark) return;
    if (!node.isConnected) continue;
    try {
      const { svg } = await mermaid.render(
        `mermaid-${++count}`,
        sourceOf(node)?.textContent ?? ''
      );
      rendered.set(cacheKey(dark, node), svg);
      show(node, svg);
    } catch {
      fail(node);
    }
  }
};

render();

// The Tina bridge replaces island HTML and sends no event, so watch for new
// diagrams while the page is in the admin iframe.
if (window.self !== window.top) {
  new MutationObserver(() => render()).observe(document.body, {
    childList: true,
    subtree: true,
  });
}

let dark = isDark();
new MutationObserver(() => {
  if (isDark() === dark) return;
  dark = isDark();
  render(true);
}).observe(root, { attributes: true, attributeFilter: ['class'] });
