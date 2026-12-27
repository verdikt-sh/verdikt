import { posix } from "node:path";

import { Injectable } from "@nestjs/common";
import { comparePaths } from "@repo/core/libs/paths/path-order";
import type {
  ToolFileContent,
  ToolHelper,
} from "@repo/core/modules/tool/domain/tool/tool.types";

const TRUST_PREFIX = "tool:";
const HELPER_START = "_";
const PACKAGES = "packages";
const ROOT = ".";
const SHORTEST_RULE = 3;
const TITLED = /^-{3,} [^\n]*\n/u;
const RULES = /^-+/gmu;
const CLIMBS = /(?<!\.)(?:\.\.\/+)+(?:\.\.(?![\w.]))?/gu;

const NOT_SHOWN = {
  packages:
    "a folder of installed packages, which can change without asking again",
  link: "a symbolic link out of the tools folder",
  "not-text": "not UTF-8 text",
  "too-big": "over 256 KiB",
  unreadable: "unreadable",
} as const;

export interface ShownScript {
  path: string;
  content: string;
}

interface LoadingScript extends ShownScript {
  real: string;
  helpers: readonly ToolHelper[];
}

interface ComparedLine {
  change: "same" | "added" | "removed";
  text: string;
}

interface NumberedLine extends ComparedLine {
  before: number | null;
  after: number | null;
}

interface FileInText {
  text: string;
  isLast: boolean;
}

type HelpersByFolder = ReadonlyMap<string, readonly ToolHelper[]>;

@Injectable()
export class ToolApprovalDomainService {
  public scriptOf(name: string): string {
    return `${TRUST_PREFIX}${name}`;
  }

  public nameOf(script: string): string | null {
    return script.startsWith(TRUST_PREFIX)
      ? script.slice(TRUST_PREFIX.length)
      : null;
  }

