import type { LineRange } from "~/features/reader/lib/line-range";

const COMMENT = /^(?:#|\/\/)/u;

const RULE = /^(?:#|\/\/) ?(?:secrets|confirm):/u;

export function toolRulesOf(source: string): LineRange | null {
  const lines = source.split("\n");
  const after = lines.findIndex((line) => !COMMENT.test(line));
  const header = after === -1 ? lines : lines.slice(0, after);
  const rules = header.flatMap((line, index) =>
    RULE.test(line) ? [index + 1] : [],
  );
  const from = rules.at(0);
  const to = rules.at(-1);
  return from === undefined || to === undefined ? null : { from, to };
}
