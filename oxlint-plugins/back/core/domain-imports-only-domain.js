import { dirname, resolve } from "node:path";

import { moduleSourceVisitors } from "../../kit/module-sources.js";
import { locateInPackageSource, segments, toPosix } from "../../kit/paths.js";
import { sharedSuffixes } from "./core-surface.js";

const corePrefix = "@repo/core/";
const contractPrefix = "@repo/server-contract/";
const workspacePrefix = "@repo/";
const sharedRules = new Set([
  "@repo/sdk/label",
  "@repo/sdk/rule-pattern",
  "@repo/sdk/step-model",
  "@repo/sdk/variant-path",
]);
const sourceExtension = /\.(?:[cm]?[jt]sx?)$/;
const specFile = /\.spec\.[cm]?[jt]sx?$/;

export const domainImportsOnlyDomain = {
  id: "domain-imports-only-domain",
  meta: {
    type: "problem",
    docs: {
      description:
        "Let a file under a core module's `domain/` import only its module's domain, `@repo/core/libs/`, the events and exceptions of the modules, the outside libraries the hexagonal rule lets it, and `@repo/sdk/variant-path`, `@repo/sdk/label`, `@repo/sdk/rule-pattern` and `@repo/sdk/step-model`, the variant folder layout, the label grammar, the patterns a custom rule refuses and the model of a step core, host and UI share, so dependencies point inward.",
    },
    schema: [],
    messages: {
      outward:
        "`{{source}}` is {{what}}, and a file under `domain/` imports only its own module's `domain/`, `@repo/core/libs/` and the `*.event.ts` and `*.exceptions.ts` of a module: dependencies point inward, so the domain never moves when a port, an adapter, the server contract or a service does. Pass the value in as a parameter from the service, move the type into the domain and have the port or the mapper import it from there, or do the conversion in the service or the mapper.",
    },
  },
  create(context) {
    const importer = locateDomainFile(context.filename);
    if (importer === null) return {};
    return moduleSourceVisitors((node, source) => {
      const what = describeOutward(context.filename, source);
      if (what === null) return;
      context.report({ node, messageId: "outward", data: { source, what } });
    });
  },
};

function locateDomainFile(filename) {
  if (typeof filename !== "string" || specFile.test(filename)) return null;
  const place = locateInPackageSource(filename, "packages/core");
  if (place === null) return null;
  const [area, , layer] = place.folders;
  return area === "modules" && layer === "domain" ? place : null;
}

function describeOutward(filename, source) {
  if (source.startsWith(corePrefix))
    return describeCore(segments(source.slice(corePrefix.length)));
  if (sharedRules.has(source)) return null;
  if (source.startsWith(contractPrefix))
    return "the server contract, the wire format an older or a newer peer reads";
  if (source.startsWith(workspacePrefix))
    return `package \`${source.split("/").slice(0, 2).join("/")}\`, which the domain must not depend on`;
  if (!source.startsWith("./") && !source.startsWith("../")) return null;
  const target = locateInPackageSource(
    toPosix(resolve(dirname(filename), source)),
    "packages/core",
  );
  return target === null
    ? null
    : describeCore([...target.folders, target.fileName]);
}

function describeCore(parts) {
  const [area, ...rest] = parts;
  if (area === "libs") return null;
  if (area !== "modules") return "core code outside the modules and libs";
  const [, layer, ...inner] = rest;
  const fileName = (inner.at(-1) ?? layer ?? "").replace(sourceExtension, "");
  const suffix = fileName.split(".").at(-1);
  if (layer === "domain") return null;
  if (sharedSuffixes.includes(suffix) && layer !== "adapters") return null;
  return describeLayer(layer, suffix, inner.length === 0);
}

function describeLayer(layer, suffix, atRoot) {
  if (suffix === "port") return "a port";
  if (layer === "adapters") return "an adapter";
  if (layer === "database") return "persistence code (`database/`)";
  if (layer === "mappers") return "a mapper";
  if (suffix === "service") return "a service";
  if (layer === "commands" || layer === "queries") return "a command or query";
  if (atRoot && suffix === "config")
    return "a module's config, which may read the platform";
  if (atRoot) return "the module's wiring";
  return "outside the domain";
}
