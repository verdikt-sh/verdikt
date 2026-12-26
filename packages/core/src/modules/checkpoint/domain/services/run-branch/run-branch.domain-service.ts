import { Injectable } from "@nestjs/common";

export interface RunBranchInput {
  branch: string;
  number: number;
  ofRuns: ReadonlySet<string>;
  taken: readonly string[];
}

const RUN_ENDING = /-run-\d+$/u;

function clashes(wanted: string, existing: string): boolean {
  return (
    wanted === existing ||
    wanted.startsWith(`${existing}/`) ||
    existing.startsWith(`${wanted}/`)
  );
}

@Injectable()
export class RunBranchDomainService {
  public next({ branch, number, ofRuns, taken }: RunBranchInput): string {
    const first = branch.replace(RUN_ENDING, "");
    const base = ofRuns.has(first) ? first : branch;
    const existing = taken.map((name) => name.toLowerCase());
    let next = number;
    while (
      existing.some((name) =>
        clashes(this.named(base, next).toLowerCase(), name),
      )
    ) {
      next += 1;
    }
    return this.named(base, next);
  }

  private named(base: string, number: number): string {
    return `${base}-run-${String(number)}`;
  }
}
