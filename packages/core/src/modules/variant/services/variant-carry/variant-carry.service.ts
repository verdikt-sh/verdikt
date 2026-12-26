import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import {
  FlowService,
  type VariantsCarried,
} from "@repo/core/modules/flow/flow.service";
import { GitService } from "@repo/core/modules/git/git.service";
import {
  VARIANT_DISK_PORT,
  type VariantDiskPort,
} from "@repo/core/modules/variant/adapters/variant-disk/variant-disk.port";
import {
  type VariantDirPlace,
  VariantPlaceDomainService,
  type VariantStepPlace,
} from "@repo/core/modules/variant/domain/services/variant-place/variant-place.domain-service";
import {
  VariantWorkFailed,
  VariantWorkService,
} from "@repo/core/modules/variant/services/variant-work/variant-work.service";
import { VARIANT_START_FOLDER } from "@repo/sdk/variant-path";

interface PlaceMove {
  from: VariantDirPlace;
  to: VariantDirPlace;
}

@Injectable()
export class VariantCarryService implements OnModuleInit {
  public constructor(
    private readonly flows: FlowService,
    private readonly git: GitService,
    private readonly places: VariantPlaceDomainService,
    private readonly work: VariantWorkService,
    @Inject(VARIANT_DISK_PORT) private readonly disk: VariantDiskPort,
  ) {}

  public onModuleInit(): void {
    this.flows.carriesVariantsWith((carried) => this.carried(carried));
  }

  private async carried({ taskId, moves }: VariantsCarried): Promise<void> {
    const workspace = await this.work.workspaceOf(taskId);
    if (workspace === null) {
      return;
    }
    const { worktree } = workspace;
    const byRef = new Map<string, PlaceMove>();
    for (const move of moves) {
      const from = this.places.stepOf({ worktree, taskId }, move.from);
      const to = this.places.stepOf({ worktree, taskId }, move.to);
      for (const [source, target] of [
        [VARIANT_START_FOLDER, VARIANT_START_FOLDER],
        [move.from.slug, move.to.slug],
      ] as const) {
        byRef.set(this.places.refOf(to, target), {
          from: { step: from, slug: source },
          to: { step: to, slug: target },
        });
      }
    }
    const [first] = byRef.values();
    if (first !== undefined) {
      await this.cleared(first.to.step);
      await this.disk.ignoreAll(this.places.runsFolder(worktree));
    }
    for (const [ref, move] of byRef) {
      await this.copied(ref, move);
    }
  }

  private async cleared({
    worktree,
    taskId,
    key,
  }: VariantStepPlace): Promise<void> {
    const prefix = `${this.places.taskRefs(taskId)}${key}/`;
    await this.git.deleteRefs({ root: worktree, prefix });
    await this.disk.remove(`${this.places.runsFolder(worktree)}/${key}`);
  }

  private async copied(ref: string, { from, to }: PlaceMove): Promise<void> {
    const { worktree } = from.step;
    const commit = await this.git.commitOf({
      root: worktree,
      revision: this.places.refOf(from.step, from.slug),
    });
    if (commit !== null) {
      await this.work.reffed(worktree, { ref, commit });
    }
    const folder = this.places.folderOf(from.step, from.slug);
    if (
      (await this.disk.exists(folder)) &&
      !(await this.disk.replace({
        from: folder,
        to: this.places.folderOf(to.step, to.slug),
      }))
    ) {
      VariantWorkFailed.because(
        "The files of the variants kept from the earlier run could not be copied.",
      );
    }
  }
}
