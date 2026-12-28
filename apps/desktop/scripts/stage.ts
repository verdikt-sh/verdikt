import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { readGitState } from "./lib/git-state.js";
import { readJsonFile, stringField } from "./lib/json-fields.js";
import {
  BUILD_INFO_FILE,
  type BuildInfo,
  buildIdOf,
} from "./lib/source-maps.js";

const NATIVE_MODULES = ["better-sqlite3", "node-pty"];
const EXECUTABLE_HELPERS: Readonly<Partial<Record<string, readonly string[]>>> =
  {
    darwin: [
      "node-pty/prebuilds/{target}/spawn-helper",
      "@vscode/ripgrep-{target}/bin/rg",
    ],
    linux: ["@vscode/ripgrep-{target}/bin/rg"],
  };
const LIBC: Readonly<Partial<Record<string, string>>> = {
  darwin: "/usr/lib/libSystem.B.dylib",
  linux: "libc.so.6",
};
const EXECUTABLE_MODE = 0o755;
const RUNTIME_ENTRIES = ["package.json", "lib", "build/Release", "LICENSE"];
const KOFFI_ENTRIES = [
  "package.json",
  "index.js",
  "index.cjs",
  "indirect.js",
  "indirect.cjs",
  "src/koffi",
  "LICENSE.txt",
];
const KOFFI_SOURCES = /\.(cc|hh|inc|S|asm|txt)$/;
interface PlainModule {
  name: string;
  requiredBy: string | null;
}
const PLAIN_MODULES: readonly PlainModule[] = [
  { name: "@parcel/watcher", requiredBy: null },
  { name: "picomatch", requiredBy: "@parcel/watcher" },
  { name: "is-glob", requiredBy: "@parcel/watcher" },
  { name: "is-extglob", requiredBy: "is-glob" },
  { name: "detect-libc", requiredBy: "@parcel/watcher" },
  { name: "@vscode/ripgrep", requiredBy: null },
];
const PLATFORM_MODULES: readonly PlainModule[] = [
  { name: "@parcel/watcher-{target}{libc}", requiredBy: "@parcel/watcher" },
  { name: "@vscode/ripgrep-{target}", requiredBy: "@vscode/ripgrep" },
];

const appDir = fileURLToPath(new URL("..", import.meta.url));
const distDir = join(appDir, "dist");
const hostOut = join(distDir, "host");
const commandOut = join(distDir, "cli");
const webOut = join(distDir, "web");
const webDist = join(appDir, "..", "web", "dist");
const platform = process.env.VERDIKT_TARGET_PLATFORM ?? process.platform;
const arch = process.env.VERDIKT_TARGET_ARCH ?? process.arch;
const libcSuffix = platform === "linux" ? "-glibc" : "";
const executableHelpers = EXECUTABLE_HELPERS[platform] ?? [];
const libc = LIBC[platform] ?? null;
if (libc === null) {
  throw new Error(`staging for ${platform} is not supported`);
}

const requireFromApp = createRequire(join(appDir, "package.json"));
const hostDir = dirname(requireFromApp.resolve("@repo/host/package.json"));
const commandDir = dirname(requireFromApp.resolve("@repo/cli/package.json"));
const requireFromHost = createRequire(join(hostDir, "package.json"));

function stageHostBundle(): void {
  const bundleDir = join(hostDir, "dist");
  if (!existsSync(join(bundleDir, "host.mjs"))) {
    throw new Error(
      `missing ${join(bundleDir, "host.mjs")}, build @repo/host first`,
    );
  }
  rmSync(hostOut, { recursive: true, force: true });
  mkdirSync(hostOut, { recursive: true });
  for (const file of readdirSync(bundleDir)) {
    cpSync(join(bundleDir, file), join(hostOut, file));
  }
}

