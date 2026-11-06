export {};

const root = document.documentElement;
const isDark = () => root.classList.contains('dark');
let count = 0;

const render = async (all = false) => {
  const nodes = [
    ...document.querySelectorAll<HTMLElement>('[data-mermaid]'),
  ].filter((node) => all || !node.dataset.mermaidDone);
  if (!nodes.length) return;
  for (const node of nodes) node.dataset.mermaidDone = 'true';

  const { default: mermaid } = await import('mermaid');
  mermaid.initialize({
    startOnLoad: false,
    suppressErrorRendering: true,
    theme: isDark() ? 'dark' : 'default',
  });
  for (const node of nodes) {
    const source = node.querySelector<HTMLElement>('[data-mermaid-source]');
    const output = node.querySelector<HTMLElement>('[data-mermaid-output]');
    if (!source || !output) continue;
    try {
      const { svg } = await mermaid.render(
        `mermaid-${++count}`,
        source.textContent ?? ''
      );
      output.innerHTML = svg;
      source.hidden = true;
    } catch {
      output.replaceChildren();
      source.hidden = false;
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
