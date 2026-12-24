import {
  accessibility,
  forbiddenElements,
  languageRules,
  reducedMotion,
  terminalEscapeHatches,
  textRoles,
  themeColours,
} from "./rule-fixtures-front-habits.mts";
import {
  AGENT_QUERIES,
  component,
  NEIGHBOUR,
  NEIGHBOUR_ENTRY,
  SLICE,
  UI_BUTTON,
  type FrontApp,
  type FrontFamily,
} from "./rule-fixtures-front-kit.mts";
import {
  arbitraryValues,
  conditionalVariants,
  designSystemBypass,
  handMadeSurfaces,
  inlineStyles,
  presentationComponents,
  restyle,
  restyleContracts,
  sharedStyle,
  staticClasses,
  stylesheets,
  unknownClasses,
} from "./rule-fixtures-front-styling.mts";
import { arrayMisuses, type Sample } from "./rule-fixtures-kit.mts";

export function frontScaffold(app: FrontApp): Sample[] {
  return [
    {
      guards: "the neighbour slice has an entry point to import",
      path: `${app.scope}/features/${NEIGHBOUR}/${NEIGHBOUR_ENTRY}.tsx`,
      source: `export function LintFixtureNeighbourContainer() {\n  return null;\n}\n`,
      fires: [],
      silent: [],
    },
    {
      guards: "the design system has a button for feature samples to render",
      path: `${app.scope}/components/ui/lint-fixture-button.tsx`,
      source: `import type { ComponentProps } from "react";\n\nexport function LintFixtureButton(props: ComponentProps<"button">) {\n  return <button type="button" {...props} />;\n}\n`,
      fires: [],
      silent: [],
    },
    {
      guards: "a shared query file exists for root components to reach into",
      path: `${app.scope}/api/${AGENT_QUERIES}.ts`,
      source: `export function useLintFixtureCurrentAgent() {\n  return undefined;\n}\n`,
      fires: [],
      silent: [],
    },
  ];
}

function sliceIsolation(slice: string, site: string): Sample[] {
  const neighbourEntry = `~/features/${NEIGHBOUR}/${NEIGHBOUR_ENTRY}`;
  return [
    {
      guards:
        "a feature slice renders another slice's container, so the two slices can no longer change apart",
      path: `${slice}/lint-fixture-boundary.container.tsx`,
      source: component(
        "LintFixtureBoundaryContainer",
        "  return <LintFixtureNeighbourContainer />;",
        `import { LintFixtureNeighbourContainer } from "${neighbourEntry}";\n`,
      ),
      fires: ["boundaries/dependencies"],
      silent: [],
    },
    {
      guards:
        "shared lib code depends on a feature slice, so a layer pattern that stopped matching would go unseen",
      path: `${site}/lib/lint-fixture-layer-boundary.ts`,
      source: `export { LintFixtureNeighbourContainer as LintFixtureWorktreePanel } from "${neighbourEntry}";\n`,
      fires: ["boundaries/dependencies"],
      silent: [],
    },
    {
      guards: "a module sits in a folder of src that no layer claims",
      path: `${site}/lint-fixture/lint-fixture-orphan.ts`,
      source: `export const lintFixtureOrphanFlow = "orphan-flow";\n`,
      fires: ["boundaries/no-unknown-files"],
      silent: [],
    },
    {
      guards:
        "shared lib code inlines a slice stylesheet through Vite's ?inline import",
      path: `${site}/lib/lint-fixture-css-boundary.ts`,
      source: `import lintFixtureSessionSheet from "~/features/${SLICE}/components/lint-fixture-styles.css?inline";\n\nexport const lintFixtureSessionCss = lintFixtureSessionSheet;\n`,
      fires: ["boundaries/dependencies"],
      silent: [],
    },
    {
      guards:
        "a slice component imports the theme stylesheet, which only a slice stylesheet may read",
      path: `${slice}/components/lint-fixture-theme-import.tsx`,
      source: `import "~/index.css";\n\nexport function LintFixtureThemeBadge() {\n  return null;\n}\n`,
      fires: ["boundaries/dependencies"],
      silent: [],
    },
    {
      guards:
        "a slice talks to the raw oRPC client instead of a query or mutation hook",
      path: `${slice}/lib/lint-fixture-module-ban.ts`,
      source: `import { createORPCClient } from "@orpc/client";\n\nexport const lintFixtureTaskClient = createORPCClient;\n`,
      fires: ["boundaries/dependencies"],
      silent: [],
    },
    {
      guards:
        "a slice reaches a scoped Radix package that only components/ui may use",
      path: `${slice}/lib/lint-fixture-module-wildcard.ts`,
      source: `import LintFixtureAgentDialog from "@radix-ui/react-dialog";\n\nexport const lintFixtureAgentDialog = LintFixtureAgentDialog;\n`,
      fires: ["boundaries/dependencies"],
      silent: [],
    },
  ];
}