function stageCommand(): void {
  const bundle = join(commandDir, "dist");
  if (!existsSync(join(bundle, "verdikt.cjs"))) {
    throw new Error(
      `missing ${join(bundle, "verdikt.cjs")}, build @repo/cli first`,
    );
  }
  rmSync(commandOut, { recursive: true, force: true });
  cpSync(bundle, commandOut, { recursive: true });
}

function stageNativeModule(name: string): string {
  const source = dirname(requireFromHost.resolve(`${name}/package.json`));
  const target = join(hostOut, "node_modules", name);
  mkdirSync(target, { recursive: true });
  for (const entry of RUNTIME_ENTRIES) {
    const from = join(source, entry);
    if (existsSync(from)) {
      cpSync(from, join(target, entry), { recursive: true, dereference: true });
    }
  }
  const prebuilds = join(source, "prebuilds");
  if (existsSync(prebuilds)) {
    for (const entry of readdirSync(prebuilds)) {
      if (entry.startsWith(`${platform}-${arch}`)) {
        cpSync(join(prebuilds, entry), join(target, "prebuilds", entry), {
          recursive: true,
          dereference: true,
        });
      }
    }
  }
  const version = stringField(
    readJsonFile(join(target, "package.json")),
    "version",
  );
  return `${name}@${version}`;
}

function makeHelpersExecutable(): void {
  for (const helper of executableHelpers) {
    const path = join(
      hostOut,
      "node_modules",
      helper.replace("{target}", `${platform}-${arch}`),
    );
    if (!existsSync(path)) {
      throw new Error(`missing ${path} after staging`);
    }
    chmodSync(path, EXECUTABLE_MODE);
  }
}

function stageKoffi(): string {
  const source = realpathSync(join(hostDir, "node_modules", "koffi"));
  const target = join(hostOut, "node_modules", "koffi");
  mkdirSync(target, { recursive: true });
  for (const entry of KOFFI_ENTRIES) {
    cpSync(join(source, entry), join(target, entry), {
      recursive: true,
      dereference: true,
      filter: (path) => entry === "LICENSE.txt" || !KOFFI_SOURCES.test(path),
    });
  }
  const prebuilt = `@koromix/koffi-${platform}-${arch}`;
  cpSync(
    join(source, "..", prebuilt),
    join(hostOut, "node_modules", prebuilt),
    {
      recursive: true,
      dereference: true,
    },
  );
  const version = stringField(
    readJsonFile(join(target, "package.json")),
    "version",
  );
  return `koffi@${version}`;
}

function stagePlainModules(): string[] {
  const sources = new Map<string, string>();
  const modules = [
    ...PLAIN_MODULES,
    ...PLATFORM_MODULES.map(({ name, requiredBy }) => ({
      name: name
        .replace("{target}", `${platform}-${arch}`)
        .replace("{libc}", libcSuffix),
      requiredBy,
    })),
  ];
  const nodeModulesOf = ({ name, requiredBy }: PlainModule): string => {
    if (requiredBy === null) {
      return join(hostDir, "node_modules");
    }
    const parent = sources.get(requiredBy) ?? null;
    if (parent === null) {
      throw new Error(
        `${name} is resolved from ${requiredBy}, which must be staged before it`,
      );
    }
    return parent.slice(0, -requiredBy.length);
  };
  return modules.map((entry) => {
    const { name } = entry;
    const source = realpathSync(join(nodeModulesOf(entry), name));
    sources.set(name, source);
    const target = join(hostOut, "node_modules", name);
    cpSync(source, target, {
      recursive: true,
      dereference: true,
      filter: (path) =>
        !relative(source, path).split(sep).includes("node_modules"),
    });
    const version = stringField(
      readJsonFile(join(target, "package.json")),
      "version",
    );
    return `${name}@${version}`;
  });
}

