import type { PathOfFile } from "~/lib/dropped-file";
import type { PromptEdit } from "~/lib/skill-tokens";

export type DroppedPaths = { paths: string[]; missing: number };

const BLANK = /\s/;
const ENDS_WITH_BLANK = /\s$/;

function quoted(path: string): string {
  return BLANK.test(path) ? `"${path}"` : path;
}

export function pathsOf(
  files: readonly File[],
  pathOfFile: PathOfFile,
): DroppedPaths {
  const paths: string[] = [];
  for (const file of files) {
    const path = pathOfFile(file);
    if (path !== null) {
      paths.push(path);
    }
  }
  return { paths, missing: files.length - paths.length };
}

export function withPaths(draft: string, paths: readonly string[]): PromptEdit {
  const before = draft === "" || ENDS_WITH_BLANK.test(draft) ? "" : " ";
  const text = `${draft}${before}${paths.map(quoted).join(" ")} `;
  return { text, caret: text.length };
}
