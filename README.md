# tabhan-typescript

A [Mayoi](https://github.com/sorrycc/Mayoi) plugin for [Medusa](https://medusajs.com) v2 projects written in
TypeScript. It brings TypeScript and JavaScript language support through
[typescript-language-server](https://github.com/typescript-language-server/typescript-language-server) and adds
navigation between the names Medusa works with: events, workflow hooks, workflows and steps, API routes, container
keys and admin widget zones. In a project that also uses Payload CMS, the Puck editor or playwright-bdd, it follows
their names too: Payload collections and globals, Puck components and blocks, and Gherkin steps. A few warnings point
out names that cannot be right.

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

Do not install it together with tabhan-symfony, tabhan-oro or tabhan-php either: tabhan-symfony and tabhan-oro
bring a server for JavaScript files too, and plugins of the same kind are ordered by name, so tabhan-typescript would
take JavaScript from them.

## Prerequisites

- **Required**, the language server for TypeScript and JavaScript files:
  `npm install -g typescript-language-server typescript@5`

  `typescript@5`: TypeScript 7 no longer ships the `tsserver.js` that typescript-language-server runs. A project
  with its own TypeScript 5 or 6 in `node_modules` uses that one.
- Node.js on the machine that holds the folder (on the SSH host for SSH folders). The plugin finds it even where the
  editor's `PATH` lacks nvm, volta, fnm or asdf.

When a file is opened in a Medusa project and typescript-language-server is missing, the plugin offers to install
it (**Install Missing Language Servers** does it on demand). Without it, the Medusa names below still work, and
everything else (types, completion, diagnostics) is missing; **Plugins → Show Plugin Log** says so.

## Shortcuts

| Command | Windows / Linux | macOS |
| --- | --- | --- |
| **Go to Project Definition** | Ctrl+; | ⌘; |
| **Rebuild Index** | Ctrl+Shift+; | ⌘⇧; |

**Install Missing Language Servers** has no shortcut; find it in the command palette. A shortcut only binds while no
Mayoi command has the key.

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

- In a `.feature` file, on a step line: **Go to Definition** opens the matching step definition(s), hover shows them.
  Placeholders of a scenario outline (`<name>`) match as values. A keyword (`Given`, `And`, ...) does not have to match
  the definition's.
- On the string or regular expression of a definition: **Find References** and hover list the feature lines that use it.
- **Find References** on a feature line lists the lines that share its definition.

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
  file, a workspace package, a renamed or namespace import); other imports are not.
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
  neither `*.steps.ts` nor under a `steps/` folder, is not found; custom parameter types match any text. Features
  that are not under a package with `playwright-bdd` or `@cucumber/cucumber` are not read.
- **Warnings** are limited on purpose (see Warnings); a missing warning is not proof that the name is right. Changing
  the `diagnostics` setting takes effect when the language server restarts.
- Mayoi runs one server per language, so a project with `.ts`, `.js` and `.tsx` files starts up to three servers,
  each building its own index (about a second on a large monorepo).
- Windows local folders use `localResolve`, which is written for them but has not been tried on a real Windows host.

## Settings

Set these under `plugins.tabhan-typescript` in settings.json, or on the Plugins page of the settings window.

| Setting | Default | What it does |
| --- | --- | --- |
| `path` | `typescript-language-server` | The typescript-language-server program, by name or path. When it is not found, only Medusa names open |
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
