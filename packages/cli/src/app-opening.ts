export interface AppOpening {
  readonly command: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
}

export interface AppOpeningInput {
  readonly app: string;
  readonly platform: NodeJS.Platform;
  readonly env: Readonly<Record<string, string | undefined>>;
}

const OF_THE_COMMAND: ReadonlySet<string> = new Set([
  "ELECTRON_RUN_AS_NODE",
  "VERDIKT_COMMAND_APP",
  "VERDIKT_COMMAND_HOME",
  "VERDIKT_COMMAND_NAME",
]);
const BUNDLE = /^(.+\.app)\/Contents\/MacOS\/[^/]+$/u;

export function appOpeningOf({
  app,
  platform,
  env,
}: AppOpeningInput): AppOpening {
  const own = Object.fromEntries(
    Object.entries(env).filter(([name]) => !OF_THE_COMMAND.has(name)),
  );
  const bundle = platform === "darwin" ? BUNDLE.exec(app)?.[1] : undefined;
  return bundle === undefined
    ? { command: app, args: [], env: own }
    : { command: "/usr/bin/open", args: [bundle], env: own };
}