function verifyNativeModules(): void {
  if (platform !== process.platform || arch !== process.arch) {
    console.log(`skipping native verification for ${platform}-${arch}`);
    return;
  }
  const electron: unknown = requireFromApp("electron");
  if (typeof electron !== "string") {
    throw new Error("cannot resolve the Electron binary");
  }
  const probe = join(hostOut, "verify-native.cjs");
  writeFileSync(
    probe,
    [
      "const Database = require('better-sqlite3');",
      "const db = new Database(':memory:');",
      "db.prepare('select 1').get();",
      "db.close();",
      "const koffi = require('koffi');",
      `koffi.load(${JSON.stringify(libc)}).func('int getpid()')();`,
      "const pty = require('node-pty');",
      "const term = pty.spawn('/bin/echo', ['pty round trip'], { cols: 80, rows: 24, cwd: '/', env: {} });",
      "let printed = '';",
      "term.onData((text) => { printed += text; });",
      "term.onExit(({ exitCode }) => setTimeout(() => {",
      "  if (exitCode !== 0 || !printed.includes('pty round trip')) {",
      "    console.error(`pty failed: exit ${exitCode}, printed ${JSON.stringify(printed)}`);",
      "    process.exit(1);",
      "  }",
      "  console.log(`native ok on electron ${process.versions.electron} (node ${process.versions.node}, abi ${process.versions.modules}), pty ran /bin/echo`);",
      "}, 100));",
      "require('@parcel/watcher').subscribe(require('node:os').tmpdir(), () => {})",
      "  .then((subscription) => subscription.unsubscribe())",
      "  .then(() => console.log('parcel watcher subscribed and unsubscribed'), (error) => {",
      "    console.error(`parcel watcher failed: ${error}`);",
      "    process.exit(1);",
      "  });",
      "import('@vscode/ripgrep').then(({ rgPath }) => {",
      "  if (!rgPath.startsWith(__dirname)) {",
      "    throw new Error(`rg resolved outside the staged host: ${rgPath}`);",
      "  }",
      "  const ran = require('node:child_process').spawnSync(rgPath, ['--version'], { encoding: 'utf8' });",
      "  if (ran.status !== 0) {",
      "    throw new Error(`rg --version exited with ${ran.status}: ${ran.stderr}`);",
      "  }",
      "  console.log(`ripgrep ran: ${ran.stdout.split('\\n')[0]}`);",
      "}).catch((error) => {",
      "  console.error(`ripgrep failed: ${error}`);",
      "  process.exit(1);",
      "});",
    ].join("\n"),
  );
  const result = spawnSync(electron, [probe], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    encoding: "utf8",
    timeout: 20_000,
  });
  rmSync(probe);
  if (result.status !== 0) {
    throw new Error(
      `native modules failed to load in Electron:\n${result.stdout}\n${result.stderr}`,
    );
  }
  process.stdout.write(result.stdout);
}

function stageWeb(): void {
  rmSync(webOut, { recursive: true, force: true });
  if (!existsSync(join(webDist, "index.html"))) {
    throw new Error(`missing ${join(webDist, "index.html")}, build web first`);
  }
  cpSync(webDist, webOut, { recursive: true });
  console.log(`staged apps/web/dist into ${webOut}`);
}

function stageBuildInfo(): void {
  const version = stringField(
    readJsonFile(join(appDir, "package.json")),
    "version",
  );
  const info: BuildInfo = {
    version,
    ...readGitState(appDir),
    buildId: buildIdOf(
      readdirSync(distDir, { recursive: true, encoding: "utf8" }),
      (file) => readFileSync(join(distDir, file)),
    ),
  };
  writeFileSync(join(distDir, BUILD_INFO_FILE), JSON.stringify(info));
  console.log(`staged ${BUILD_INFO_FILE}: ${JSON.stringify(info)}`);
}

stageHostBundle();
stageCommand();
const staged = [
  ...NATIVE_MODULES.map(stageNativeModule),
  stageKoffi(),
  ...stagePlainModules(),
];
makeHelpersExecutable();
console.log(
  `staged host bundle and ${staged.join(", ")} for ${platform}-${arch}`,
);
verifyNativeModules();
stageWeb();
stageBuildInfo();
