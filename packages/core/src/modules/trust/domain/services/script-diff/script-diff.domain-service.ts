import { Injectable } from "@nestjs/common";

export type ScriptDiffChange = "same" | "added" | "removed";

export interface ScriptDiffLine {
  change: ScriptDiffChange;
  before: number | null;
  after: number | null;
  text: string;
}

export interface ScriptDiff {
  added: number;
  removed: number;
  lines: ScriptDiffLine[];
}

interface Side {
  lines: readonly string[];
  from: number;
  to: number;
}

const COMPARED_LINES = 2000;

function linesOf(content: string): string[] {
  return content.match(/[^\n]*\n|[^\n]+$/gu) ?? [];
}

function textOf(line: string): string {
  return line.replace(/\r?\n$|\r$/u, "");
}

@Injectable()
export class ScriptDiffDomainService {
  public between(before: string, after: string): ScriptDiff {
    const old = linesOf(before);
    const next = linesOf(after);
    let start = 0;
    while (
      start < old.length &&
      start < next.length &&
      old[start] === next[start]
    ) {
      start += 1;
    }
    let oldEnd = old.length;
    let nextEnd = next.length;
    while (
      oldEnd > start &&
      nextEnd > start &&
      old[oldEnd - 1] === next[nextEnd - 1]
    ) {
      oldEnd -= 1;
      nextEnd -= 1;
    }
    const lines = [
      ...old
        .slice(0, start)
        .map((_, index) => this.same(old, { before: index, after: index })),
      ...this.middle(
        { lines: old, from: start, to: oldEnd },
        { lines: next, from: start, to: nextEnd },
      ),
      ...old
        .slice(oldEnd)
        .map((_, index) =>
          this.same(old, { before: oldEnd + index, after: nextEnd + index }),
        ),
    ];
    return {
      added: lines.filter((line) => line.change === "added").length,
      removed: lines.filter((line) => line.change === "removed").length,
      lines,
    };
  }

  private middle(old: Side, next: Side): ScriptDiffLine[] {
    const oldCount = old.to - old.from;
    const nextCount = next.to - next.from;
    if (oldCount > COMPARED_LINES || nextCount > COMPARED_LINES) {
      return [...this.removed(old, old.from), ...this.added(next, next.from)];
    }
    const width = nextCount + 1;
    const common = new Uint16Array((oldCount + 1) * width);
    for (let i = oldCount - 1; i >= 0; i -= 1) {
      for (let j = nextCount - 1; j >= 0; j -= 1) {
        common[i * width + j] =
          old.lines[old.from + i] === next.lines[next.from + j]
            ? (common[(i + 1) * width + j + 1] ?? 0) + 1
            : Math.max(
                common[(i + 1) * width + j] ?? 0,
                common[i * width + j + 1] ?? 0,
              );
      }
    }
    const lines: ScriptDiffLine[] = [];
    let i = 0;
    let j = 0;
    while (i < oldCount && j < nextCount) {
      if (old.lines[old.from + i] === next.lines[next.from + j]) {
        lines.push(
          this.same(old.lines, {
            before: old.from + i,
            after: next.from + j,
          }),
        );
        i += 1;
        j += 1;
      } else if (
        (common[(i + 1) * width + j] ?? 0) >= (common[i * width + j + 1] ?? 0)
      ) {
        lines.push(
          ...this.removed({ ...old, to: old.from + i + 1 }, old.from + i),
        );
        i += 1;
      } else {
        lines.push(
          ...this.added({ ...next, to: next.from + j + 1 }, next.from + j),
        );
        j += 1;
      }
    }
    return [
      ...lines,
      ...this.removed(old, old.from + i),
      ...this.added(next, next.from + j),
    ];
  }

  private same(
    lines: readonly string[],
    { before, after }: { before: number; after: number },
  ): ScriptDiffLine {
    return {
      change: "same",
      before: before + 1,
      after: after + 1,
      text: textOf(lines[before] ?? ""),
    };
  }

  private removed(side: Side, from: number): ScriptDiffLine[] {
    return side.lines.slice(from, side.to).map((text, index) => ({
      change: "removed",
      before: from + index + 1,
      after: null,
      text: textOf(text),
    }));
  }

  private added(side: Side, from: number): ScriptDiffLine[] {
    return side.lines.slice(from, side.to).map((text, index) => ({
      change: "added",
      before: null,
      after: from + index + 1,
      text: textOf(text),
    }));
  }
}