function unifiedRadix(slice: string): Sample[] {
  return [
    {
      guards:
        "a slice imports a primitive from the unified radix-ui package, which the scoped wildcard misses",
      path: `${slice}/lib/lint-fixture-radix-package.ts`,
      source: `import { Slot } from "radix-ui";\n\nexport const lintFixtureArtefactSlot = Slot;\n`,
      fires: ["boundaries/dependencies"],
      silent: [],
    },
  ];
}

function fileNaming(slice: string, site: string): Sample[] {
  return [
    {
      guards: "a hook file lives outside hooks/",
      path: `${slice}/lib/use-lint-fixture-hook.tsx`,
      source: `export function useLintFixtureAgentBadge() {\n  return <span />;\n}\n`,
      fires: ["check-file/folder-match-with-fex"],
      silent: [],
    },
    {
      guards: "a hook file outside features/ lives outside hooks/",
      path: `${site}/lib/use-lint-fixture-shared-hook.ts`,
      source: `export function useLintFixtureWorktreeCount() {\n  return 0;\n}\n`,
      fires: ["check-file/folder-match-with-fex"],
      silent: [],
    },
    {
      guards: "a hook file in the shared hooks/ folder",
      path: `${site}/hooks/use-lint-fixture-shared-hook.ts`,
      source: `export function useLintFixtureFlowCount() {\n  return 0;\n}\n`,
      silent: ["check-file/folder-match-with-fex"],
      fires: [],
    },
    {
      guards: "a front-end file borrows the backend .mapper.ts suffix",
      path: `${slice}/lib/lint-fixture-shape.mapper.ts`,
      source: `export const lintFixtureTaskShape = { id: "task-1" };\n`,
      fires: ["check-file/filename-blocklist"],
      silent: [],
    },
  ];
}

function importBans(site: string): Sample[] {
  return [
    {
      guards:
        "a root component of components/ imports lodash, which the React config bans",
      path: `${site}/components/lint-fixture-presentation-front-ban.tsx`,
      source: `import lintFixtureGroupBy from "lodash";\n\nexport const lintFixtureGroupSessions = lintFixtureGroupBy;\n`,
      fires: ["eslint/no-restricted-imports"],
      silent: [],
    },
    {
      guards:
        "a root component of components/ climbs to a parent folder, which the React config bans",
      path: `${site}/components/lint-fixture-presentation-parent-import.tsx`,
      source: `import { lintFixtureFormatDuration } from "../lib/lint-fixture-duration";\n\nexport const lintFixtureFlowDuration = lintFixtureFormatDuration;\n`,
      fires: ["eslint/no-restricted-imports"],
      silent: [],
    },
  ];
}

