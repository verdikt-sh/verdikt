import { Injectable } from "@nestjs/common";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type {
  FlowSnapshot,
  SnapshotSkillStep,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import { StepDefinitionVO } from "@repo/core/modules/flow/domain/step-definition/step-definition.vo";
import type { SkillVersion } from "@repo/core/modules/skill/domain/skill/skill-version.types";

export interface FlowsCompared {
  run: FlowRunAggregate;
  next: FlowSnapshot;
}

function digestOf(
  versions: readonly SkillVersion[],
  skill: string,
): string | null {
  return versions.find((version) => version.skill === skill)?.digest ?? null;
}

interface VersionPair {
  before: readonly SkillVersion[];
  after: readonly SkillVersion[];
}

function sameSkill({ before, after }: VersionPair, skill: string): boolean {
  const one = digestOf(before, skill);
  const other = digestOf(after, skill);
  return one === null || other === null || one === other;
}

function serversOf(step: SnapshotStep): ReadonlySet<string> {
  const steps = step.kind === "flow" ? step.flow.steps : [step];
  return new Set(
    steps.flatMap((one) =>
      one.kind === "skill" ? one.mcp.map(({ name }) => name) : [],
    ),
  );
}

function sameCode(
  { run, next }: FlowsCompared,
  servers: ReadonlySet<string>,
): boolean {
  const after = next.launch?.serverCode ?? [];
  return (run.snapshot.launch?.serverCode ?? [])
    .filter(({ server }) => servers.has(server))
    .every(({ server, path, fingerprint }) =>
      after.every(
        (code) =>
          code.server !== server ||
          code.path !== path ||
          code.fingerprint === fingerprint,
      ),
    );
}

@Injectable()
export class StepComparisonDomainService {
  public constructor(private readonly overrides: ItemOverrideDomainService) {}

  public isSame(
    { run, next }: FlowsCompared,
    { before, after }: { before: SnapshotStep; after: SnapshotStep },
  ): boolean {
    if (
      !new StepDefinitionVO({ step: before }).isSameAs(
        new StepDefinitionVO({ step: after }),
      ) ||
      !sameCode({ run, next }, serversOf(before))
    ) {
      return false;
    }
    if (before.kind === "flow" && after.kind === "flow") {
      const versions = {
        before: before.flow.skillVersions,
        after: after.flow.skillVersions,
      };
      return before.flow.steps.every(
        (step) =>
          step.kind !== "skill" ||
          this.skillsOfAnyItem(step, versions).every((skill) =>
            sameSkill(versions, skill),
          ),
      );
    }
    return (
      before.kind !== "skill" ||
      this.skillsPlayed(run, before).every((skill) =>
        sameSkill(
          { before: run.snapshot.skillVersions, after: next.skillVersions },
          skill,
        ),
      )
    );
  }

  private skillsPlayed(
    run: FlowRunAggregate,
    step: SnapshotSkillStep,
  ): string[] {
    const items = run.steps.filter(
      ({ stepId, item }) => stepId === step.id && item !== null,
    );
    if (items.length === 0) {
      return this.skillsOfAnyItem(step, {
        before: run.snapshot.skillVersions,
        after: [],
      });
    }
    return items.map(
      ({ item }) => this.overrides.applied(step, item?.value ?? null).skill,
    );
  }

  private skillsOfAnyItem(
    step: SnapshotSkillStep,
    { before }: VersionPair,
  ): string[] {
    return step.foreach === null
      ? [step.skill]
      : before.map(({ skill }) => skill);
  }
}
