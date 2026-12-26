import { Injectable } from "@nestjs/common";

export type RunBranchKind = "run" | "restart" | "back";

export interface RunBranchInput {
  kind: RunBranchKind;
  branch: string;
  number: number;
  ofRuns: ReadonlySet<string>;
  taken: readonly string[];
}

const RUN_ENDING = /-run-\d+$/u;

const RETURN_ENDING = /-(?:restart|back)-\d+$/u;

function clashes(wanted: string, existing: string): boolean {
  return (
    wanted === existing ||
    wanted.startsWith(`${existing}/`) ||
    existing.startsWith(`${wanted}/`)
  );
}

@Injectable()
export class RunBranchDomainService {
  public next({ kind, branch, number, ofRuns, taken }: RunBranchInput): string {
    const own = this.beforeReturns(branch, new Set([...ofRuns, ...taken]));
    const first = own.replace(RUN_ENDING, "");
    const base = kind === "run" && ofRuns.has(first) ? first : own;
    const existing = taken.map((name) => name.toLowerCase());
    const named = (nth: number): string => `${base}-${kind}-${String(nth)}`;
    let next = number;
    while (existing.some((name) => clashes(named(next).toLowerCase(), name))) {
      next += 1;
    }
    return named(next);
  }

  private beforeReturns(branch: string, known: ReadonlySet<string>): string {
    const before = branch.replace(RETURN_ENDING, "");
    return before !== branch && known.has(before)
      ? this.beforeReturns(before, known)
      : branch;
  }
}