function sdkIndexImports(site: string): Sample[] {
  return [
    {
      guards:
        "a value comes from the index of the SDK, which loads every contract",
      path: `${site}/lib/lint-fixture-sdk-index.ts`,
      source: `import { themeSchema } from "@repo/sdk";\n\nexport const lintFixtureTheme = themeSchema;\n`,
      fires: ["eslint/no-restricted-imports"],
      silent: [],
    },
    {
      guards: "a type comes from the index of the SDK",
      path: `${site}/lib/lint-fixture-sdk-index-type.ts`,
      source: `import type { Theme } from "@repo/sdk";\n\nexport type LintFixtureTheme = Theme;\n`,
      fires: [],
      silent: ["eslint/no-restricted-imports"],
    },
    {
      guards: "a value comes from a subpath of the SDK",
      path: `${site}/lib/lint-fixture-sdk-subpath.ts`,
      source: `import { themeSchema } from "@repo/sdk/preference";\n\nexport const lintFixtureTheme = themeSchema;\n`,
      fires: [],
      silent: ["eslint/no-restricted-imports"],
    },
    {
      guards: "an import of inline types alone still loads the SDK's index",
      path: `${site}/lib/lint-fixture-sdk-inline-type.ts`,
      source: `import { type Theme } from "@repo/sdk";\n\nexport type LintFixtureTheme = Theme;\n`,
      fires: ["typescript/no-import-type-side-effects"],
      silent: [],
    },
  ];
}

function backendBans(site: string): Sample[] {
  const imports: Array<[string, string]> = [
    [
      `import { CoreModule } from "@repo/core";`,
      "export const lintFixtureSessionModule = CoreModule;",
    ],
    [
      `import type { LintFixtureTask } from "@repo/core/modules/tasks";`,
      "export type LintFixtureTaskRow = LintFixtureTask;",
    ],
    [`export { migrate as lintFixtureMigrate } from "@repo/db";`, ""],
    ["", `export const lintFixtureLoadHost = () => import("@repo/host");`],
  ];
  return imports.map(([head, body], index) => ({
    guards: `the front imports a backend package instead of @repo/sdk (case ${index})`,
    path: `${site}/lib/lint-fixture-backend-import-${index}.ts`,
    source: `${[head, body].filter(Boolean).join("\n\n")}\n`,
    fires: ["eslint/no-restricted-imports"],
    silent: [],
  }));
}

function dataAccess(slice: string): Sample[] {
  return [
    {
      guards: "a component calls TanStack's query hook itself",
      path: `${slice}/components/lint-fixture-query.tsx`,
      source: `import { useQuery } from "@tanstack/react-query";\n\nexport function LintFixtureTaskCount() {\n  const { data } = useQuery({ queryKey: ["tasks"], queryFn: () => 0 });\n  return <span>{data}</span>;\n}\n`,
      fires: ["verdikt-data/no-direct-query-hooks"],
      silent: [],
    },
    {
      guards: "a component calls fetch itself",
      path: `${slice}/components/lint-fixture-fetch.tsx`,
      source: `${UI_BUTTON}\nexport function LintFixtureArchiveSession() {\n  return <Button onClick={() => void fetch("/sessions/archive")} />;\n}\n`,
      fires: ["verdikt-data/no-raw-fetch"],
      silent: [],
    },
    {
      guards: "a .queries.ts file exports something that is not a hook",
      path: `${slice}/api/lint-fixture-hooks.queries.ts`,
      source: `export function lintFixtureTaskKey(): string[] {\n  return ["tasks"];\n}\n`,
      fires: ["verdikt-data/queries-and-mutations-export-only-hooks"],
      silent: [],
    },
  ];
}

