import { Injectable } from "@nestjs/common";
import type { FlowOrigin } from "@repo/core/modules/flow/domain/flow/flow-origin.types";
import type { Flow } from "@repo/core/modules/flow/domain/flow/flow.types";
import { LocalCopyDomainService } from "@repo/core/modules/flow/domain/services/local-copy/local-copy.domain-service";
import type { SkillPick } from "@repo/core/modules/flow/domain/skill-pick/skill-pick.types";
import { SkillReferenceVO } from "@repo/core/modules/flow/domain/skill-reference/skill-reference.vo";
import {
  type FrozenSkill,
  type FrozenSkills,
  SkillService,
  type SkillShelf,
  type SkillVersion,
  type UnreadSkill,
} from "@repo/core/modules/skill/skill.service";

export interface FlowSkills {
  versions: SkillVersion[];
  frozen: FrozenSkill[];
  refusal: string | null;
  unread: ReadonlySet<string>;
}

export interface FlowSkillsInput {
  flow: Flow;
  origin: Pick<FlowOrigin, "skills" | "shelves">;
  picks: readonly SkillPick[];
}

const REFUSALS: Readonly<Record<UnreadSkill["reason"], string>> = {
  missing: "it is not there any more",
  unreadable: "its folder cannot be read",
  "too-big": "its folder is over 64 MB or 5,000 files",
};

function refusalOf({ skill, reason }: UnreadSkill): string {
  return `Verdikt cannot keep the skill /${skill} for this run: ${REFUSALS[reason]}.`;
}

function pickRefusalOf(unread: UnreadSkill): string {
  return unread.reason === "missing"
    ? `There is no skill /${unread.skill} to run here: pick another one.`
    : refusalOf(unread);
}

function shelvesFor(
  { level }: SkillPick,
  shelves: readonly SkillShelf[],
): SkillShelf[] {
  const all: SkillShelf[] = shelves.some((shelf) => shelf.level === "personal")
    ? [...shelves]
    : [...shelves, { level: "personal" }];
  return level === null ? all : all.filter((shelf) => shelf.level === level);
}

@Injectable()
export class SkillFreezeService {
  public constructor(
    private readonly skills: SkillService,
    private readonly localCopies: LocalCopyDomainService,
  ) {}

  public async frozenOf({
    flow,
    origin,
    picks,
  }: FlowSkillsInput): Promise<FlowSkills> {
    const steps = (flow.definition?.steps ?? []).filter(
      (step) => step.kind === "skill",
    );
    const called = new Set(
      steps
        .map(({ skill }) => skill)
        .filter((skill) => new SkillReferenceVO({ skill }).isWritten()),
    );
    const written = new Set(this.localCopies.skillsRunBy(flow.definition));
    const anyOffered = steps.some(({ foreach }) => foreach !== null);
    const [named, picked] = await Promise.all([
      this.skills.frozen({
        names: [...called, ...(anyOffered ? origin.skills : [])],
        shelves: origin.shelves,
      }),
      this.pickedOf(picks, origin.shelves),
    ]);
    const ofPicks = new Set(picked.skills.map(({ skill }) => skill));
    const frozen = [
      ...picked.skills,
      ...named.skills.filter(({ skill }) => !ofPicks.has(skill)),
    ];
    const refused = named.unread.find(({ skill }) => called.has(skill)) ?? null;
    const [gone] = picked.unread;
    return {
      versions: frozen.map(({ skill, level, digest }) => ({
        skill,
        level,
        digest,
      })),
      frozen,
      unread: new Set(
        named.unread
          .map(({ skill }) => skill)
          .filter((skill) => !ofPicks.has(skill)),
      ),
      refusal:
        (refused === null ? null : refusalOf(refused)) ??
        (gone === undefined ? null : pickRefusalOf(gone)) ??
        this.clashOf([
          ...named.skills.filter(({ skill }) => written.has(skill)),
          ...picked.skills,
        ]),
    };
  }

  private async pickedOf(
    picks: readonly SkillPick[],
    shelves: readonly SkillShelf[],
  ): Promise<FrozenSkills> {
    const read = await Promise.all(
      picks.map((pick) =>
        this.skills.frozen({
          names: [pick.skill],
          shelves: shelvesFor(pick, shelves),
        }),
      ),
    );
    return {
      skills: read.flatMap(({ skills }) => skills),
      unread: read.flatMap(({ unread }) => unread),
    };
  }

  private clashOf(run: readonly FrozenSkill[]): string | null {
    const clash =
      run.find((one, at) =>
        run.slice(0, at).some(({ skill, digest }) => {
          return skill === one.skill && digest !== one.digest;
        }),
      ) ?? null;
    return clash === null
      ? null
      : `/${clash.skill} is two different skills in this run, one of this repo and one of yours: pick the other one, or rename one.`;
  }
}
