# Tina Docs Astro

A documentation template on Astro with TinaCMS visual editing. The public site is static HTML with no UI framework in the browser.

> **Experimental.** It depends on `@tinacms/astro` and `@tinacms/bridge`, which are pre-1.0, and on the `@tinacms/astro/experimental` island API.

## Which template?

Pick this one if you want Astro and near-zero client JavaScript. Pick [`tinacms/tina-docs`](https://github.com/tinacms/tina-docs) if you want Next.js, the API reference embed or the site-config colour fields.

## Quick start

```bash
pnpm install
pnpm dev          # tinacms dev + astro dev, admin at /admin/index.html
pnpm build:local  # tinacms build --local, astro build, Pagefind index
pnpm preview      # serves dist with the Node adapter
```

Needs Node 22.23.4 or newer on 22, or Node 24. Astro sets the minimum and the Tina CLI supports only those two majors. The template is self-contained: it has its own `pnpm-lock.yaml`, `tsconfig.json` and `biome.json`, and pins published Tina packages. With TinaCloud, set `TINA_CLIENT_ID` and `TINA_TOKEN`, and use `pnpm build`.

## How it works

- `output: 'static'`. Docs, navigation and settings are read at build time and prerendered.
- Each editable region is a `<TinaIsland>`. One on-demand route, `/tina-island/[name]`, re-renders a region from live data while you edit. It is served by the Node adapter, or by a function on Vercel.
- Click-to-edit works in `/admin`: click the title, the body or a field inside an embed to select that form field. Typing updates the preview.
- Embeds are Astro components using native HTML (`details`, `dialog`, CSS) and small vanilla scripts. Code is highlighted at build time by Astro's `<Code>`.

### What the browser receives

- No React in any client JavaScript. `react` and `react-dom` are installed only because `tinacms` lists them as peers for the admin; no React library is a dependency of the site (`react-icons`, `@heroicons/react`, `prism-react-renderer` and `react-markdown` are not used). The admin-only devDependencies `@monaco-editor/loader` and `monaco-editor` (types only) are not part of the site; the public build ships no Monaco.
- Pages with a Mermaid diagram load the Mermaid library in the browser (about 1.7 MB before compression). Other pages don't request it.
- Pages with a `<TinaIsland>` carry a one-line inline script that imports `/admin/bridge.js` only when the page is inside the admin iframe. Outside the iframe it does nothing: no bridge request, no `data-tina-form` payload. So the HTML is not byte-identical to a Tina-free Astro page.

## Editing and rebuilds

Every content edit (a page, the navigation, settings, a redirect) reaches the public site only after the next build. The admin preview updates live; the sidebar and table of contents refresh on save.

| Target | Public site | Editing in `/admin` | Rebuild trigger |
| --- | --- | --- | --- |
| Local | `pnpm dev` | Yes, local datalayer | Not needed |
| Static host | Yes | No (needs the island route) | TinaCloud webhook to the host's deploy hook, or CI on push to the content branch |
| Node adapter host | Yes | Yes, with TinaCloud or a self-hosted datalayer | Same as above |

CI covers `tinacms dev` only. Editing against TinaCloud on a built site was not verified in this repo; check it on your first deploy.

## Deploying

- **Vercel**: import the repo. `vercel.json` sets the build command to `pnpm build`. When `VERCEL` is set, the build uses `@astrojs/vercel` and writes `.vercel/output`: static pages, the Pagefind index, `.md` files and redirects are served as static files, and `/tina-island/[name]` runs as a function. Docs URLs also answer `Accept: text/markdown` with Markdown (see Markdown URLs). Set `TINA_CLIENT_ID` and `TINA_TOKEN` in the project's environment variables, and use Node 22 or 24.
- **Node host**: without `VERCEL`, the build uses `@astrojs/node` and writes `dist/client` and `dist/server`. Run `node dist/server/entry.mjs`.
- **Other static hosts**: serve `dist/client`.

## Search, locales, aliases, redirects

- **Search**: Pagefind indexes the static output (`dist/client`, or `.vercel/output/static` on Vercel) after `astro build`. Press `/` or use the header button. Results are filtered to the current page's locale. Search needs a build; it shows a hint in dev.
- **Locales**: `en` at `/docs`, `zh` at `/docs/zh`. Each locale has a docs collection (`docs`, `docsZh`) and its own navigation collection (`navigationBar`, `navigationBarZh`), whose page picker offers only that locale's docs. A page without a translation returns 404. Pages carry `lang`, `hreflang` and a canonical link.
- **Aliases**: set `alias` on a page and `/docs/r/<alias>` (`/docs/zh/r/<alias>` for `zh`) reaches it. An unknown alias returns 404.
- **Redirects**: aliases and the `redirects` list in the settings document are read when the config loads. The build writes `dist/client/_redirects` in `_redirects` format for hosts that support real 301/302 rules, and a meta-refresh page at every source path for hosts that do not. `pnpm preview` (the Node adapter) serves those pages, so it answers HTTP 200 with a meta-refresh; `astro dev` answers with a real redirect. Duplicate sources and sources or destinations that are not plain local paths fail the build.

## Diagrams

A code block with the language `mermaid` renders as a diagram in the browser, using the site's light or dark mode. A placeholder shows while Mermaid loads. If Mermaid can't load or parse it, or JavaScript is off, the source shows as code.

## Markdown URLs

Append `.md` to any docs URL (`/docs/guides/embeds.md`). Each embed has a plain-Markdown form. Every page links to it with `<link rel="alternate" type="text/markdown">`. The Copy menu's Open in ChatGPT and Open in Claude items send the page's `.md` URL to those tools, so they only work on a publicly reachable site.

On Vercel, a docs URL requested with `Accept: text/markdown` returns the page's Markdown, the same body as its `.md` URL; every other client gets HTML, and `/docs` responses carry `Vary: Accept`. The build adds header-conditional routes to `.vercel/output/config.json` (`src/lib/negotiation.ts`), and fails if the adapter's output shape changes. Limits: the match is on the header text, so q-values that reorder `text/markdown` and `text/html` are not honoured (`tina-docs` honours them); media types must be lowercase; and `/docs/r/<alias>/` with a trailing slash plus that header returns 404, because the adapter's redirect sources have no trailing slash.

The Node adapter and other static hosts serve HTML only for those requests and keep the `.md` URLs.

## Last updated from GitHub

Each docs page can show "Last updated by Jane Doe 3 days ago. See history", taken from the latest commit that touched the page's file. It replaces the "Last Edited" line on that page. The lookup runs at build time (at most two GitHub API calls per page) and ships no client JavaScript.

Set these to turn it on:

- `GITHUB_TOKEN` (required): a fine-grained token with read-only "Contents" access to the repo, or a classic token with `public_repo` (public repo) or `repo`.
- `GITHUB_OWNER` and `GITHUB_REPO`: the repo. On Vercel they fall back to `VERCEL_GIT_REPO_OWNER` and `VERCEL_GIT_REPO_SLUG`. `VERCEL_GIT_COMMIT_SHA`, when set, makes previews show the built commit's history instead of the default branch's.

Set them in your host's settings, or in the shell or `.env` for `astro build`. `astro dev` does not copy `.env` into the process, so export them in the shell there. The Astro project must sit at the repo root.

Notes:

- The relative time ("3 days ago") is as of the last build. The link's tooltip shows the exact dates.
- With any variable unset, nothing renders and the "Last Edited" line behaves as before.
- If GitHub fails (bad token, wrong repo, rate limit, outage), the build still passes: one warning prints, no further calls are made, and pages keep the "Last Edited" line.
- On a private repo, the history link only works for readers with access.

## Look and feel

The look is ported from `tina-docs` at the baseline commit: the header, sidebar card, table of contents, page typography, embeds and the six themes (`default`, `tina`, `blossom`, `lake`, `pine`, `indigo`, each in light and dark) come from its `src/styles/global.css` and components, rewritten as `.astro` files with no React. Choose the theme in the `Theme` setting. The theme picker at the bottom right shows in `astro dev`, or in a build when `PUBLIC_ENABLE_THEME_SELECTION=true`.

Intentional differences from `tina-docs`:

- The header tabs come from the navigation document. The sample has `Docs` and `Template`; tina-docs has `Docs` and `API`, and the API tab needs the API-schema collection, which is not ported. Tabs are links to the first page of each tab, so focusing a tab does not select it the way tina-docs' Radix tabs do.
- A language link sits next to the call-to-action buttons (and in the three-dot menu on small screens) when a translation exists.
- On small screens the theme toggle sits at the bottom of the menu drawer; tina-docs shows none there.
- The search dialog is a native `<dialog>`; it has no arrow-key result navigation.
- The sidebar groups use `<details>`, so they work without JavaScript and without the height animation.
- Callout and file-tree icons are outline icons, not the solid `react-icons` set.
- Images open the file in a new tab, not a lightbox. The scroll showcase stacks its panels.
- The table of contents highlights the heading nearest the top of the page; `tina-docs` rescales positions against the page height.
- There is no footer: `tina-docs` has none.
- Fonts (Inter, Roboto Flex) are self-hosted from `@fontsource` packages rather than `next/font`.
- The reference's dev-only indicator badges are not reproduced.

## Not supported

- Hosting under a sub-path (`base`).
- The API-schema collection, the API reference embed and the `/api/*` routes.

## Porting from `tina-docs`

Baseline: `tinacms/tina-docs` at `671577fd1e72c4effb75ff83b1e9f7f2254b724c`.

| Item | Status | Reason |
| --- | --- | --- |
| `docs` collection | Kept | Same fields except `auto_generated`, `body` templates as below |
| `auto_generated` field on `docs` | Not ported | Marks API-generated pages, which need the API-schema collection; nothing here reads it |
| `navigation-bar` collection | Kept as `navigationBar` and `navigationBarZh`, one per locale; `docsTab` only | `apiTab` and the API group template depend on the API-schema collection |
| `settings` collection | Kept, trimmed | Theme gallery kept (see the fields below); `roadmapUrl`, `licenseUrl` and `autoApiTitles` dropped: nothing in this starter reads them (`autoApiTitles` only serves API-reference pages); redirects kept |
| `site-config` collection | Deferred | Colour gradient settings need a theme system; one light and dark theme ships |
| `seo-information` field | Kept | Title and description have the `n/70` and `n/150` character counter (`text-input-with-count`) |
| `image-metadata` fields | Kept | The shared `src`, `width`, `height`, `alt` group; the `image-with-metadata` field records width and height when you pick an image (SVGs are stored without dimensions) |
| `API-schema` collection | Deferred | Needs Next API routes |
| Embeds: accordion, accordionBlock, Callout, cardGrid, codeTabs, fileStructure, imageEmbed, recipe, scrollShowcase, typeDefinition, youtube | Kept | Astro components |
| Embed: apiReference | Deferred | Needs the API-schema collection |
| Field: `monaco-code-editor` | Ported | Code Tabs and Recipe code, loaded from the CDN only when a code field is on screen; a plain textarea on touch devices or if the CDN fails. Light theme, JavaScript highlighting for every language (as in tina-docs) |
| Fields: `file-structure`, `image-with-metadata`, `text-input-with-count`, `redirect-item`, `theme-selector` | Ported | In `tina/admin-fields/`, admin only; icons are inline SVG |
| Field: `file-upload` (OpenAPI JSON) | Ported, not wired | Component and parser are in `tina/admin-fields/`; the API-schema collection (#33) sets it as its field's component |
| Field: `api-reference-selector` | Deferred | Imports Next app code |
| Routes: `process-api-docs`, `export-md`, `exports` | Not ported | Next API routes |
| `alias`, `previous`, `next` fields, locale collections | Additions | Exist in `tinacms/docs`, not `tina-docs` |
| `cmsUsageWarning` | Addition, not included | From `tinacms/docs`; a banner tied to that site's hosting, not part of a template |
| `property table` embed | Addition, not included | From `tinacms/docs`; `typeDefinition` covers property tables |

Embed prop shapes match `tina-docs`, with one authoring note: in the Tina MDX parser, write rich-text props on `Callout` on separate lines (`body={<>` newline text newline `</>}`); a one-line fragment can parse to an empty body. Rich text inside list items is stored as a Markdown string.

## Spike results

Run on this template with the 15-page sample (not a 50-page scratch repo):

- (a) Visual editing: pass. Title, body and a field inside a `Callout` select the right form field; typing updates the preview.
- (b) Pagefind: pass. A known phrase is found; the zh index returns nothing for it.
- (c) Locale routes: pass. `lang`, `hreflang`, canonical and a 404 for a missing translation.
- (d) Aliases: pass. `/docs/r/deploy` reaches its page; an unknown alias is 404.
- (e) Production-shaped editing on TinaCloud: not run.

## Tests

`pnpm check` first generates the Tina client (`pnpm codegen`), which `tina/__generated__` needs and a fresh clone does not have.

`pnpm build:e2e && pnpm test:e2e` is the whole local flow. The tests read their own small content tree in `e2e/fixtures/site/content`, not `content/`, so you can rewrite or replace the sample docs without touching a test. `build:e2e` builds that fixture by setting `E2E_CONTENT_ROOT=e2e/fixtures/site` (a repo-relative folder holding a `content/` tree; test-only, never set it on Vercel or TinaCloud). It deletes nothing locally. Adding a fixture page means updating the page counts in `e2e/public.spec.ts`.

`test:e2e` runs three Playwright projects: `guards` checks the build-time guard on an embed that is in the Tina schema but missing from the component registry (a mistyped embed name is not caught: it renders as literal text); `public` serves the built output with the Node adapter; `edit` drives `tinacms dev` and the admin iframe. Set `E2E_TARGET=guards`, `public` or `edit` to run one.

Gotchas:

- Running `pnpm test:e2e` after a plain `pnpm build:local`, or with other servers already on ports 4412, 4413 or 4415, serves real content and fails confusingly. Playwright reuses those servers outside CI.
- From an AI agent shell, unset `AI_AGENT` and `CLAUDECODE`, or Astro detaches the dev server.
- If another project holds ports 4001 and 9000, pass `--port` and `--datalayer-port` to `tinacms`.

### Replacing the sample docs

CI builds your real `content/` first (so a nav entry with no page or an invalid redirect still fails), then deletes `content/` and every file in `public/` except the three below, builds the fixture, and runs the tests. A green CI therefore means the tests do not depend on your docs or images. When you replace the sample, keep:

- `content/docs-zh` must exist. It may hold only a `.gitkeep`; the Chinese navigation document is needed only when that folder has pages. The English navigation document and `content/settings/config.json` are required.
- `/favicon.svg`, `/favicon.ico` and `/img/404-image.jpg` in `public/`. The image test fails and names the path if one is missing. If a template change needs another `public/` file, add it to the keep-list in both CI jobs; local runs skip the deletion and will not catch it.
- Note that the Scroll Showcase embed's default image is `/img/rico-replacement.jpg`, so after you delete that file a new showcase item shows a broken image in the editor.