function reactHabits(slice: string): Sample[] {
  const store = `${slice}/stores/lint-fixture-store.ts`;
  return [
    {
      guards: "a length guard renders a stray zero",
      path: `${slice}/components/lint-fixture-leak.tsx`,
      source: `export function LintFixtureCommentList({ comments }: { comments: string[] }) {\n  return <div>{comments.length && <ul />}</div>;\n}\n`,
      fires: ["verdikt-react/no-leaked-conditional-rendering"],
      silent: [],
    },
    {
      guards: "a component memoises by hand under the React compiler",
      path: `${slice}/components/lint-fixture-memo.tsx`,
      source: `import { useMemo } from "react";\n\nexport function LintFixtureWorktreeCount({ worktrees }: { worktrees: string[] }) {\n  const count = useMemo(() => worktrees.length, [worktrees]);\n  return <span>{count}</span>;\n}\n`,
      fires: ["verdikt-react/no-manual-memoization"],
      silent: [],
    },
    {
      guards: "a part of the page loads through React.lazy",
      path: `${slice}/components/lint-fixture-lazy.tsx`,
      source: `import { lazy } from "react";\n\nexport const LintFixtureRowMenu = lazy(() => import("~/components/loading-indicator").then((module) => ({ default: module.LoadingIndicator })));\n`,
      fires: ["verdikt-react/no-react-lazy"],
      silent: [],
    },
    {
      guards: "a component renders a form value read through watch",
      path: `${slice}/components/lint-fixture-form-watch.tsx`,
      source: `export function LintFixtureTaskTitlePreview({ form }: { form: { watch: (field: string) => string } }) {\n  return <span>{form.watch("title")}</span>;\n}\n`,
      fires: ["verdikt-react/no-form-watch"],
      silent: [],
    },
    {
      guards: "a front helper takes three positional parameters",
      path: `${slice}/lib/lint-fixture-span.ts`,
      source: `export function lintFixtureSpan(from: number, to: number, step: number): number[] {\n  return [from, to, step];\n}\n`,
      fires: ["verdikt-style/max-params-outside-callbacks"],
      silent: [],
    },
    {
      guards:
        "a callback in the options of a library call keeps the library's signature",
      path: `${slice}/lib/lint-fixture-callbacks.ts`,
      source: `declare function useLintFixtureMutation(options: { onError: (error: Error, input: string, context: unknown) => void }): void;\n\nexport function useLintFixtureSave(): void {\n  useLintFixtureMutation({\n    onError(error, input, context) {\n      console.error(error, input, context);\n    },\n  });\n}\n`,
      fires: [],
      silent: ["verdikt-style/max-params-outside-callbacks"],
    },
    {
      guards: "a zustand store is exported raw",
      path: store,
      source: `import { create } from "zustand";\n\nexport const useLintFixtureWorktreeStore = create<{ branch: string }>(() => ({ branch: "main" }));\n`,
      fires: ["verdikt-zustand/no-exported-zustand-store"],
      silent: [],
    },
    {
      guards: "a component subscribes to a whole zustand store",
      path: `${slice}/components/lint-fixture-whole-store.tsx`,
      source: `import { useLintFixtureWorktreeStore } from "~/features/${SLICE}/stores/lint-fixture-store";\n\nexport function LintFixtureBranchName() {\n  const { branch } = useLintFixtureWorktreeStore();\n  return <span>{branch}</span>;\n}\n`,
      fires: ["verdikt-zustand/no-zustand-whole-store-select"],
      silent: [],
    },
  ];
}

function sliceLayout(slice: string, site: string): Sample[] {
  return [
    {
      guards: "a support file sits next to source",
      path: `${slice}/lib/lint-fixture-support.fixtures.ts`,
      source: `export const lintFixtureSampleTask = { id: "task-1" };\n`,
      fires: ["verdikt-front-layout/no-support-files"],
      silent: [],
    },
    {
      guards: "a plain module sits at the slice root",
      path: `${slice}/lint-fixture-feature-root.ts`,
      source: `export const lintFixtureRootFlow = "flow-1";\n`,
      fires: ["verdikt-front-layout/feature-root-holds-only-containers"],
      silent: [],
    },
    {
      guards: "a slice subfolder names no known role",
      path: `${slice}/lint-fixture/lint-fixture-folder.ts`,
      source: `export const lintFixtureLooseAgent = "agent-1";\n`,
      fires: ["verdikt-front-layout/feature-folder-names-a-role"],
      silent: [],
    },
    {
      guards: "a slice api/ folder holds a plain module",
      path: `${slice}/api/lint-fixture-api.ts`,
      source: `export const lintFixtureSessionEndpoint = "/sessions";\n`,
      fires: [
        "verdikt-front-layout/api-folder-holds-only-queries-and-mutations",
      ],
      silent: [],
    },
    {
      guards: "the shared api/ folder holds a plain module",
      path: `${site}/api/lint-fixture-shared-api.ts`,
      source: `export const lintFixtureArtefactEndpoint = "/artefacts";\n`,
      fires: [
        "verdikt-front-layout/api-folder-holds-only-queries-and-mutations",
      ],
      silent: [],
    },
    {
      guards: "a route imports a slice's internals instead of its container",
      path: `${site}/routes/lint-fixture-route.tsx`,
      source: `export { lintFixtureFormatAgent } from "~/features/${NEIGHBOUR}/lib/lint-fixture-agent-format";\n`,
      fires: [
        "verdikt-front-layout/routes-enter-features-through-their-container",
      ],
      silent: [],
    },
    {
      guards:
        "a spec sits under routes/, where the generator reads it as a route",
      path: `${site}/routes/lint-fixture-route.spec.tsx`,
      source: `export const lintFixtureRouteSpec = 1;\n`,
      fires: ["verdikt-front-layout/no-spec-in-routes"],
      silent: [],
    },
    {
      guards: "a container is mounted by no route",
      path: `${slice}/lint-fixture-unmounted.container.tsx`,
      source: component("LintFixtureUnmountedContainer", "  return null;"),
      fires: ["verdikt-front-layout/container-mounted-by-one-route"],
      silent: [],
    },
    {
      guards: "a container hides below the slice root",
      path: `${slice}/components/lint-fixture-nested.container.tsx`,
      source: component("LintFixtureNestedContainer", "  return null;"),
      fires: ["check-file/folder-match-with-fex"],
      silent: [],
    },
  ];
}

