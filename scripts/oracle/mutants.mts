import ts from "@typescript/typescript6";

export interface Mutant {
  id: number;
  line: number;
  column: number;
  operator: string;
  original: string;
  replacement: string;
  start: number;
  end: number;
}

type Change = Omit<Mutant, "id" | "line" | "column">;

type Rule = (node: ts.Node, source: ts.SourceFile) => Change[];

const BINARY_SWAPS: Readonly<Record<string, readonly string[]>> = {
  "===": ["!=="],
  "!==": ["==="],
  "==": ["!="],
  "!=": ["=="],
  "<": ["<=", ">="],
  "<=": ["<", ">"],
  ">": [">=", "<="],
  ">=": [">", "<"],
  "&&": ["||"],
  "||": ["&&"],
  "??": ["&&"],
  "+": ["-"],
  "-": ["+"],
  "*": ["/"],
  "/": ["*"],
};

function change(
  operator: string,
  node: ts.Node,
  source: ts.SourceFile,
  replacement: string,
): Change {
  const start = node.getStart(source);
  return {
    operator,
    original: source.text.slice(start, node.end),
    replacement,
    start,
    end: node.end,
  };
}

const binaryOperator: Rule = (node, source) => {
  if (!ts.isBinaryExpression(node)) return [];
  const token = node.operatorToken;
  const swaps = (BINARY_SWAPS[token.getText(source)] ?? []).map((swap) =>
    change("binary operator", token, source, swap),
  );
  return token.kind === ts.SyntaxKind.QuestionQuestionToken
    ? [
        ...swaps,
        change(
          "nullish fallback dropped",
          node,
          source,
          node.left.getText(source),
        ),
      ]
    : swaps;
};

const negation: Rule = (node, source) =>
  ts.isPrefixUnaryExpression(node) &&
  node.operator === ts.SyntaxKind.ExclamationToken
    ? [change("negation dropped", node, source, node.operand.getText(source))]
    : [];

const LITERAL_FLIPS: Readonly<Partial<Record<ts.SyntaxKind, string>>> = {
  [ts.SyntaxKind.TrueKeyword]: "false",
  [ts.SyntaxKind.FalseKeyword]: "true",
  [ts.SyntaxKind.NullKeyword]: "undefined",
};

const literal: Rule = (node, source) => {
  const flipped = LITERAL_FLIPS[node.kind];
  return flipped === undefined
    ? []
    : [change("literal", node, source, flipped)];
};

function nextNumber(value: number): number {
  if (value === 0) return 1;
  if (value === 1) return 0;
  return value + 1;
}

const numeric: Rule = (node, source) =>
  ts.isNumericLiteral(node)
    ? [change("number", node, source, String(nextNumber(Number(node.text))))]
    : [];

function isPropertyName(node: ts.Node): boolean {
  const owner = node.parent;
  return (
    (ts.isPropertyAssignment(owner) ||
      ts.isPropertyDeclaration(owner) ||
      ts.isMethodDeclaration(owner)) &&
    owner.name === node
  );
}

const string: Rule = (node, source) =>
  ts.isStringLiteral(node) && !isPropertyName(node)
    ? [change("string", node, source, node.text === "" ? '"mutated"' : '""')]
    : [];

function conditionOf(node: ts.Node): ts.Expression | null {
  if (ts.isIfStatement(node)) return node.expression;
  if (ts.isConditionalExpression(node)) return node.condition;
  return null;
}

const condition: Rule = (node, source) => {
  const tested = conditionOf(node);
  return tested === null
    ? []
    : [
        change("condition", tested, source, "true"),
        change("condition", tested, source, "false"),
      ];
};

const optionalChaining: Rule = (node, source) =>
  ts.isPropertyAccessExpression(node) && node.questionDotToken !== undefined
    ? [change("optional chaining", node.questionDotToken, source, ".")]
    : [];

const statementRemoved: Rule = (node, source) =>
  ts.isExpressionStatement(node) && ts.isBlock(node.parent)
    ? [change("statement removed", node, source, ";")]
    : [];

