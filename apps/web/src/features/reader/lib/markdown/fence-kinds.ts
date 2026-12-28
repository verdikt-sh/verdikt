import { isDiagram } from "@repo/passage/tokens";

export type FenceKind = "code" | "tree" | "diagram";

export type Fence = { language: string; code: string };

const PLAIN = new Set(["", "text"]);

const TREE_GLYPHS = /[├└│]/;

const TREE_LINE_IN_DIFF = /^[+-]?\s*[├└│]/m;

const SIGNED_LINE = /^[+-]/m;

export function fenceKindOf(fence: Fence): FenceKind {
  if (isDiagram(fence.language)) return "diagram";
  return drawsTree(fence) ? "tree" : "code";
}

export function treeLanguageOf(code: string): string {
  return SIGNED_LINE.test(code) ? "diff" : "text";
}

function drawsTree({ language, code }: Fence): boolean {
  if (language === "diff") return TREE_LINE_IN_DIFF.test(code);
  return PLAIN.has(language) && TREE_GLYPHS.test(code);
}