  public byFolder(helpers: readonly ToolHelper[]): HelpersByFolder {
    return Map.groupBy(helpers, (helper) => this.folderServedBy(helper));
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

  public ownFilesIn(helpers: readonly ToolHelper[]): string[] {
    return helpers
      .filter((helper) => !this.isPackages(helper))
      .map(({ path }) => path);
  }

  public textOf(script: ShownScript, helpers: readonly ToolHelper[]): string {
    return this.textWith(helpers)(script);
  }

  public scriptIn(text: string): string {
    return TITLED.test(text) ? text.slice(text.indexOf("\n") + 1) : text;
  }

  public textWith(
    helpers: readonly ToolHelper[],
  ): (script: ShownScript) => string {
    const longestShown = Math.max(
      0,
      ...helpers.map(({ read }) =>
        read.kind === "text" ? this.longestRule(read.content) : 0,
      ),
    );
    const shown = new Map<string, string>();
    return ({ path, content }) => {
      const longest = Math.max(this.longestRule(content), longestShown);
      const rule = "-".repeat(Math.max(SHORTEST_RULE, longest + 1));
      const below = shown.get(rule) ?? this.belowOf(helpers, rule);
      shown.set(rule, below);
      return `${this.titleOf(path, rule)}\n${content}${below}`;
    };
  }

  public reachOf(script: LoadingScript): {
    holdsMore: boolean;
    loadsOutside: boolean;
  } {
    return {
      holdsMore: script.helpers.length > 0,
      loadsOutside: this.loadsOutside(script),
    };
  }

  private loadsOutside({
    path,
    real,
    content,
    helpers,
  }: LoadingScript): boolean {
    return (
      this.climbsOut(
        content,
        Math.min(this.depthOf(path), this.depthOf(real)),
      ) ||
      helpers.some(
        ({ path: helper, read }) =>
          read.kind === "text" &&
          this.climbsOut(read.content, this.depthOf(helper)),
      )
    );
  }

  private climbsOut(content: string, depth: number): boolean {
    return [...content.matchAll(CLIMBS)].some(
      ([climb]) => climb.split("..").length - 1 > depth,
    );
  }

  private depthOf(path: string): number {
    return path.split("/").length - 1;
  }

  private belowOf(helpers: readonly ToolHelper[], rule: string): string {
    return helpers
      .map(
        ({ path, read }) =>
          `\n${this.titleOf(path, rule)}\n${this.shownOf(read, rule)}`,
      )
      .join("");
  }

  private titleOf(path: string, rule: string): string {
    return `${rule} ${JSON.stringify(path).slice(1, -1)}`;
  }

  public closed<Diff extends { lines: NumberedLine[] }>(
    diff: Diff | null,
  ): (Diff & { files: string[] }) | null {
    return (
      diff && {
        ...diff,
        lines: this.changedIn(diff.lines),
        files: this.changedFilesIn(diff.lines),
      }
    );
  }

  private changedFilesIn(lines: readonly ComparedLine[]): string[] {
    const before = this.filesIn(
      lines.filter(({ change }) => change !== "added"),
    );
    const after = this.filesIn(
      lines.filter(({ change }) => change !== "removed"),
    );
    return [...new Set([...after.keys(), ...before.keys()])].filter(
      (name) => !this.isSameFile(before.get(name), after.get(name)),
    );
  }

  private isSameFile(
    before: FileInText | undefined,
    after: FileInText | undefined,
  ): boolean {
    if (before === undefined || after === undefined) return false;
    return before.isLast === after.isLast
      ? before.text === after.text
      : this.withoutGapBelow(before) === this.withoutGapBelow(after);
  }

  private withoutGapBelow({ text, isLast }: FileInText): string {
    return isLast ? text : text.replace(/\n$/u, "");
  }

  private filesIn(version: readonly ComparedLine[]): Map<string, FileInText> {
    const titles = this.titlesIn(version);
    const starts = version.flatMap((line, index) =>
      titles.has(line) ? [index] : [],
    );
    return new Map(
      starts.map((start, index) => {
        const end = starts[index + 1];
        const [title = "", first, ...rest] = version
          .slice(start, end)
          .map(({ text }) => text);
        const rule = title.slice(0, title.indexOf(" "));
        const isHidden = first?.startsWith(`${rule} not shown: `) ?? false;
        const shown = isHidden ? first?.replace(rule, "\n") : first;
        return [
          title.slice(rule.length + 1),
          {
            text: (shown === undefined ? [] : [shown, ...rest]).join("\n"),
            isLast: end === undefined,
          },
        ];
      }),
    );
  }

  private changedIn(lines: readonly NumberedLine[]): NumberedLine[] {
    const titles = this.titlesOnBoth(lines);
    const files: NumberedLine[][] = [];
    this.withoutGaps(lines, titles).forEach((line) => {
      const file = files.at(-1);
      if (file === undefined || titles.has(line)) files.push([line]);
      else file.push(line);
    });
    const [title] = lines;
    const isNamedAsBefore = title?.change === "same";
    return files
      .filter((file) => file.some(({ change }) => change !== "same"))
      .flat()
      .filter((line) => !isNamedAsBefore || line !== title)
      .map((line) => (isNamedAsBefore ? this.numberedFromScript(line) : line));
  }

  private numberedFromScript(line: NumberedLine): NumberedLine {
    return {
      ...line,
      before: line.before && line.before - 1,
      after: line.after && line.after - 1,
    };
  }

  private withoutGaps(
    lines: readonly NumberedLine[],
    titles: ReadonlySet<ComparedLine>,
  ): NumberedLine[] {
    return lines.filter((line, index) => {
      const next = lines[index + 1];
      const isGap =
        line.change === "same" &&
        line.text === "" &&
        next !== undefined &&
        titles.has(next);
      return !isGap;
    });
  }

  private titlesOnBoth(lines: readonly ComparedLine[]): Set<ComparedLine> {
    const before = this.titlesIn(
      lines.filter(({ change }) => change !== "added"),
    );
    const after = this.titlesIn(
      lines.filter(({ change }) => change !== "removed"),
    );
    return new Set(lines.filter((line) => before.has(line) && after.has(line)));
  }

  private titlesIn(version: readonly ComparedLine[]): Set<ComparedLine> {
    const rules = version.map(({ text }) => this.longestRule(text));
    const longest = rules.reduce((most, rule) => Math.max(most, rule), 0);
    const hidden = `${"-".repeat(longest)} not shown: `;
    return new Set(
      longest < SHORTEST_RULE
        ? []
        : version.filter(
            ({ text }, index) =>
              rules[index] === longest &&
              !(rules[index - 1] === longest && text.startsWith(hidden)),
          ),
    );
  }

  private folderServedBy(helper: ToolHelper): string {
    const segments = helper.path.split("/");
    const at = segments.findIndex((segment) =>
      segment.startsWith(HELPER_START),
    );
    if (at === -1 && this.isPackages(helper)) {
      return posix.dirname(helper.path);
    }
    return at <= 0 ? ROOT : segments.slice(0, at).join("/");
  }

  private isPackages({ read }: ToolHelper): boolean {
    return read.kind === "hidden" && read.why === PACKAGES;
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
