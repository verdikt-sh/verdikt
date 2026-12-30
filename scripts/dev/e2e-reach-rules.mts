export type Rule = { why: string; paths: readonly RegExp[] };

export const SHARED: readonly Rule[] = [
  {
    why: "every screen stands on it",
    paths: [
      /^apps\/web\/(?:index\.html|vite\.config\.ts|package\.json|public\/)/u,
      /^apps\/web\/src\/[^/]+$/u,
      /^apps\/web\/src\/config\//u,
      /^apps\/web\/src\/components\/ui\//u,
      /^apps\/web\/src\/lib\/host\.ts$/u,
      /^apps\/web\/src\/routes\/(?:__root|_app)\.tsx$/u,
    ],
  },
  {
    why: "the boot of the app goes through it",
    paths: [
      /^apps\/desktop\/(?:package\.json|channels\.json|tsdown\.config\.ts)$/u,
      /^apps\/desktop\/src\/preload\//u,
      /^apps\/desktop\/src\/main\/(?:main|app-protocol|renderer-source|launch-overrides)\.ts$/u,
      /^packages\/host\/(?:package\.json|tsdown\.config\.ts)$/u,
      /^packages\/host\/src\/[^/]+$/u,
      /^packages\/host\/src\/rpc\/rpc\.server\.ts$/u,
    ],
  },
  {
    why: "every module stands on it",
    paths: [
      /^packages\/core\/(?:package\.json|tsdown\.config\.ts)$/u,
      /^packages\/core\/src\/libs\//u,
      /^packages\/core\/src\/modules\/(?:clock|config|database|logging)\//u,
    ],
  },
  {
    why: "the end-to-end runs stand on it",
    paths: [
      /^packages\/e2e\//u,
      /^packages\/host\/test\//u,
      /^apps\/(?:desktop|web)\/playwright\.config\.ts$/u,
      /^scripts\/dev\/playwright-test\.mts$/u,
      /^scripts\/test-env\/isolated-env\.mts$/u,
    ],
  },
  {
    why: "the dependencies or the build of every package",
    paths: [
      /^(?:package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|turbo\.json)$/u,
      /^packages\/cli\//u,
    ],
  },
];

export const LISTS: readonly RegExp[] = [
  /^apps\/web\/src\/lib\/(?:host-queries|messages|page-messages)\.ts$/u,
  /^apps\/web\/src\/routeTree\.gen\.ts$/u,
  /^packages\/core\/src\/libs\/exceptions\/exception\.codes\.ts$/u,
  /^packages\/db\/src\/(?:sqlite|postgres)\/migrations\//u,
  /^packages\/db\/src\/(?:sqlite|postgres|synced)\/[^/]+$/u,
  /^packages\/host\/src\/rpc\/host\.router\.ts$/u,
  /^packages\/sdk\/src\/(?:index|exception-code-list)\.ts$/u,
];

export const SHARED_UNLESS_LISTED: readonly Rule[] = [
  { why: "the database", paths: [/^packages\/db\//u] },
  {
    why: "the contract between the page and the host",
    paths: [/^packages\/sdk\//u],
  },
  {
    why: "the main process of the desktop app",
    paths: [/^apps\/desktop\/src\/main\//u],
  },
];

export const UNREACHED: readonly Rule[] = [
  {
    why: "docs",
    paths: [
      /^docs\//u,
      /^(?!\.claude\/skills\/report-verdikt-issue\/).*\.md$/u,
      /^LICENSE$/u,
    ],
  },
  {
    why: "unit and integration tests",
    paths: [
      /\.spec\.(?:[cm]?[jt]s|tsx)$/u,
      /\/__tests__\//u,
      /^packages\/core\/src\/test-utils\//u,
      /^(?:apps|packages)\/(?!host\/)[^/]+\/test\//u,
      /\/vitest\.(?:config|setup)\.ts$/u,
    ],
  },
  {
    why: "lint, CI and developer tools",
    paths: [
      /^\.(?:github|husky|vscode)\//u,
      /^\.claude\/(?!skills\/report-verdikt-issue\/)/u,
      /^(?:config|oxlint-plugins)\//u,
      /^scripts\/(?!dev\/playwright-test\.mts$|test-env\/isolated-env\.mts$)/u,
      /^(?:apps|packages)\/[^/]+\/(?:scripts|bench)\//u,
      /(?:^|\/)\.[^/]+$/u,
      /(?:^|\/)tsconfig[^/]*\.json$/u,
      /^packages\/typescript-config\//u,
      /^(?:knip|release-please-config|orca)\.(?:json|yaml)$/u,
      /^docker-compose\.yml$/u,
      /^apps\/server\/Dockerfile$/u,
      /^apps\/web\/(?:cn-tables\.mts|components\.json)$/u,
      /^packages\/server-contract\/openapi\//u,
    ],
  },
  {
    why: "only in the packaged app, which `pnpm --filter desktop test:e2e:packaged` tests",
    paths: [
      /^apps\/desktop\/(?:build|third-party-licenses)\//u,
      /^apps\/desktop\/electron-builder\.config\.cjs$/u,
    ],
  },
];
