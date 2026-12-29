import { isBuiltin } from "node:module";

import { locateInPackageSource, segments } from "../../kit/paths.js";

const packages = ["packages/core", "packages/host", "apps/server"];
const adapterFolders = new Set(["adapters", "database"]);
const testFile = /\.(?:spec|e2e-spec|integration-spec)\.[cm]?ts$/;
const ownCode = /^(?:\.|\/|#|~\/|@repo\/)/;

export function locateShippedFile(filename) {
  if (typeof filename !== "string" || testFile.test(filename)) return null;
  for (const name of packages) {
    const place = locateInPackageSource(filename, name);
    if (place === null) continue;
    return place.folders.includes("test-utils")
      ? null
      : { ...place, package: name, path: `${name}/src/${place.path}` };
  }
  return null;
}

export function isInAdapter({ package: name, folders, fileName }) {
  if (fileName.endsWith(".port.ts")) return false;
  if (name === "packages/core")
    return folders[0] === "modules" && adapterFolders.has(folders[2]);
  return (
    name === "apps/server" &&
    folders[0] !== "libs" &&
    adapterFolders.has(folders[1])
  );
}

export function outsidePackage(source) {
  if (ownCode.test(source) || isBuiltin(source)) return null;
  const [first, second] = segments(source);
  return first.startsWith("@") ? `${first}/${second ?? ""}` : first;
}
