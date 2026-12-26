import { join, relative, sep } from "node:path";

import ts from "@typescript/typescript6";

const CORE = "packages/core";
export const HOST = "packages/host";
const SOURCES = [`${CORE}/src/`, `${HOST}/src/`];
const MODULES = `${CORE}/src/modules/`;
export const SERVER = "server";
const SERVER_API = `${MODULES}${SERVER}/adapters/server-api/server-api.port.ts`;
const PORT = /Port$/u;
const SPEC_OR_HARNESS = /\.spec\.ts$|\/src\/test-utils\//u;
const NETWORK_GLOBALS = ["fetch", "WebSocket", "EventSource", "XMLHttpRequest"];
const NETWORK_PACKAGE =
  /^(?:(?:node:)?(?:http|https|http2|net|tls|dgram)|undici|ws|@modelcontextprotocol\/client(?:\/.+)?|@orpc\/openapi-client|@orpc\/client\/(?:fetch|websocket))$/u;
const LOCAL = /^(?:@repo\/|\.{1,2}\/)/u;
const ASYNC_ITERATION = /^Async(?:Generator|Iterable|Iterator)/u;

export function isJudged(path: string): boolean {
  return (
    SOURCES.some((source) => path.startsWith(source)) &&
    !SPEC_OR_HARNESS.test(path)
  );
}

export type Declared = ts.NamedDeclaration & {
  name: ts.Identifier | ts.PrivateIdentifier;
};

type Name = ts.Identifier | ts.PrivateIdentifier | ts.StringLiteralLike;

export type Access = { node: Name; waited: boolean };

function configOf(folder: string): ts.ParsedCommandLine {
  const project = join(folder, "tsconfig.json");
  const loaded = ts.readConfigFile(project, (path) => ts.sys.readFile(path));
  if (loaded.error !== undefined) {
    throw new Error(
      ts.flattenDiagnosticMessageText(loaded.error.messageText, "\n"),
    );
  }
  return ts.parseJsonConfigFileContent(loaded.config, ts.sys, folder);
}

