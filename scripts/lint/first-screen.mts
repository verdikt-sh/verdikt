import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

import ts from "@typescript/typescript6";

import { FIRST_SCREEN, type FirstScreen } from "./first-screen-list.mts";

const RULE = "first-screen";
const PROJECT = "apps/web/tsconfig.json";
const ENTRY = "src/main.tsx";
const UI_FOLDER = "src/components/ui";
const SCRIPT = /\.[cm]?[jt]sx?$/u;
const LOCAL = /^(?:~\/|\.{1,2}\/)/u;
const ASSET = /\.(?:css|json|png|svg|wasm|woff2)(?:\?|$)/u;
const WATCHED =
  /^(?:apps\/web\/(?:src\/|tsconfig\.json$)|packages\/(?:sdk|server-contract)\/(?:src\/|package\.json$)|scripts\/lint\/first-screen)/u;

type Import = { specifier: string; line: number };

type Reading = { imports: Import[]; loadsAtOnce: number[] };

export type FirstScreenProblem = { at: string; message: string };

export function touchesFirstScreen(file: string): boolean {
  return WATCHED.test(file) && !/\.spec\.[cm]?tsx?$/u.test(file);
}

function optionsOf(project: string): ts.CompilerOptions {
  const loaded = ts.readConfigFile(project, (path) => ts.sys.readFile(path));
  if (loaded.error !== undefined) {
    throw new Error(
      ts.flattenDiagnosticMessageText(loaded.error.messageText, "\n"),
    );
  }
  return ts.parseJsonConfigFileContent(
    { ...loaded.config, include: [], files: [ENTRY] },
    ts.sys,
    dirname(project),
  ).options;
}

function isErased(node: ts.Statement): boolean {
  if (ts.isImportDeclaration(node)) {
    return node.importClause?.isTypeOnly === true;
  }
  return ts.isExportDeclaration(node) && node.isTypeOnly;
}

function isEagerGlob(node: ts.CallExpression): boolean {
  const [, options] = node.arguments;
  return (
    ts.isPropertyAccessExpression(node.expression) &&
    ts.isMetaProperty(node.expression.expression) &&
    node.expression.name.text === "glob" &&
    options !== undefined &&
    ts.isObjectLiteralExpression(options) &&
    options.properties.some(
      (property) =>
        ts.isPropertyAssignment(property) &&
        property.name.getText() === "eager" &&
        property.initializer.kind === ts.SyntaxKind.TrueKeyword,
    )
  );
}

function read(file: string): Reading {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const lineOf = (node: ts.Node): number =>
    source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
  const imports: Import[] = [];
  for (const statement of source.statements) {
    if (
      (ts.isImportDeclaration(statement) ||
        ts.isExportDeclaration(statement)) &&
      !isErased(statement) &&
      statement.moduleSpecifier !== undefined &&
      ts.isStringLiteral(statement.moduleSpecifier)
    ) {
      imports.push({
        specifier: statement.moduleSpecifier.text,
        line: lineOf(statement),
      });
    }
  }
  const loadsAtOnce: number[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node)) return;
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        isEagerGlob(node))
    ) {
      loadsAtOnce.push(lineOf(node));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { imports, loadsAtOnce };
}

function packageOf(specifier: string): string {
  const [scope = "", name = ""] = specifier.split("/");
  return scope.startsWith("@") ? `${scope}/${name}` : scope;
}

export function firstScreenProblems(
  project: string,
  list: FirstScreen,
): FirstScreenProblem[] {
  const app = realpathSync(dirname(resolve(project)));
  const options = optionsOf(resolve(project));
  const cache = ts.createModuleResolutionCache(app, (name) => name, options);
  const root = resolve(app, "../..");
  const ui = join(app, UI_FOLDER);
  const entry = join(app, ENTRY);
  const nameOf = (file: string): string =>
    relative(root, file).split(sep).join("/");
  const chains = new Map<string, readonly string[]>([[entry, [nameOf(entry)]]]);
  const packages = new Set<string>();
  const problems: FirstScreenProblem[] = [];

  const follow = (from: string, { specifier, line }: Import): void => {
    const chain = chains.get(from) ?? [];
    const at = `${nameOf(from)}:${line}`;
    const { resolvedModule } = ts.resolveModuleName(
      specifier,
      from,
      options,
      ts.sys,
      cache,
    );
    const target = resolvedModule?.resolvedFileName;
    if (target === undefined && LOCAL.test(specifier)) {
      if (ASSET.test(specifier)) return;
      throw new Error(`${RULE}: ${at} imports ${specifier}, not found`);
    }
    if (target === undefined || target.includes("/node_modules/")) {
      const name = packageOf(specifier);
      if (packages.has(name)) return;
      packages.add(name);
      if (!Object.hasOwn(list.packages, name)) {
        problems.push({
          at,
          message: `the first screen loads the package ${name}, which is not on its list (${[...chain, specifier].join(" > ")})`,
        });
      }
      return;
    }
    const file = realpathSync(target);
    if (chains.has(file) || !SCRIPT.test(file)) return;
    const name = nameOf(file);
    chains.set(file, [...chain, name]);
    if (
      file.startsWith(`${ui}${sep}`) &&
      !Object.hasOwn(list.ui, relative(ui, file))
    ) {
      problems.push({
        at,
        message: `the first screen loads ${name}, which is not on its list (${[...chain, name].join(" > ")})`,
      });
    }
  };

  for (const file of chains.keys()) {
    const { imports, loadsAtOnce } = read(file);
    for (const line of loadsAtOnce) {
      problems.push({
        at: `${nameOf(file)}:${line}`,
        message:
          "this import() or eager import.meta.glob runs as the file loads, so the first screen fetches its code at once; call it from a function",
      });
    }
    for (const each of imports) follow(file, each);
  }
  for (const name of Object.keys(list.packages)) {
    if (!packages.has(name)) problems.push(unused(name));
  }
  for (const name of Object.keys(list.ui)) {
    if (!chains.has(join(ui, name))) {
      problems.push(unused(`components/ui/${name}`));
    }
  }
  return problems;
}

function unused(name: string): FirstScreenProblem {
  return {
    at: "scripts/lint/first-screen-list.mts",
    message: `the first screen no longer loads ${name}; remove it from the list`,
  };
}

function main(): void {
  const problems = firstScreenProblems(PROJECT, FIRST_SCREEN);
  for (const { at, message } of problems) console.error(`${at}: ${message}`);
  if (problems.length > 0) {
    console.error(
      `\n${RULE}: ${problems.length} problem(s). Load what the first screen can show without through \`loadedCode\` of ~/lib/loaded-code (ADR-0127), or import only its types with \`import type\`. Add an entry to scripts/lint/first-screen-list.mts, with its reason, only when the first screen cannot be drawn without it.`,
    );
    process.exitCode = 1;
    return;
  }
  console.log(`${RULE}: the first screen loads only what its list allows`);
}

const entry = process.argv[1];
if (
  entry !== undefined &&
  existsSync(entry) &&
  import.meta.url === pathToFileURL(realpathSync(entry)).href
)
  main();