function isFunctionBody(node: ts.Block): boolean {
  const owner = node.parent;
  return (
    ts.isMethodDeclaration(owner) ||
    ts.isFunctionDeclaration(owner) ||
    ts.isGetAccessorDeclaration(owner) ||
    ts.isArrowFunction(owner)
  );
}

const bodyEmptied: Rule = (node, source) =>
  ts.isBlock(node) && isFunctionBody(node) && node.statements.length > 0
    ? [change("body emptied", node, source, "{}")]
    : [];

const DROPPED_CALLS: ReadonlySet<string> = new Set([
  "trim",
  "trimEnd",
  "trimStart",
  "toLowerCase",
  "toUpperCase",
  "slice",
  "filter",
  "toSorted",
  "toReversed",
  "flat",
]);

const SWAPPED_CALLS: Readonly<Record<string, string>> = {
  some: "every",
  every: "some",
  min: "max",
  max: "min",
  startsWith: "endsWith",
  endsWith: "startsWith",
};

const methodCall: Rule = (node, source) => {
  if (
    !ts.isCallExpression(node) ||
    !ts.isPropertyAccessExpression(node.expression)
  ) {
    return [];
  }
  const { expression: receiver, name } = node.expression;
  const swap = Object.hasOwn(SWAPPED_CALLS, name.text)
    ? SWAPPED_CALLS[name.text]
    : undefined;
  return [
    ...(DROPPED_CALLS.has(name.text)
      ? [change("call dropped", node, source, receiver.getText(source))]
      : []),
    ...(swap === undefined
      ? []
      : [change("method swapped", name, source, swap)]),
  ];
};

const REGEX_EDITS: readonly (readonly [RegExp, string])[] = [
  [/^\/\^/u, "/"],
  [/\$(?=\/[a-z]*$)/u, ""],
  [/(?<!\\)\+/u, "*"],
  [/(?<![\\(])\*/u, "+"],
  [/(?<![\\(+*?])\?(?![:=!<])/u, ""],
  [/\[\^/u, "["],
  [/\\s/u, "\\S"],
  [/\\d/u, "\\D"],
];

function isValidRegex(written: string): boolean {
  const end = written.lastIndexOf("/");
  if (end <= 1) return false;
  try {
    RegExp(written.slice(1, end), written.slice(end + 1));
    return true;
  } catch {
    return false;
  }
}

const regex: Rule = (node, source) => {
  if (!ts.isRegularExpressionLiteral(node)) return [];
  const edited = REGEX_EDITS.map(([from, to]) =>
    node.text.replace(from, () => to),
  );
  return [...new Set(edited)]
    .filter((text) => text !== node.text && isValidRegex(text))
    .map((text) => change("regex", node, source, text));
};

const RULES: readonly Rule[] = [
  binaryOperator,
  negation,
  literal,
  numeric,
  string,
  condition,
  optionalChaining,
  statementRemoved,
  bodyEmptied,
  methodCall,
  regex,
];

function isOutsideRuntime(node: ts.Node): boolean {
  return (
    ts.isTypeNode(node) ||
    ts.isImportDeclaration(node) ||
    ts.isExportDeclaration(node) ||
    ts.isInterfaceDeclaration(node) ||
    ts.isTypeAliasDeclaration(node) ||
    ts.isDecorator(node)
  );
}

export function mutantsOf(fileName: string, text: string): Mutant[] {
  const source = ts.createSourceFile(
    fileName,
    text,
    ts.ScriptTarget.Latest,
    true,
  );
  const found: Change[] = [];
  const visit = (node: ts.Node): void => {
    if (isOutsideRuntime(node)) return;
    for (const rule of RULES) found.push(...rule(node, source));
    ts.forEachChild(node, visit);
  };
  visit(source);

  return found
    .toSorted((a, b) => a.start - b.start || a.end - b.end)
    .map((mutant, index) => {
      const { line, character } = source.getLineAndCharacterOfPosition(
        mutant.start,
      );
      return {
        ...mutant,
        id: index + 1,
        line: line + 1,
        column: character + 1,
      };
    });
}

export function applyMutant(text: string, mutant: Mutant): string {
  return (
    text.slice(0, mutant.start) + mutant.replacement + text.slice(mutant.end)
  );
}
