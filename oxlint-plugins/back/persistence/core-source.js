import { dirname, join, resolve } from "node:path";

import { locateInPackageSource, segments } from "../../kit/paths.js";

const DATABASE_MODULE = "database";

export function locateInCore(filename) {
  const place = locateInPackageSource(filename, "packages/core");
  if (place === null) return null;
  const [area, moduleName] = place.folders;
  return {
    ...place,
    moduleName: area === "modules" ? (moduleName ?? null) : null,
    isSpec: place.fileName.endsWith(".spec.ts"),
  };
}

export function locateInCoreOrServer(filename) {
  const inCore = locateInCore(filename);
  if (inCore !== null) return { ...inCore, isServer: false };
  const inServer = locateInPackageSource(filename, "apps/server");
  if (inServer === null) return null;
  return {
    ...inServer,
    moduleName: inServer.folders[0] ?? null,
    isSpec: inServer.fileName.endsWith(".spec.ts"),
    isServer: true,
  };
}

export function isInDatabaseModule(place) {
  return place.moduleName === DATABASE_MODULE;
}

export function moduleOfSource(source, filename, place) {
  const parts = segments(resolveSource(source, filename, place));
  const index = parts.lastIndexOf("modules");
  if (index === -1 || index + 2 >= parts.length) return null;
  return { moduleName: parts[index + 1], rest: parts.slice(index + 2) };
}

function resolveSource(source, filename, place) {
  if (source.startsWith("@repo/core/")) {
    return join(place.sourceDirectory, source.slice("@repo/core/".length));
  }
  if (source.startsWith(".")) {
    return resolve(dirname(filename), source);
  }
  return source;
}

export function isFunction(node) {
  return (
    node?.type === "ArrowFunctionExpression" ||
    node?.type === "FunctionExpression"
  );
}

export function memberName(node) {
  if (node?.type !== "MemberExpression" || node.computed) return null;
  return node.property.type === "Identifier" ? node.property.name : null;
}

export function calledName(node) {
  return node?.type === "CallExpression" ? memberName(node.callee) : null;
}

export function chainRoot(node) {
  let current = node;
  for (;;) {
    switch (current?.type) {
      case "AwaitExpression":
      case "TSNonNullExpression":
      case "ParenthesizedExpression":
        current =
          current.type === "AwaitExpression"
            ? current.argument
            : current.expression;
        break;
      case "CallExpression":
        current = current.callee;
        break;
      case "MemberExpression":
        current = current.object;
        break;
      default:
        return current ?? null;
    }
  }
}

export function chainCalls(node) {
  const calls = [];
  let current = node;
  while (current !== null && current !== undefined) {
    if (current.type === "CallExpression") {
      calls.push(current);
      current = current.callee;
    } else if (current.type === "MemberExpression") {
      current = current.object;
    } else if (
      current.type === "TSNonNullExpression" ||
      current.type === "ParenthesizedExpression"
    ) {
      current = current.expression;
    } else {
      current = null;
    }
  }
  return calls;
}