function generatedHookReads(app: FrontApp, slice: string): Sample[] {
  if (app.generatedHooks === null || app.generatedHooks === "") return [];
  const source = `import { useGetMe } from "${app.generatedHooks}";\n\nexport function LintFixtureCurrentAgentName() {\n  const { data } = useGetMe();\n  return <span>{data?.name}</span>;\n}\n`;
  return [
    {
      guards: "a component calls a generated query hook itself",
      path: `${slice}/components/lint-fixture-generated-query.tsx`,
      source,
      fires: ["verdikt-data/no-direct-query-hooks"],
      silent: [],
    },
    {
      guards: "a route calls a generated query hook itself",
      path: `${app.scope}/routes/lint-fixture-generated-query.tsx`,
      source,
      fires: ["verdikt-data/no-direct-query-hooks"],
      silent: [],
    },
  ];
}

export function frontSamples(app: FrontApp): Sample[] {
  const slice = `${app.scope}/features/${SLICE}`;
  const site = app.scope;
  const on = (family: FrontFamily, build: () => Sample[]): Sample[] =>
    app.families.has(family) ? build() : [];
  return [
    ...sliceIsolation(slice, site),
    ...on("unified-radix", () => unifiedRadix(slice)),
    ...on("presentation-components", () => presentationComponents(site)),
    ...stylesheets(slice, site),
    ...fileNaming(slice, site),
    ...on("inline-styles", () => inlineStyles(slice, site)),
    ...on("arbitrary-values", () => arbitraryValues(slice, site)),
    ...on("static-classes", () => staticClasses(slice, site)),
    ...on("restyle", () => restyle(slice, site)),
    ...on("restyle", () => restyleContracts(slice)),
    ...on("hand-made-surfaces", () => handMadeSurfaces(slice, site)),
    ...on("conditional-variants", () => conditionalVariants(slice, site)),
    ...on("unknown-classes", () => unknownClasses(slice, site)),
    ...on("design-system-bypass", () => designSystemBypass(slice, site)),
    ...sdkIndexImports(site),
    ...backendBans(site),
    ...on("forbidden-elements", () => forbiddenElements(slice, site)),
    ...on("accessibility", () => accessibility(slice, site)),
    ...importBans(site),
    ...languageRules(slice),
    ...arrayMisuses(`${slice}/lib`),
    ...on("text-roles", () => textRoles(slice, site)),
    ...on("theme-colours", () => themeColours(slice, site)),
    ...on("reduced-motion", () => reducedMotion(slice, site)),
    ...dataAccess(slice),
    ...on("terminal", () => terminalEscapeHatches(slice, site)),
    ...reactHabits(slice),
    ...sliceLayout(slice, site),
    ...sharedStyle(slice, app.families),
    ...generatedHookReads(app, slice),
  ];
}
