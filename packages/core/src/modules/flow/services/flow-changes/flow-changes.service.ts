import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import {
  FLOW_CHANGE_REPOSITORY,
  type FlowChangeRepositoryPort,
} from "@repo/core/modules/flow/database/flow-change/flow-change.repository.port";
import { FlowChangeAggregate } from "@repo/core/modules/flow/domain/flow-change/flow-change.aggregate";
import { FLOWS_FOLDER } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import { FlowNotFoundException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type { FlowDefinition } from "@repo/core/modules/flow/domain/flow/flow.types";
import { LocalCopyDomainService } from "@repo/core/modules/flow/domain/services/local-copy/local-copy.domain-service";
import { StepChangeDomainService } from "@repo/core/modules/flow/domain/services/step-change/step-change.domain-service";
import type {
  ChangedStepResponseDto,
  FlowChangesResponseDto,
  FlowComparisonResponseDto,
} from "@repo/core/modules/flow/queries/get-flow-changes/get-flow-changes.response.dto";
import type { FlowStepResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import {
  FlowCatalogService,
  type FoundRead,
} from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { FlowDetailService } from "@repo/core/modules/flow/services/flow-detail/flow-detail.service";
import { FlowFolderReadService } from "@repo/core/modules/flow/services/flow-folder-read/flow-folder-read.service";
import { FlowLocalChangesService } from "@repo/core/modules/flow/services/flow-local-changes/flow-local-changes.service";
import {
  type RepoBase,
  RepoService,
} from "@repo/core/modules/repo/repo.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";

export interface FlowChangeTarget {
  repoId: string;
  name: string;
  file: string;
  scripts: string[];
}

export interface FlowChangeAsked {
  flowId: string;
  taskId: string;
  sessionId: string;
}

interface FlowFileOfRepo {
  place: FoundRead["place"];
  flow: FoundRead["flow"];
  root: string;
  path: string;
  base: RepoBase | null;
}

interface FlowChangeSource {
  root: string;
  path: string;
  file: string;
  base: RepoBase | null;
  descriptions: ReadonlyMap<string, string | null>;
}

interface Side {
  steps: FlowStepResponseDto[];
  texts: string[];
  definition: FlowDefinition;
}

@Injectable()
export class FlowChangesService {
  public constructor(
    @Inject(FLOW_CHANGE_REPOSITORY)
    private readonly records: FlowChangeRepositoryPort,
    @Inject(FLOW_DISK_PORT) private readonly disk: FlowDiskPort,
    private readonly catalog: FlowCatalogService,
    private readonly reader: FlowFolderReadService,
    private readonly repos: RepoService,
    private readonly copies: LocalCopyDomainService,
    private readonly localChanges: FlowLocalChangesService,
    private readonly details: FlowDetailService,
    private readonly stepChanges: StepChangeDomainService,
    private readonly trust: TrustService,
    private readonly clock: ClockService,
  ) {}

  public async targetOf(id: string): Promise<FlowChangeTarget> {
    const file = await this.fileOf(id);
    const repo =
      file === null
        ? null
        : ((await this.repos.all()).find(
            (candidate) => candidate.root === file.root,
          ) ?? null);
    if (file === null || repo === null) {
      throw new FlowNotFoundException("no flow of a repo has this id");
    }
    return {
      repoId: repo.id,
      name: file.flow.ref.name,
      file: file.path,
      scripts: this.copies.scriptsRunBy(
        file.flow.definition,
        file.flow.ref.level,
      ),
    };
  }

  public async asked({
    flowId,
    taskId,
    sessionId,
  }: FlowChangeAsked): Promise<void> {
    const file = await this.fileOf(flowId);
    const before =
      file === null
        ? null
        : await this.localChanges.workingTreeText(file.root, file.path);
    await this.records.save(
      FlowChangeAggregate.of({
        flowId,
        before,
        taskId,
        sessionId,
        at: this.clock.now(),
      }),
    );
  }

  public async of(flowId: string): Promise<FlowChangesResponseDto | null> {
    const source = await this.sourceOf(flowId);
    if (source === null) {
      return null;
    }
    const [now, atBase, record] = await Promise.all([
      this.localChanges.workingTreeText(source.root, source.path),
      source.base === null
        ? null
        : this.localChanges.baseText({
            root: source.root,
            commit: source.base.commit,
            path: source.path,
          }),
      this.records.getById(flowId),
    ]);
    const after = this.sideOf(source, now ?? "");
    return {
      baseRef: source.base?.ref ?? null,
      base:
        source.base === null
          ? null
          : this.compared(this.sideOf(source, atBase ?? ""), after),
      lastChange:
        record === null
          ? null
          : {
              taskId: record.taskId,
              sessionId: record.sessionId,
              askedAt: record.createdAt,
              comparison: this.compared(
                this.sideOf(source, record.before ?? ""),
                after,
              ),
            },
    };
  }

  private async fileOf(id: string): Promise<FlowFileOfRepo | null> {
    const found = await this.catalog.find(id);
    if (found?.place.level !== "project" || found.place.repoPath === null) {
      return null;
    }
    const flow = found.locals.get(found.flow.ref.name)?.flow ?? found.flow;
    return {
      place: found.place,
      flow,
      root: found.place.repoPath,
      path: `${FLOWS_FOLDER}/${flow.file}`,
      base: found.base,
    };
  }

  private async sourceOf(id: string): Promise<FlowChangeSource | null> {
    const file = await this.fileOf(id);
    if (file === null) {
      return null;
    }
    const skills = await this.reader.skillsOf({
      ...file.place,
      flow: file.flow,
    });
    return {
      root: file.root,
      path: file.path,
      file: file.flow.file,
      base: file.base,
      descriptions: new Map(
        skills.map((skill) => [skill.name, skill.description]),
      ),
    };
  }

  private sideOf(source: FlowChangeSource, text: string): Side | null {
    const definition =
      this.disk.parsed({ file: source.file, text })?.definition ?? null;
    if (definition === null) {
      return null;
    }
    return {
      definition,
      texts: this.disk.stepTexts({ file: source.file, text }),
      steps: this.details.stepsOf({
        steps: definition.steps,
        descriptions: source.descriptions,
        problemOf: () => null,
      }),
    };
  }

  private compared(
    before: Side | null,
    after: Side | null,
  ): FlowComparisonResponseDto | null {
    if (before === null || after === null) {
      return null;
    }
    const { steps, count } = this.stepChanges.between({
      before: before.definition.steps,
      after: after.definition.steps,
    });
    return {
      count,
      steps: steps.flatMap((compared): ChangedStepResponseDto[] => {
        const shown =
          compared.after === null
            ? before.steps[compared.before ?? -1]
            : after.steps[compared.after];
        if (shown === undefined) {
          return [];
        }
        return [
          {
            ...shown,
            change: compared.change,
            linkChanged: compared.linkChanged,
            next: compared.next,
            diff: this.trust.diffBetween(
              compared.before === null
                ? ""
                : (before.texts[compared.before] ?? ""),
              compared.after === null
                ? ""
                : (after.texts[compared.after] ?? ""),
            ),
          },
        ];
      }),
    };
  }
}
