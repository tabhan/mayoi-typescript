# tabhan-typescript

A [Mayoi](https://github.com/sorrycc/Mayoi) plugin that owns **TypeScript, JavaScript, React and Gherkin** files.
Mayoi runs one language server per language (the first enabled plugin that lists it) and plugins cannot be enabled
per folder, so one plugin has to serve all of them. This one brings language support through
[typescript-language-server](https://github.com/typescript-language-server/typescript-language-server) and turns
framework packs on per folder, by what it finds there:

- **Every folder**: module names (`import ... from 'x'`, `require('x')`, AMD `define([...])`) open their files, and a
  name an import gave opens its declaration in the module (see "Modules and imported names").
- **Medusa v2** (a package that depends on `@medusajs/*`): events, workflow hooks, workflows and steps, API routes,
  container keys and admin widget zones; with Payload CMS or the Puck editor, collections, globals, components and
  blocks. A few warnings point out names that cannot be right.
- **playwright-bdd** (`playwright-bdd` or `@cucumber/cucumber` in a package, or an `e2e` folder as in Oro and
  Symfony bundles): Gherkin steps and `.feature` files.
- **Symfony and Oro frontend** (a `composer.json` in the folder): `routing.generate('route')`, `__('translation.key')`
  and Oro's module names (bundle folders, `jsmodules.yml` aliases), from files that tabhan-oro or tabhan-symfony
  write (see "Symfony and Oro").

Everything is read from files: the plugin never runs `medusa`, your project's code or its `node_modules`, so it
works in local folders and in SSH folders alike.

## Install

```sh
mayoi plugin install tabhan/mayoi-typescript
```

Then open a Medusa project. The plugin finds the packages that depend on `@medusajs/*`, `payload` or `@payloadcms/*`,
`@puckeditor/*` or `@measured/puck`, `playwright-bdd` or `@cucumber/cucumber` (in a pnpm or npm workspace: every such
package, and the workspace packages they depend on, where their constants live) and indexes their `src/` folder (and
the `.feature` files of a package with playwright-bdd), plus the framework's own code in `node_modules/@medusajs/*`.

**Turn off Mayoi's built-in TypeScript plugin.** Mayoi runs one language server per language and uses the first
enabled plugin that lists the language; built-in plugins come first. The built-in `typescript-language-server`
plugin is off by default (`"enabled": false` in its manifest). If you turned it on, turn it off under **Plugins** or
set `plugins.typescript-language-server.enabled` to `false` in settings.json, otherwise this plugin's server never
starts for TypeScript, JavaScript and React files. This plugin starts typescript-language-server itself, so
nothing is lost.

Gherkin `.feature` files are served by this plugin's server too (it declares the `gherkin` language for them).

**Coming from tabhan-medusa?** This plugin replaces it (the same repository, renamed). Remove tabhan-medusa first
(`mayoi plugin remove tabhan-medusa`), then install this one. Its settings and storage folder (`.mayoi/tabhan-medusa`)
are not read; the settings are `plugins.tabhan-typescript.*` now.

**Together with tabhan-php, tabhan-symfony and tabhan-oro**: install them side by side, from tabhan-symfony 0.4.0 and
tabhan-oro 0.2.0 on, the versions that no longer serve JavaScript (they write `js.json` for this plugin). Older
versions of those two also list `javascript`, and since plugins are ordered by name, tabhan-oro or tabhan-symfony
would take JavaScript from this plugin.

## Keys shared with the Oro and Symfony plugins

Mayoi gives a key that several plugins bind to one of them, so each command hands itself to the plugin the open folder
is for: in an Oro or Symfony project **Ctrl+;** / **⌘;** opens the Oro plugin's search, elsewhere this one's.
**Ctrl+Alt+;** / **⌘⌥;** always opens this plugin's. **Rebuild Index** rebuilds in every plugin the folder is for.

## Turning it on or off for a folder

By default (`automatic`) the plugin decides by itself and needs no file: it starts for a folder with a `package.json`,
for a TypeScript, JavaScript or `.feature` file, or for one of its commands. To override that for one folder, put this
in its `.mayoi/settings.json` (`"on"` or `"off"`):

```json
{ "plugins": { "tabhan-typescript": { "active": "off" } } }
```

A command that is not for the folder only says why. A project may be in a subfolder (two deep at most). Off means no language server, nothing asked or stored, and the commands say why. The commands follow a change at once;
restart the language servers (**Plugins → Show Language Servers**) or reopen the folder for them to follow it. The
plugin reads this file itself, in SSH folders too.

## Prerequisites

- **Required**, the language server for TypeScript and JavaScript files:
  `npm install -g typescript-language-server typescript@5`

  `typescript@5`: TypeScript 7 no longer ships the `tsserver.js` that typescript-language-server runs. A project
  with its own TypeScript 5 or 6 in `node_modules` uses that one.
- Node.js on the machine that holds the folder (on the SSH host for SSH folders). The plugin finds it even where the
  editor's `PATH` lacks nvm, volta, fnm or asdf.

When a file is opened in a project with a `package.json` or `composer.json` and typescript-language-server is missing, the plugin offers to install
it (**Install Missing Language Servers** does it on demand). Without it, the names below still work, and
everything else (types, completion, diagnostics) is missing; **Plugins → Show Plugin Log** says so.

## Shortcuts

| Command | Windows / Linux | macOS |
| --- | --- | --- |
| **Go to Project Definition** | Ctrl+; (else Ctrl+Alt+;) | ⌘; (else ⌘⌥;) |
| **Rebuild Index** | Ctrl+Shift+; (else Ctrl+Alt+Shift+;) | ⌘⇧; (else ⌘⌥⇧;) |

**Install Missing Language Servers** has no shortcut; find it in the command palette.

Mayoi gives a plugin's shortcut only to keys that no Mayoi command and no keybindings.json entry has, and where two
plugins want the same key, the first enabled plugin by name keeps it; the other's shortcut is skipped silently (it
shows on the Plugins page, where **Use Plugin's Shortcut** writes it to keybindings.json). tabhan-oro also binds Ctrl+;
and Ctrl+Shift+; and tabhan-symfony Ctrl+Shift+;, and both sort before `tabhan-typescript`, so beside them this
plugin's commands take the second key of each row.

## What you can click

**Go to Definition** (F12 or Ctrl/⌘-click), **hover** and **Find References** work on the names below, in
TypeScript, JavaScript and React files. Where the plugin has nothing to say, typescript-language-server answers as
usual; hover and references are added to its answers.

### Events

| Under the cursor | Go to Definition | References | Hover |
| --- | --- | --- | --- |
| An event name: `"brand.created"` in `eventName:`, `emit({name})`, `config.event` (one or an array), or any string that is a known event | The constant that declares it, then the emitters | Subscribers and emitters | Counts and the files |
| `BrandEvents.CREATED`, `ProductEvents.PRODUCT_CREATED`, `ProductWorkflowEvents.CREATED` | As above | As above | As above |

Emitters are `emitEventStep({ eventName })` and `eventBus.emit(...)`; subscribers are the `config.event` of files in
`subscribers/` and `eventBus.subscribe(...)`. The framework's `*Events` constants are read from
`@medusajs/utils` and `@medusajs/core-flows`, including those it builds from entity names
(`ProductEvents.PRODUCT_VARIANT_UPDATED` is `product.product-variant.updated`).

### Workflow hooks, workflows and steps

- On `someWorkflow.hooks.hookName(...)`, **Go to Definition** opens the `createHook("hookName", ...)` in the
  workflow's definition (the framework's workflows too); **Find References** on that name, or on the string of the
  `createHook`, lists every handler. Hover names the workflow and counts the handlers.
- On a workflow or step id (the `"create-brand"` of `createWorkflow("create-brand", ...)` or `createStep(...)`, also
  as `createWorkflow({ name })`), **Go to Definition** opens its definition from any string that is that id, for
  example `engine.run("create-brand")`; **Find References** lists the strings that use it. Ids kept in a constant
  work too. Imports of a workflow or step are left to typescript-language-server.

### API routes

Routes are the files `src/api/**/route.ts` (`[param]` folders are parameters, `(group)` folders are left out of the
URL) with their exported `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD` and `OPTIONS`, and the framework's own
(`@medusajs/medusa/dist/api`).

- A URL string, `"/store/custom/123"` or `` `/admin/products/${id}` `` (also after a base such as `${baseUrl}`; the
  query is ignored), opens its route file at the method. The route with the most literal segments wins.
- A `matcher` string in `middlewares.ts` (`"/store/custom*"`) lists the route files it covers.
- Hover on the name of an exported method in a `route.ts` lists the URL and its methods; **Find References** there
  lists the URL strings and matchers that reach it.

### Container keys

On `container.resolve("brand")`, `req.scope.resolve(...)`, `Modules.PRODUCT` and
`ContainerRegistrationKeys.QUERY` (or a string that is one of those keys): **Go to Definition** opens the
`Module("brand", { service })` of a custom module (`src/modules/*/index.ts`, the name may be a constant), a core
module's definition in `node_modules/@medusajs/<module>`, a key registered with `container.register("name", ...)`,
or the constant of the key. Hover names the service; **Find References** lists where the key is resolved.

### Admin widget zones

On a `zone: "product.details.after"` (a string, or each string of an array) in a widget: hover describes where the
zone is on the admin page; **Go to Definition** opens its place in the list of zones in `@medusajs/admin-shared`
(where the dashboard itself injects a zone is not something that can be found reliably, so it does not); **Find
References** lists every widget of the project that uses the zone.

### Container keys kept in constants

`container.resolve(FOO_MODULE)`, `Module(FOO_MODULE, ...)` and `resolve(keys.FOO_MODULE)` work when the constant is an
exported string (`export const FOO_MODULE = "foo"`), also one imported from another file, another workspace package or
under another name (`import { FOO_MODULE as FOO }`). On the constant in `resolve(...)`, **Go to Definition** opens the
module (or the other place that defines the key) first and the constant second. A bare lower-case name in
`resolve(name)` counts only when it is a constant of that file or one it imports (a function parameter of the same
name as some constant elsewhere is not a key).

### Payload collections and globals

Collections and globals are the objects typed `CollectionConfig` or `GlobalConfig` (a typed constant, a function that
returns one, `as` or `satisfies`, a wrapper such as `const c: CollectionConfig = withHint({ ... })`), the items of
`collections: [...]` and `globals: [...]`, and an object given to a local function declared to return one. The `slug`
may be a constant, also an imported one.

| Under the cursor | Go to Definition | References | Hover |
| --- | --- | --- | --- |
| A slug string in `collection: "x"`, `relationTo: "x"` or `relationTo: ["x", "y"]`, `slug: "x"` (a collection's own, `findGlobal({ slug })`), `collections: [...]` | The `slug:` of the collection | Every such string, and REST URLs | File, number of fields, uses |
| A REST URL string, `"/api/x"`, `` `${base}/api/x/${id}` ``, `"/api/globals/x"` | As above (not a Medusa route) | As above | As above |

Only slugs that a definition declares are answered, so ordinary strings stay with typescript-language-server.

### Puck components and blocks

Components are the keys of `components: { Hero: { render, ... } }` (also an entry that is a variable, in a file that
imports Puck) and constants typed `ComponentConfig` with a `render`. A block is an object with `type: "Hero"` and
`props` next to it, as in page data, seeds and tests; the names in a category's `components: ["Hero", ...]` count too.
On a block's `type` or a category's name, **Go to Definition** opens the component (every definition, e.g. the editor
and the server config); on the component's key, **Find References** lists the blocks. Hover counts both. Seed data in
`.json` files is not read (see Limitations).

### Test steps (playwright-bdd)

Steps are the `Given`, `When`, `Then` and `Step` calls in `*.steps.ts` files and in `steps/` folders: a string (a
cucumber expression: `{word}`, `{int}`, `{float}`, `{string}`, `{}`, `(optional)`, `a/b`) or a regular expression. The
`.feature` files of a package that depends on `playwright-bdd` are indexed wherever they are in the package.

In Oro and Symfony projects the files need no such package: every `.feature` file and steps file below an `e2e`
folder is indexed (`src/**/Tests/E2e/{Features,Steps}`, a bundle's `Resources/e2e` with its `support/steps`, `e2e/`,
`tests/e2e/`), and so is what the globs of the playwright config's `defineBddConfig({ features, steps })` name when
they are plain strings (also inside a helper call such as `fromRoot('src/**/*.feature')`). Never below `node_modules`,
`vendor`, `var`, `public/bundles` or a hidden folder such as `.claude/`; Behat's `Tests/Behat` features are left out.

- In a `.feature` file, on a step line: **Go to Definition** opens the matching step definition(s), hover shows them.
  Placeholders of a scenario outline (`<name>`) match as values. A keyword (`Given`, `And`, ...) does not have to match
  the definition's.
- On the string or regular expression of a definition: **Find References** and hover list the feature lines that use it.
- **Find References** on a feature line lists the lines that share its definition.

### Modules and imported names

In every folder, with or without typescript-language-server:

- A **module name** opens the module's file with **Go to Definition**, and **hover** shows the file. Module names are
  the strings of `import ... from 'x'`, `import 'x'`, `export ... from 'x'`, `import('x')`, `require('x')` and the
  dependency lists of AMD `define([...])` and `require([...])`. Relative names resolve from the file (`./x.js` also
  finds `x.ts`); other names are looked up in `node_modules` from the file's folder up to the project. A loader prefix
  (`text!./x.html`) is ignored. When typescript-language-server has its own answer for such a name, its answer is used.
- A **name an import gave** opens that module: Go to Definition on `settings` in `settings.getRate()` opens the
  module's file at the declaration behind its export (`export default settings;` is followed to `const settings = {`);
  on a named import it opens the `export` of that name; on a member (`getRate`) it opens the line that defines it: a
  property or method of the exported object or class, also inside `Base.extend({...})`, or `X.prototype.name =`.
  One level only. typescript-language-server's answer is kept whenever it leaves the file; the plugin steps in when
  the answer is empty or stops at the import line, which is what happens for names only a bundler resolves. Hover
  shows the line, when the language server has nothing to say.

### Symfony and Oro

In a folder with a `composer.json`, JavaScript and TypeScript files get these, read from files that
**tabhan-oro 0.2.0** (else **tabhan-symfony 0.4.0**) write to their storage folder (`.mayoi/tabhan-oro/`, else
`.mayoi/tabhan-symfony/`). Install that plugin as well and open a PHP file once so that its index writes them;
the files are read at most once a second and again when they change. Nothing of PHP is read here.

- `routing.generate('route_name')` (also `Routing.generate`): **Go to Definition** opens the route's declaration,
  hover shows its path, methods and controller (`routes.json`).
- `__('translation.key')` and `_.__('translation.key')`: **Go to Definition** opens the key in the translation files,
  English first, and hover lists the texts. Only the translation domains Oro exposes to JavaScript
  (`jsmessages`, `validators`, ... from `js.json`) count; a key none of them has falls back to every domain (`translations.json`).
- **Find References** on the route or key string of those calls lists the definition (the route's declaration, the
  key in the translation files) and every `routing.generate('x')`, `__('x')` and `_.__('x')` in the JavaScript and
  TypeScript files under the bundles' `Resources/public` folders and `assets/` (read once when the index builds, kept
  up to date as you edit and save; `vendor/` and `node_modules` are not read). Uses in PHP, YAML and Twig are not
  visible here: run Find References on the route or key in that file (tabhan-oro) and it lists every use, JavaScript
  included.
- **Oro module names** (`oroui/js/app`, `acme-slider`, `tpl-loader!acmetheme/templates/x.html`) resolve as Oro's
  webpack config does: aliases of `jsmodules.yml` (exact and prefix), then the bundle's `Resources/public` folder,
  then `public/bundles`, then `node_modules` (`js.json`). Without `js.json` (tabhan-oro older than 0.2.0, or no index
  yet) these names follow Node's rules only and most of them are not found.

### Warnings

The plugin warns (as warnings, shown with the other diagnostics, prefixed `Medusa:`) in open files about:

- a subscriber `event` that no constant declares and nothing emits (names shaped like the framework's own
  `<module>.<entity>.<action>` are left alone; in a framework namespace such as `product.` only a near miss of a known
  event is warned about, with a "did you mean");
- a widget `zone` that is not in the admin's list of zones;
- `someWorkflow.hooks.name(...)` when that workflow (found by the variable name, which the file imports) has hooks and
  none of that name;
- a URL string under `/store/` or `/admin/` that matches no route, only as the first argument of `fetch`, `get`,
  `post`, ... or as a `matcher` in a package that depends on Medusa.

When the index cannot be sure (a name from a variable, a workflow under an alias, no framework routes installed) there
is no warning. The `diagnostics` setting turns them off. They are added to typescript-language-server's own
diagnostics of the same file.

### Go to Project Definition

The command opens a box of types (with counts), then a search box over what the index holds of that type:
workflows, steps, workflow hooks, events, API routes, modules and container keys, admin widget zones, subscribers,
links (`defineLink`), scheduled jobs, Payload collections, Payload globals, Puck blocks and test steps. Framework entries open the original TypeScript when the package ships its
source and a source map points to it, and the compiled `.js` otherwise.

### Rebuild Index

The language servers build the index when they start and keep it up to date as you edit and save. **Rebuild Index**
reads everything again, for changes made outside the editor (a branch switch, a `pnpm install`). With no language
server running, the command builds the index itself and says so in the plugin log.

## Limitations

- **Read from files only.** Names built at runtime (a computed event name, a workflow id taken from a variable that
  is not a constant in the source) are not found. A constant is followed through imports (a
  file, a `#name` of package.json `imports`, a workspace package, a renamed or namespace import); other imports are
  not.
- **Hooks are matched by the variable name** of the workflow (`createBrandWorkflow.hooks.x`); a workflow imported
  under another name is matched by the hook name alone.
- **Packages in `node_modules` other than `@medusajs/*`** (Medusa plugins, `.medusa/server` builds) are not indexed.
  Neither are the `matcher` entries of the framework's own `middlewares`.
- **Events the framework emits inside module services** have no emitter to show; Go to Definition goes to the
  constant. **Container keys** registered with `container.register({ ... })` (the object form) and module keys
  renamed in `medusa-config` are not seen.
- **Original TypeScript of framework code** opens only when the package ships it; Medusa's npm packages usually do
  not, so definitions there open the compiled `.js`.
- **Regular-expression matchers** in `middlewares.ts` and catch-all routes (`[...slug]`) are not matched as routes.
- Links and scheduled jobs appear in **Go to Project Definition** only; the cursor does not act on them.
- **Payload**: only configs written in source are seen: a collection whose slug comes from a parameter or is built
  at runtime, or a config object that no type, array or local factory marks, is not. Fields are counted, not listed.
  Admin URLs of Payload (`/admin/collections/x`) are not followed.
- **Puck**: a component registered under another name than its key, or by spreading or `Object.fromEntries`, is
  found by the key it has in the source. Blocks in **`.json` files** (seed data) are not found: Mayoi sends a server
  only the languages it lists, and this plugin does not claim `json`, which would take JSON files away from a JSON
  language server.
- **Steps**: a step defined through a helper that is not named `Given`, `When`, `Then` or `Step`, or in a file that is
  neither `*.steps.ts`, under a `steps/` folder nor matched by the config's globs, is not found; custom parameter
  types match any text. Features outside a package with `playwright-bdd` or `@cucumber/cucumber`, an `e2e` folder and
  the config's globs are not read; globs built at runtime in the config are not seen.
- **Symfony and Oro names** depend on the files of tabhan-oro or tabhan-symfony; a name they do not list is not found.
  Find References on a route or translation key lists the definition and the JavaScript uses only (those in
  `Resources/public` and `assets/`, not `vendor/`); for the PHP, YAML and Twig uses, use Find References in such a
  file (tabhan-oro), which lists every use including JavaScript.
  Module names that a bundler resolves in ways other than Oro's webpack config (TypeScript `paths`, `exports` maps)
  are left to typescript-language-server.
- **Warnings** are limited on purpose (see Warnings); a missing warning is not proof that the name is right. Changing
  the `diagnostics` setting takes effect when the language server restarts.
- Mayoi runs one server per language, so a project with `.ts`, `.js` and `.tsx` files starts up to three servers,
  each building its own index (about a second on a large monorepo; the search for `e2e` folders walks the project
  once, about 0.2 s more).
- Windows local folders use `localResolve`, which is written for them but has not been tried on a real Windows host.

## Settings

Set these under `plugins.tabhan-typescript` in settings.json, or on the Plugins page of the settings window.

| Setting | Default | What it does |
| --- | --- | --- |
| `path` | `typescript-language-server` | The typescript-language-server program, by name or path. When it is not found, only the plugin's own names open |
| `args` | `["--stdio"]` | Its arguments |
| `tsserverPath` | empty | The `tsserver.js` of a TypeScript 5 or 6, when the project has none in `node_modules` and none is installed next to typescript-language-server |
| `storagePath` | `.mayoi/tabhan-typescript` | Where the index files and the server's script go, relative to the project |
| `autoExcludeCache` | `true` | Add the storage folder to `.git/info/exclude`, so Git ignores it |
| `diagnostics` | `true` | The warnings listed under Warnings. Applies when the language server starts |

## Development

```sh
node scripts/build.mjs   # embeds the server into plugin.json, plugin/launch.mjs and src/local
npm test                 # node --test: manifest, resolvers, servers over stdio against a synthetic project
mayoi plugin dev         # from the repo root, to try it in Mayoi
```

`src/server/*.js` is the language server (bundled and compressed into `plugin.json` by the build script, which the
tests check); `plugin/*` are the commands. Plugin errors are under **Plugins → Show Plugin Log**.