function isDeclared(node: ts.Node): node is Declared {
  return (
    (ts.isMethodDeclaration(node) ||
      ts.isMethodSignature(node) ||
      ts.isPropertyDeclaration(node) ||
      ts.isPropertySignature(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isFunctionDeclaration(node) ||
      (ts.isVariableDeclaration(node) &&
        ts.isSourceFile(node.parent.parent.parent))) &&
    node.name !== undefined &&
    (ts.isIdentifier(node.name) || ts.isPrivateIdentifier(node.name))
  );
}

function isName(node: ts.Node): node is Name {
  return (
    ts.isIdentifier(node) ||
    ts.isPrivateIdentifier(node) ||
    (ts.isStringLiteralLike(node) && ts.isElementAccessExpression(node.parent))
  );
}

export function enclosing(node: ts.Node): Declared | null {
  let parent = node.parent;
  while (!ts.isSourceFile(parent)) {
    if (isDeclared(parent)) return parent;
    parent = parent.parent;
  }
  return null;
}

export function labelOf(node: Declared): string {
  const owner = node.parent;
  const name = node.name.text;
  return (ts.isClassLike(owner) || ts.isInterfaceDeclaration(owner)) &&
    owner.name !== undefined
    ? `${owner.name.text}.${name}`
    : name;
}

function readsMember({ parent }: Name): boolean {
  return (
    ts.isPropertyAccessExpression(parent) ||
    ts.isElementAccessExpression(parent) ||
    ts.isBindingElement(parent)
  );
}

function isInType(name: Name): boolean {
  let { parent }: ts.Node = name;
  while (ts.isQualifiedName(parent)) parent = parent.parent;
  return ts.isTypeNode(parent);
}

function loadedBy(node: ts.Node): ts.Node | null {
  if (ts.isImportDeclaration(node)) {
    const names = node.importClause?.namedBindings;
    const onlyTypes =
      node.importClause?.isTypeOnly === true ||
      (node.importClause?.name === undefined &&
        names !== undefined &&
        ts.isNamedImports(names) &&
        names.elements.every(({ isTypeOnly }) => isTypeOnly));
    return onlyTypes ? null : node.moduleSpecifier;
  }
  if (ts.isExportDeclaration(node)) {
    return node.isTypeOnly ? null : (node.moduleSpecifier ?? null);
  }
  return ts.isCallExpression(node) &&
    node.expression.kind === ts.SyntaxKind.ImportKeyword
    ? (node.arguments[0] ?? null)
    : null;
}

function loadsNetwork(node: ts.Node): boolean {
  const source = loadedBy(node);
  return (
    source !== null &&
    ts.isStringLiteralLike(source) &&
    NETWORK_PACKAGE.test(source.text)
  );
}

function isWaitable(type: ts.Type): boolean {
  if (type.isUnion()) return type.types.some(isWaitable);
  return (
    type.getProperty("then") !== undefined ||
    ASYNC_ITERATION.test(type.getSymbol()?.name ?? "")
  );
}

function isDropped(call: ts.Node): boolean {
  let node = call;
  while (
    ts.isPropertyAccessExpression(node.parent) ||
    (ts.isCallExpression(node.parent) && node.parent.expression === node)
  ) {
    node = node.parent;
  }
  if (ts.isExpressionStatement(node.parent)) return true;
  while (!ts.isSourceFile(node) && !isDeclared(node)) {
    if (ts.isVoidExpression(node)) return true;
    node = node.parent;
  }
  return false;
}

function isPrivate(node: Declared): boolean {
  return (
    ts.isPrivateIdentifier(node.name) ||
    (ts.isMethodDeclaration(node) &&
      node.modifiers?.some(
        ({ kind }) => kind === ts.SyntaxKind.PrivateKeyword,
      ) === true)
  );
}

export class CodeMap {
  private readonly root: string;
  private readonly checker: ts.TypeChecker;
  private readonly files: ReadonlySet<ts.SourceFile>;
  private readonly named = new Map<string, Name[]>();
  private readonly networkImports: ts.Node[] = [];

  public constructor(root: string) {
    this.root = root;
    const core = configOf(join(root, CORE));
    const program = ts.createProgram({
      rootNames: [
        ...core.fileNames,
        ...configOf(join(root, HOST)).fileNames,
      ].filter((path) => isJudged(this.nameOf(path))),
      options: core.options,
    });
    this.checker = program.getTypeChecker();
    this.files = new Set(
      program
        .getSourceFiles()
        .filter(({ fileName }) => isJudged(this.nameOf(fileName))),
    );
    for (const file of this.files) this.index(file);
  }

  private nameOf(file: string): string {
    return relative(this.root, file).split(sep).join("/");
  }

  private assertFound(node: ts.Node): void {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier !== undefined &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      LOCAL.test(node.moduleSpecifier.text) &&
      this.checker.getSymbolAtLocation(node.moduleSpecifier) === undefined
    ) {
      throw new Error(
        `${this.at(node)} imports ${node.moduleSpecifier.text}, not found`,
      );
    }
  }

  private index(node: ts.Node): void {
    if (isName(node)) {
      const same = this.named.get(node.text);
      if (same === undefined) this.named.set(node.text, [node]);
      else same.push(node);
    }
    this.assertFound(node);
    if (loadsNetwork(node)) this.networkImports.push(node);
    ts.forEachChild(node, (child) => this.index(child));
  }

  public pathOf(node: ts.Node): string {
    return this.nameOf(node.getSourceFile().fileName);
  }

  public at(node: ts.Node): string {
    const file = node.getSourceFile();
    const { line } = file.getLineAndCharacterOfPosition(node.getStart());
    return `${this.pathOf(node)}:${line + 1}`;
  }

  public moduleOf(node: ts.Node): string {
    const path = this.pathOf(node);
    return path.startsWith(MODULES)
      ? path.slice(MODULES.length).replace(/\/.*$/u, "")
      : path;
  }

  public connections(): ts.Node[] {
    const globals = NETWORK_GLOBALS.flatMap(
      (name) => this.named.get(name) ?? [],
    );
    return [
      ...this.networkImports,
      ...globals.filter((name) => this.isGlobalValue(name)),
    ];
  }

  private isGlobalValue(name: Name): boolean {
    if (isInType(name)) return false;
    const declared =
      this.checker.getSymbolAtLocation(name)?.getDeclarations() ?? [];
    return declared.length > 0 && !declared.some((node) => this.isOurs(node));
  }

  public serverApi(): Declared[] {
    const port = [...this.files].find(
      (file) => this.pathOf(file) === SERVER_API,
    );
    const methods = [...(port?.statements ?? [])]
      .filter((node) => ts.isInterfaceDeclaration(node))
      .filter(({ name }) => PORT.test(name.text))
      .flatMap(({ members }) => [...members])
      .filter((node) => isDeclared(node))
      .filter(
        (node) =>
          this.checker.getTypeAtLocation(node).getCallSignatures().length > 0,
      );
    if (methods.length === 0) {
      throw new Error(`${SERVER_API} declares no call to the server`);
    }
    return methods;
  }

  public implementedBy(method: Declared): Declared[] {
    if (!ts.isClassLike(method.parent)) return [];
    return (method.parent.heritageClauses ?? [])
      .flatMap(({ types }) => [...types])
      .flatMap(
        (type) =>
          this.checker
            .getTypeAtLocation(type)
            .getProperty(method.name.text)
            ?.getDeclarations() ?? [],
      )
      .filter((node) => isDeclared(node));
  }

  public isOurs(node: ts.Node): boolean {
    return this.files.has(node.getSourceFile());
  }

  public accessesTo(target: Declared): Access[] {
    return (this.named.get(target.name.text) ?? [])
      .filter((name) => name !== target.name && this.resolves(name, target))
      .map((name) => ({ node: name, waited: this.isWaited(name) }));
  }

  public isOnlyStarted(node: Declared): boolean {
    if (!isPrivate(node)) return false;
    const accesses = this.accessesTo(node);
    return accesses.length > 0 && accesses.every(({ waited }) => !waited);
  }

  private resolves(name: Name, target: Declared): boolean {
    const { parent } = name;
    const isMember =
      ts.isClassLike(target.parent) || ts.isInterfaceDeclaration(target.parent);
    if (isMember ? !readsMember(name) : ts.isImportSpecifier(parent)) {
      return false;
    }
    const symbol =
      ts.isBindingElement(parent) &&
      parent.name === name &&
      parent.propertyName === undefined
        ? this.checker.getTypeAtLocation(parent.parent).getProperty(name.text)
        : this.checker.getSymbolAtLocation(name);
    if (symbol === undefined) return false;
    const [declaration] = symbol.getDeclarations() ?? [];
    const real =
      declaration !== undefined && ts.isImportSpecifier(declaration)
        ? this.checker.getAliasedSymbol(symbol)
        : symbol;
    return real.getDeclarations()?.includes(target) === true;
  }

  private isWaited(name: Name): boolean {
    const { parent } = name;
    const access =
      ts.isPropertyAccessExpression(parent) ||
      ts.isElementAccessExpression(parent)
        ? parent
        : name;
    const call = access.parent;
    if (!ts.isCallExpression(call) || call.expression !== access) return true;
    return isWaitable(this.checker.getTypeAtLocation(call)) && !isDropped(call);
  }
}
