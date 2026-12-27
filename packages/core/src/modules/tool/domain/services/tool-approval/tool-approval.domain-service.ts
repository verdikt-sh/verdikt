import { posix } from "node:path";

import { Injectable } from "@nestjs/common";
import { comparePaths } from "@repo/core/libs/paths/path-order";
import type {
  ToolFileContent,
  ToolHelper,
} from "@repo/core/modules/tool/domain/tool/tool.types";

const TRUST_PREFIX = "tool:";
const HELPER_START = "_";
const ROOT = ".";
const SHORTEST_RULE = 3;
const RULES = /^-+/gmu;

const NOT_SHOWN = {
  link: "a symbolic link out of the tools folder",
  "not-text": "not UTF-8 text",
  "too-big": "over 256 KiB",
  unreadable: "unreadable",
} as const;

type HelpersByFolder = ReadonlyMap<string, readonly ToolHelper[]>;

@Injectable()
export class ToolApprovalDomainService {
  public scriptOf(name: string): string {
    return `${TRUST_PREFIX}${name}`;
  }

  public byFolder(helpers: readonly ToolHelper[]): HelpersByFolder {
    return Map.groupBy(helpers, ({ path }) => this.folderServedBy(path));
  }

  public helpersOf(script: string, byFolder: HelpersByFolder): ToolHelper[] {
    const found: ToolHelper[] = [];
    let folder = posix.dirname(script);
    for (;;) {
      found.push(...(byFolder.get(folder) ?? []));
      if (folder === ROOT) {
        return found.toSorted((a, b) => comparePaths(a.path, b.path));
      }
      folder = posix.dirname(folder);
    }
  }

  public textOf(script: string, helpers: readonly ToolHelper[]): string {
    return this.textWith(helpers)(script);
  }

  public textWith(helpers: readonly ToolHelper[]): (script: string) => string {
    const longestShown = Math.max(
      0,
      ...helpers.map(({ read }) =>
        read.kind === "text" ? this.longestRule(read.content) : 0,
      ),
    );
    const shown = new Map<string, string>();
    return (script) => {
      const longest = Math.max(this.longestRule(script), longestShown);
      if (helpers.length === 0 && longest < SHORTEST_RULE) {
        return script;
      }
      const rule = "-".repeat(Math.max(SHORTEST_RULE, longest + 1));
      const below = shown.get(rule) ?? this.belowOf(helpers, rule);
      shown.set(rule, below);
      return `${script}\n${below}`;
    };
  }

  private belowOf(helpers: readonly ToolHelper[], rule: string): string {
    return helpers.length === 0
      ? rule
      : helpers
          .flatMap(({ path, read }) => [
            `${rule} ${JSON.stringify(path).slice(1, -1)}`,
            this.shownOf(read, rule),
          ])
          .join("\n");
  }

  private folderServedBy(path: string): string {
    const segments = path.split("/");
    const helper = segments.findIndex((segment) =>
      segment.startsWith(HELPER_START),
    );
    return helper <= 0 ? ROOT : segments.slice(0, helper).join("/");
  }

  private longestRule(content: string): number {
    let longest = 0;
    for (const [rule] of content.matchAll(RULES)) {
      longest = Math.max(longest, rule.length);
    }
    return longest;
  }

  private shownOf(read: ToolFileContent, rule: string): string {
    if (read.kind === "text") {
      return read.content;
    }
    const digest = read.sha256 === null ? "" : `, sha256 ${read.sha256}`;
    return `${rule} not shown: ${NOT_SHOWN[read.why]}${digest}`;
  }
}
