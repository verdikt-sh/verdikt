import { changeAt } from "./change-card.js";
import { frontmatterOf } from "./frontmatter.js";
import { markdownParser } from "./markdown-parser.js";
import type { AnchorUnit } from "./quote-anchor.js";
import { type Group, groupsOf, isDiagram, languageOf } from "./tokens.js";
import { unitsOf } from "./units.js";

const markdown = markdownParser();

export function blockUnits({ first, tokens }: Group): AnchorUnit[] {
  return first.type === "fence" && isDiagram(languageOf(first))
    ? []
    : unitsOf(tokens);
}

export function documentUnits(text: string): (readonly AnchorUnit[])[] {
  const groups = groupsOf(markdown.parse(frontmatterOf(text).body, {}));
  const blocks: (readonly AnchorUnit[])[] = [];
  for (let index = 0; index < groups.length;) {
    const group = groups[index];
    if (group === undefined) break;
    const change = changeAt(groups, index);
    blocks.push(change?.units ?? blockUnits(group));
    index = change?.next ?? index + 1;
  }
  return blocks;
}
