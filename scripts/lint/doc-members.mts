import ts from "@typescript/typescript6";

export type MemberProblem = { file: string; line: number; reason: string };

type Doc = { file: string; text: string };
type Shape = { names: Set<string>; bases: Set<string>; open: boolean };
type Presence = "there" | "gone" | "undeclared" | "unsure";

const REFERENCE = /`([A-Z]\w*)\.([a-z_]\w*|[A-Z]\w*)[^`\n]*`/g;
const DECLARED = /\b(?:class|interface|enum|type)\s+([A-Z]\w*)/g;
const ROLE =
  /(?:Service|Port|Adapter|Aggregate|Repository|Entity|VO|Client|Module)$/;

function nameOf(name: ts.PropertyName | ts.BindingName): string | null {
  return ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : null;
}

function keptByConstructor(member: ts.ClassElement): string[] {
  if (!ts.isConstructorDeclaration(member)) return [];
  return member.parameters
    .filter((parameter) => ts.isParameterPropertyDeclaration(parameter, member))
    .flatMap(({ name }) => nameOf(name) ?? []);
}

function readMembers(
  shape: Shape,
  members: readonly (ts.ClassElement | ts.TypeElement | ts.EnumMember)[],
): void {
  for (const member of members) {
    const name = member.name === undefined ? null : nameOf(member.name);
    if (name !== null) shape.names.add(name);
    if (ts.isClassElement(member))
      for (const kept of keptByConstructor(member)) shape.names.add(kept);
  }
}

function readBase(
  shape: Shape,
  name: ts.Node,
  typeArguments: ts.NodeArray<ts.TypeNode> | undefined,
): void {
  if (ts.isIdentifier(name) && typeArguments === undefined)
    shape.bases.add(name.text);
  else shape.open = true;
}

function readType(shape: Shape, type: ts.TypeNode): void {
  if (ts.isTypeLiteralNode(type)) readMembers(shape, type.members);
  else if (ts.isIntersectionTypeNode(type))
    for (const part of type.types) readType(shape, part);
  else if (ts.isTypeReferenceNode(type))
    readBase(shape, type.typeName, type.typeArguments);
  else shape.open = true;
}

function shapeOf(node: ts.Node, name: string): Shape | null {
  const shape: Shape = { names: new Set(), bases: new Set(), open: false };
  if (ts.isTypeAliasDeclaration(node) && node.name.text === name) {
    readType(shape, node.type);
    return shape;
  }
  if (ts.isEnumDeclaration(node) && node.name.text === name) {
    readMembers(shape, node.members);
    return shape;
  }
  if (
    (ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node)) &&
    node.name?.text === name
  ) {
    readMembers(shape, node.members);
    for (const clause of node.heritageClauses ?? [])
      if (clause.token === ts.SyntaxKind.ExtendsKeyword)
        for (const base of clause.types)
          readBase(shape, base.expression, base.typeArguments);
    return shape;
  }
  return null;
}

class Declarations {
  readonly #sources: readonly string[];
  readonly #declaring = new Map<string, Set<number>>();
  readonly #parsed = new Map<number, ts.SourceFile>();

  public constructor(sources: readonly string[]) {
    this.#sources = sources;
    for (const [index, source] of sources.entries())
      for (const [, name = ""] of source.matchAll(DECLARED))
        this.#declaring.set(
          name,
          (this.#declaring.get(name) ?? new Set()).add(index),
        );
  }

  public look(
    name: string,
    member: string,
    seen = new Set<string>(),
  ): Presence {
    if (seen.has(name)) return "gone";
    seen.add(name);
    const shapes = this.#shapesOf(name);
    if (shapes.length === 0) return "undeclared";
    if (shapes.some(({ names }) => names.has(member))) return "there";
    const inherited = shapes
      .flatMap(({ bases }) => [...bases])
      .map((base) => this.look(base, member, seen));
    if (inherited.includes("there")) return "there";
    return shapes.some(({ open }) => open) ||
      inherited.some((base) => base !== "gone")
      ? "unsure"
      : "gone";
  }

  #shapesOf(name: string): Shape[] {
    return [...(this.#declaring.get(name) ?? [])].flatMap((index) =>
      this.#fileAt(index).statements.flatMap((node) => {
        const shape = shapeOf(node, name);
        return shape === null ? [] : [shape];
      }),
    );
  }

  #fileAt(index: number): ts.SourceFile {
    const parsed =
      this.#parsed.get(index) ??
      ts.createSourceFile(
        `${index}.ts`,
        this.#sources[index] ?? "",
        ts.ScriptTarget.Latest,
      );
    this.#parsed.set(index, parsed);
    return parsed;
  }
}

export function checkMembers(
  docs: readonly Doc[],
  sources: readonly string[],
): { checked: number; problems: MemberProblem[] } {
  const declarations = new Declarations(sources);
  const problems: MemberProblem[] = [];
  let checked = 0;
  for (const { file, text } of docs)
    for (const [index, content] of text.split("\n").entries())
      for (const [, name = "", member = ""] of content.matchAll(REFERENCE)) {
        const presence = declarations.look(name, member);
        if (presence === "unsure") continue;
        if (presence === "undeclared" && !ROLE.test(name)) continue;
        checked += 1;
        if (presence === "there") continue;
        problems.push({
          file,
          line: index + 1,
          reason:
            presence === "undeclared"
              ? `\`${name}.${member}\`: no code declares ${name}`
              : `\`${name}.${member}\`: ${name} has no such member`,
        });
      }
  return { checked, problems };
}
