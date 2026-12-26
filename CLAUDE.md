# mayoi-typescript

Mayoi plugin `tabhan-typescript` (renamed from `tabhan-medusa` / mayoi-medusa on 2026-12-01): THE plugin that owns
`typescript`, `javascript`, `react` and `gherkin`. Mayoi runs one language server per language (the first enabled
plugin by name, `cmd/mayoi/lsp.go` `serverContrib`) and plugins cannot be enabled per folder, so one plugin serves all
of them and turns framework **packs** on per folder by detection: generic (always: proxy to
typescript-language-server, diagnostics merge, Node module names and import following, ported from tabhan-symfony),
medusa (existing detection), bdd (playwright-bdd / cucumber packages, `e2e` folders, `defineBddConfig` globs) and
Symfony/Oro JS (a `composer.json`). tabhan-symfony (from 0.4.0) and tabhan-oro (from 0.2.0) no longer list
`javascript`. A standalone repo (not a fork of tabhan-php, tabhan-symfony or tabhan-oro: there is no PHP and no
Intelephense here); it copies only the infrastructure it needs from them: launcher, programs and install prompt, proxy
in front of typescript-language-server, Rebuild Index trigger, pick helpers, node runner, build script and test client.

This repo is public. **Never put the names, hosts, data or private package names of the test project in it**, and
never copy code from the user's private Medusa notes (only ideas about where Medusa defines things were taken).
Fixtures are synthetic; `test/manifest.test.mjs` fails when a name listed in the env var `TABHAN_PRIVATE_NAMES`
(comma-separated; set it in your shell, never in the repo) shows up.

## Scope (first release, decided 2026-12-01; phase 2 added the same day)

One language server, `tabhan-typescript.typescript`, for `typescript`, `javascript` and `react`: a proxy that forwards
everything to typescript-language-server and answers definition, hover and references itself when the cursor is on a
Medusa name (merging with the upstream's answer for hover and references; definitions of ours stand alone).

Done: events (constants, strings, emitters, subscribers, framework builders), workflow hooks, workflow and step ids,
API routes (file convention, URL strings, middleware matchers, route-file hover), container keys, admin widget
zones, the **Go to Project Definition** search box (types, then items), **Rebuild Index**, **Install Missing Language
Servers**.

Phase 2 (on `develop`): Payload collections and globals, Puck components and blocks, playwright-bdd steps with
`.feature` files, four kinds of warning (diagnostics), container keys kept in constants through imports.

Left out on purpose (README Limitations): names built at runtime, following imports other than those of constants, plugin packages in
`node_modules` other than `@medusajs/*`, core `middlewares` matchers, regex matchers, `[...slug]` matching, links and
jobs as cursor targets (search box only), the dashboard's injection point of a zone (not reliably findable: the
definition is the zone list of `@medusajs/admin-shared`), completion.

## Where it works (decided 2026-12-26)

- Activation is `onLanguage:` of its four languages and `workspaceContains:package.json`, never `onStartup`. Unasked,
  a folder is asked about missing programs when it has a `package.json` or workspace file at its root, or as a file of
  the plugin's languages opens in a project (`composer.json` counts there: Oro JavaScript and e2e). A PHP folder with
  neither is left alone.
- Setting `active` (`automatic`, `on`, `off`): the folder's `.mayoi/settings.json` first, then the person's, read by
  the plugin and the resolver themselves (Mayoi takes no plugin setting from a folder, and reads none of SSH folders).
  Off: idle server, nothing stored or asked, commands say why. Never write that file, never ask.

