import { moduleSourceVisitors } from "../../kit/module-sources.js";
import { fileStem, segments } from "../../kit/paths.js";
import { wiringRoles } from "../core/core-surface.js";

const roleWordsAllowedToNameAdapters = new Set([
  ...wiringRoles,
  "spec",
  "integration-spec",
  "e2e-spec",
]);
const adapterImportExemptions = [
  sitsUnderAdaptersFolder,
  sitsUnderTestUtilsFolder,
  playsWiringOrTestRole,
];

export const onlyWiringImportsConcreteAdapters = {
  id: "only-wiring-imports-concrete-adapters",
  meta: {
    type: "problem",
    docs: {
      description:
        "Only wiring files, specs, test helpers under test-utils/ and adapter folders may import a concrete adapter; everyone else asks for the port.",
    },
    schema: [],
  },
  create(context) {
    const parts = segments(context.filename);
    const fileName = parts.at(-1) ?? "";
    if (adapterImportExemptions.some((exempts) => exempts(parts))) return {};
    return moduleSourceVisitors((node, source) => {
      if (!source.endsWith(".adapter")) return;
      context.report({
        node,
        message: explainAdapterImport(fileName, source),
      });
    });
  },
};

function sitsUnderAdaptersFolder(parts) {
  return parts.slice(0, -1).includes("adapters");
}

function sitsUnderTestUtilsFolder(parts) {
  return parts.slice(0, -1).includes("test-utils");
}

function playsWiringOrTestRole(parts) {
  const fileName = parts.at(-1) ?? "";
  const stem = fileStem(fileName);
  const dot = stem.lastIndexOf(".");
  return (
    dot !== -1 &&
    fileName === `${stem}.ts` &&
    roleWordsAllowedToNameAdapters.has(stem.slice(dot + 1))
  );
}

function explainAdapterImport(fileName, source) {
  return `${fileName} pulls in the adapter implementation "${source}". Leave adapter imports to the *.module.ts that binds each adapter to its port token, or to the *.runner.ts that assembles a part running outside Nest; here, declare a constructor parameter with @Inject(<CAPABILITY>_PORT) and give it the port interface as its type.`;
}
