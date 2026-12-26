import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { readJsonFile, stringsField } from "./lib/json-fields.js";
import { readPaletteCredits } from "./lib/palette-credits.js";
import {
  LICENSE_FALLBACKS_DIR,
  noticesProblems,
  packageDirsInSources,
  packageNamesInCss,
  readShippedPackage,
  renderNotices,
} from "./lib/third-party-notices.js";

if (
  process.env.TURBO_HASH === undefined &&
  !process.argv.includes("--after-build")
) {
  console.error(
    "notices reads apps/desktop/dist, which may be an old build: run `pnpm notices` from the root, which rebuilds the desktop first when its sources changed",
  );
  process.exit(1);
}

const appDir = fileURLToPath(new URL("..", import.meta.url));
const repoRoot = join(appDir, "..", "..");
const webDir = join(appDir, "..", "web");
const distDir = join(appDir, "dist");
const stagedModules = join(distDir, "host", "node_modules");
const fontsDir = join(distDir, "web", "assets");
const fallbacksDir = join(appDir, LICENSE_FALLBACKS_DIR);
const target = join(distDir, "THIRD_PARTY_NOTICES.txt");

const distFiles = readdirSync(distDir, { recursive: true, encoding: "utf8" });
const bundleMaps = distFiles.filter(
  (file) => file.endsWith(".map") && !file.includes("node_modules"),
);
const sources = bundleMaps.flatMap((file) => {
  return stringsField(readJsonFile(join(distDir, file)), "sources");
});
if (bundleMaps.length === 0) {
  throw new Error("no source map in dist: run the build first");
}

const bundledDirs = packageDirsInSources(sources).map((dir) =>
  join(repoRoot, dir),
);
const cssDirs = packageNamesInCss(
  readFileSync(join(webDir, "src", "index.css"), "utf8"),
).map((name) => realpathSync(join(webDir, "node_modules", name)));
const stagedDirs = readdirSync(stagedModules).flatMap((entry) =>
  entry.startsWith("@")
    ? readdirSync(join(stagedModules, entry)).map((name) =>
        join(stagedModules, entry, name),
      )
    : [join(stagedModules, entry)],
);

const absent = bundledDirs.filter((dir) => !existsSync(dir));
if (absent.length > 0) {
  throw new Error(`packages named by the maps are gone:\n${absent.join("\n")}`);
}

const packages = [...bundledDirs, ...cssDirs, ...stagedDirs].map((dir) =>
  readShippedPackage(dir, fallbacksDir),
);
const fonts = readdirSync(fontsDir).filter((file) => file.endsWith(".woff2"));
const problems = noticesProblems(packages, fonts);
if (problems.length > 0) {
  throw new Error(`no notices for this build:\n${problems.join("\n")}`);
}

writeFileSync(
  target,
  renderNotices(packages, readPaletteCredits(fallbacksDir)),
);
console.log(`third-party notices of this build: ${target}`);