- Keys shared with tabhan-oro and tabhan-symfony (decided 2026-12-26): Mayoi gives a key to one plugin whatever the
  folder, so the command is handed to the plugin the folder is for (`plugin/handoff.mjs`, `commands.run` of another
  plugin's command; the one handed it never hands it on). A project the Oro plugin takes gets its search on
  `cmd+;`; `goToJsDefinition` (`cmd+alt+;`) is always this plugin's. Rebuild Index runs every plugin that takes the folder.

## Packs added in 0.2.0 (decided 2026-12-01)

- **Generic JS** (`js.js`, `jsnav.js`, targets in `cursor.js`): `stringTargetAt` (module-name strings, `routing.generate`,
  `__()`: need no index, answered at once) and `importTargetAt` (an identifier an import gave; tried after the Medusa
  targets). In the proxy a Node-rules module name and an imported name are `upstreamFirst`: the upstream's answer wins,
  ours only when it is empty (imported name: or stops on the import statement's lines); Oro-rule module names, routes
  and translations stand alone. Hover: module name = upstream then ours; imported name = ours only when the upstream
  has none; others ours first.
- **Symfony/Oro JS** (`framework.js`): never parses PHP. Reads `routes.json`, `translations.json` and `js.json` from
  `<root>/.mayoi/tabhan-oro/`, else `<root>/.mayoi/tabhan-symfony/` (per file, first folder that has it), stat'ed at
  most once a second, read again when mtime or size changed, a file that went is no data; on only while the root has a
  `composer.json`. `TABHAN_TS_FRAMEWORK_DIR` replaces the folders (tests and trials). `js.json` contract (the other
  plugins write it, their CLAUDE.md "Files other plugins read"): `{"v":1,"bundles":{short: absolute dir},
  "publicDir": abs|null, "aliases":[{name, target, prefix, file, line}], "jsDomains":[...]}`; `bundles` keys are
  `bundleName.toLowerCase().replace(/bundle$/, "")`; `<short>/<rest>` is `<dir>/Resources/public/<rest>` with suffixes
  `["", ".js", ".ts", "/index.js"]`, then `<publicDir or root/public>/bundles/<short>/<rest>`; `name` has no `$`,
  `prefix = !exact`; both kinds apply to the exact name unless target equals name, prefixes also to `name/rest`
  (longest first), re-resolved up to 5 times, after dropping a loader prefix (`text!`) and a trailing `$`. Empty
  `jsDomains` means every domain; with no js.json the default is `jsmessages`, `validators`. Never write to those
  folders.
- **BDD discovery** (`bdd.js`, joined to the index jobs in `Index._build`): features and steps below any `e2e` folder
  (case-insensitive) outside node_modules, vendor, var, public/bundles and hidden folders, plus the plain-string
  globs of `defineBddConfig({features, steps})` (also inside helper calls; tried from the config's folder and the
  project root). `Found.own(file)` is the path test for live updates (`ctxFor`); `ctx.steps` makes any script of those
  places a steps file. Medusa diagnostics still only run for files in Medusa packages. The Oro stash in mayoi-oro
  (read only) was the model; its regex-prefix and lexer fixes were already here, plus the template-expression regex
  fix in `lex.js`.
- Keybindings: Mayoi gives a plugin's key to the first enabled plugin by name when no Mayoi command or keybindings.json
  entry has it (`cmd/mayoi/plugins.go`, `taken`); a duplicate is skipped silently. tabhan-oro and tabhan-symfony
  also bind Ctrl+; / Ctrl+Shift+; and sort first, so each command here lists a second key (Ctrl+Alt+; and
  Ctrl+Alt+Shift+;) that applies when the first is taken.

## Decisions

- **Index** (`src/server/index.js`, facts per file from `extract.js`, joined in `resolve()`): packages are the root
  and every pnpm-workspace / `workspaces` package whose package.json depends on any `@medusajs/*` and has a `src/`.
  Framework code comes from `node_modules/@medusajs/*` (real paths, deduplicated): `core-flows`, `medusa` (routes
  and subscribers) and `utils` (constants) are walked; every package's `dist/index.js` is read for its `Module(...)`;
  `admin-shared` gives the widget zone list. Build on a large monorepo: about 0.7 s, 1,900 entries, 50 MB heap.
- Compiled code is read as text: `lex.js` blanks comments (JSDoc in the framework is full of example calls) and finds
  strings; `extract.js` then matches calls (`createWorkflow`, `createStep`, `createHook`, `emitEventStep`, `.emit`,
  `Module`, `defineLink`, ...) in both source and compiled forms (`(0, mod_1.createWorkflow)(`).
- Event constants: objects of string literals, enums (source and compiled), and `buildEventNamesFromEntityName`
  rebuilt by rule (`<module>.<kebab entity>.<action>`, checked against the real values). Only objects whose name ends
  in `Events` are events.
- Source maps (`sourcemap.js`): a compiled place is mapped to the TypeScript original only when that file exists on
  disk, else the `.js` is used. The mapping happens when an answer or the items file is made, not in the index.
- Routes: URL from the folder path under `src/api` (or `dist/api` for the framework); string matching by segments,
  literal beats parameter; template `${}` is a wildcard segment; a `matcher` becomes a regex over route URLs.
- References/hover/definition never read files per request; the index updates in place per file (`update`), from
  the editor's text 600 ms after typing stops, and from disk on save (`saved`, also told to the other servers through
  the `changed` file in the storage folder).
- Server speed rules (from tabhan-symfony / tabhan-oro): requests never wait more than 700 ms for a building index
  (proxy) and only when the cursor could be on a name (`plausible`); lines over `MAX_LINE` and files over 2 MB are
  skipped; the proxy forwards at once and joins ours when the upstream answers (`UP_WAIT` 2.5 s, `OURS_WAIT` 3 s,
  inside Mayoi's 5 s budget); the upstream is restarted once.
- **Packages** (`discover`): a package is indexed when its dependencies include `@medusajs/*`, `payload`/`@payloadcms/*`,
  `@puckeditor/*`/`@measured/puck` or `playwright-bdd`/`@cucumber/cucumber` (each recorded as a flag on the package),
  and so is every workspace package those depend on (constants imported from them). The facts of one file are
  gathered whatever the packages are: each kind of fact is gated by a cheap text test.
- **Payload** (`extract.js`, `payloadDefs`/`payloadUses`): a definition is a `slug:` property of an object that is
  typed (`: CollectionConfig =`, `satisfies`/`as`, return type of the function or arrow, a wrapper call around it), an
  item of `collections:`/`globals:` or the argument of a local function declared to return one (found with
  `container()` and `directProps()` of `lex.js`, which look at bracket structure only). Uses are `collection:`,
  `relationTo:`, the slug of `*Global*({ slug })` calls and REST strings (`payloadApi`: the segment after `/api`).
  A string is answered only when it is a defined slug and sits after one of those keys.
- **Puck**: components are the keys of a `components: {` object whose value has `render` (identifiers only in files
  that import Puck) and constants typed `ComponentConfig`; a block is an object with `type: "<Name>"` and a `props`
  key. `.json` is not handled because the server only receives the languages its manifest lists, and claiming `json`
  would take JSON from any JSON language server (`serverContrib` picks the first plugin).
- **Gherkin**: the server lists `gherkin` and the manifest declares the language for `.feature` (pinning the id that
  `languageOf` gives; Chroma has a Gherkin lexer). The proxy never forwards feature documents to the upstream (it
  does not know them): their notifications are swallowed and their requests answered by us alone (null/empty for what
  we do not answer). `steps.js` turns cucumber expressions into regexes (prefix check first), matching ignores the
  keyword and treats `<x>` of outlines as `"x"`, `1` or `x`. Feature files are read only under packages with a bdd
  dependency. The search type of steps is `testStep` ("Test steps"), because `step` is the workflow step.
- **Diagnostics** (`diagnostics.js`, from the index only): Mayoi keeps ONE list per server and file
  (`setDiagnosticList(owner, path, ...)`, the source label is that of the first item), so the proxy keeps the
  upstream's last `publishDiagnostics` per uri and publishes the merged list whenever either changes; messages start
  with `Medusa: `. Open project files only, 300 ms after the index changed. Setting `diagnostics` is handed to the
  server as `TABHAN_TS_DIAGNOSTICS=0` by the resolver. Guards against noise are listed in README Warnings; the
  event check skips framework-shaped names and, in a framework namespace, warns only on a near miss (edit distance 2).
- **Imports** (`lookupConst`): a constant is the file's own, else the one its import leads to (relative path, `#name` of package.json `imports`, or
  workspace package name, searching the target file or, for a barrel/package, the folder), else the first of that
  name (as before, except that a bare lower-case `resolve(name)` needs an own or imported constant).
- Several servers (one per language) share the storage folder: the lease file `writer` picks the one that writes
  `items.json`; each builds its own index.

## Conventions

- Naming: repo `mayoi-typescript`, plugin `tabhan-typescript`; every contribution id starts with `tabhan-typescript.`.
- Per-project data goes in `<root>/.mayoi/tabhan-typescript/` (setting `storagePath`), added once to the Git exclude file
  (`git rev-parse --git-path info/exclude`; worktree-safe). Never under `.mayoi/plugins/`.
- Branches: `main` holds releases only; day-to-day commits go to `develop`, which carries the next version with
  `-dev` (`0.1.0-dev`). Release: fast-forward `develop` into `main`, drop `-dev` in `plugin.json`, tag `vX.Y.Z`, push
  both branches and the tag. Mayoi has no "latest release": a plain `mayoi plugin install` takes the default
  branch's head.
- SSH folders must work: the server and helpers run on the folder's machine (`resolve` through `src/launch.sh`,
  which finds node where the editor's PATH lacks it), never `localResolve` for that. Strings in `command`, `args` and
  `initializationOptions` must not contain a dollar-brace sequence.
- Local folders (Windows has no sh): `localResolve: node src/local/typescript.cjs`, generated by the build script;
  commands run scripts through `plugin/node.mjs` (sh, else `node -e`). Not observed on a real Windows host.
- The resolver (~100 KB with the server) is passed as arguments of 24,000 characters that a one-line script joins
  (Linux allows 128 KiB per argument); `test/manifest.test.mjs` keeps each under 32 KB.
- Mayoi gives hover, definition and references 5 s, then cancels; it debounces edits 300 ms into one full-text
  `didChange`; it does not restart a server that ended. JS plugins run in moejs (10 s watchdog, 256 MiB): the
  commands never loop over large lists (the servers write `items.json` as ready pick items; `pickLarge`).
- Mayoi picks the FIRST enabled plugin whose server lists a language (`cmd/mayoi/lsp.go` `serverContrib`; the plugins
  come bundled first, then by name). The built-in `typescript-language-server` plugin claims the same three
  languages but is `"enabled": false` by default, so tabhan-typescript wins unless the user turned it on (README says to
  turn it off). Versions of tabhan-symfony before 0.4.0 and tabhan-oro before 0.2.0 also claim `javascript` and sort
  before this plugin: they take it from them.
- Commits: one imperative subject of 72 characters or fewer, detail in a short body; end with the
  `Co-Authored-By` line the session's instructions give.
- After changing anything under `src/` (the server, the resolver, `launch.sh`) or `plugin.json`, run
  `node scripts/build.mjs`; the tests fail when the generated files are stale.

## Workflow

- Read first: Mayoi's `docs/PLUGINS.md` and `docs/PLUGINS-DESIGN.md`, its built-in `typescript-language-server`
  plugin, and the sibling plugins mayoi-oro and mayoi-symfony.
- Do not fork or modify Mayoi (upstream `sorrycc/Mayoi`).
- Develop with `mayoi plugin dev` from the repo root where possible; check **Plugins → Show Plugin Log**.
- Test project: the user's private Medusa v2 pnpm monorepo on the dev host (never named here). Read it
  only; point `storagePath` at a scratch folder when running a server against it.

## Testing

- Run the tests with `TABHAN_PRIVATE_NAMES=<names of the test project> npm test`; the stdio tests of each phase-2 feature
  (`payload`, `puck`, `steps`, `diagnostics`, `consts`) run the server on its own and in front of
  typescript-language-server (`test/servers.mjs`).
- Automated: `npm test` (`node --test`): manifest and generated-file checks, unit tests of the lexer, extraction,
  index and route matching, the real server over stdio with a plain client against `test/fixtures/medusa` (a
  synthetic pnpm workspace with compiled framework files in `node_modules`, plus a Payload app, a Puck app, a
  playwright-bdd package with features and a shared constants package), on its own and, when
  typescript-language-server is installed, in front of it, plus the proxy with a fake upstream, the commands against a
  stand-in for Mayoi (`test/mayoi.mjs`) and the resolver.
- Manual: after pushing, give the user a numbered editor checklist with expected results; the user tests on the real
  project through Mayoi over SSH.
