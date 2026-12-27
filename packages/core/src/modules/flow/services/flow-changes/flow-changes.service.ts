import { join, relative } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import {
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import {
  FLOW_CONVERSATION_REPOSITORY,
  type FlowConversationRepositoryPort,
} from "@repo/core/modules/flow/database/flow-conversation/flow-conversation.repository.port";
import type { FlowTarget } from "@repo/core/modules/flow/domain/flow-conversation/flow-conversation.types";
import { FlowNotFoundException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type {
  FlowDefinition,
  NewFlowLevel,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { LocalCopyDomainService } from "@repo/core/modules/flow/domain/services/local-copy/local-copy.domain-service";
import { StepChangeDomainService } from "@repo/core/modules/flow/domain/services/step-change/step-change.domain-service";
import type {
  ChangedStepResponseDto,
  FlowChangesResponseDto,
  FlowComparisonResponseDto,
  ToolTrustChange,
} from "@repo/core/modules/flow/queries/get-flow-changes/get-flow-changes.response.dto";
import type { FlowStepResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import {
  FlowCatalogService,
  type FoundRead,
} from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { FlowDetailService } from "@repo/core/modules/flow/services/flow-detail/flow-detail.service";
import {
  FlowFolderReadService,
  flowDirOf,
} from "@repo/core/modules/flow/services/flow-folder-read/flow-folder-read.service";
import { FlowLocalChangesService } from "@repo/core/modules/flow/services/flow-local-changes/flow-local-changes.service";
import {
  type RepoBase,
  RepoService,
} from "@repo/core/modules/repo/repo.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";

export interface FlowChangesOf {
  id: string;
  taskId: string | null;
}

interface EditedFile {
  level: NewFlowLevel;
  place: FoundRead["place"];
  flow: FoundRead["flow"];
  root: string;
  path: string;
  base: RepoBase | null;
  localTools: FoundRead["localTools"];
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
    @Inject(FLOW_CONVERSATION_REPOSITORY)
    private readonly records: FlowConversationRepositoryPort,
    @Inject(FLOW_DISK_PORT) private readonly disk: FlowDiskPort,
    private readonly catalog: FlowCatalogService,
    private readonly reader: FlowFolderReadService,
    private readonly repos: RepoService,
    private readonly copies: LocalCopyDomainService,
    private readonly localChanges: FlowLocalChangesService,
    private readonly details: FlowDetailService,
    private readonly stepChanges: StepChangeDomainService,
    private readonly trust: TrustService,
  ) {}

  public async targetOf(id: string): Promise<FlowTarget> {
    const found = await this.fileOf(id);
    if (found === null) {
      throw new FlowNotFoundException("no flow to change has this id", {
        metadata: { id },
      });
    }
    const { level, flow, root, path, place, localTools } = found;
    const [before, repo, skills] = await Promise.all([
      this.localChanges.workingTreeText(root, path),
      place.repoPath === null ? null : this.repos.atRoot(place.repoPath),
      this.reader.workingTreeSkillsOf(place),
    ]);
    return {
      id,
      name: flow.ref.name,
      level,
      purpose: "change",
      repoId: repo?.id ?? null,
      dir: root,
      file: join(root, path),
      shown: `${place.shown}${flow.file}`,
      before,
      scripts: [
        ...this.copies.scriptsOf({
          definition: flow.definition,
          text: before ?? "",
          level,
        }),
        ...this.copies.toolFilesOf({
          definition: flow.definition,
          text: before ?? "",
          tools: localTools,
        }),
      ],
      skills: skills.map(({ name }) => name),
      copy: null,
    };
  }

  public async of({
    id,
    taskId,
  }: FlowChangesOf): Promise<FlowChangesResponseDto | null> {
    const source = await this.sourceOf(id);
    if (source === null) {
      return null;
    }
    const [now, atBase, conversation] = await Promise.all([
      this.localChanges.workingTreeText(source.root, source.path),
      source.base === null
        ? null
        : this.localChanges.baseText({
            root: source.root,
            commit: source.base.commit,
            path: source.path,
          }),
      taskId === null ? null : this.records.getById(taskId),
    ]);
    const after = this.sideOf(source, now ?? "");
    const before = conversation?.textBefore() ?? null;
    return {
      baseRef: source.base?.ref ?? null,
      base:
        source.base === null
          ? null
          : this.compared(this.sideOf(source, atBase ?? ""), after),
      sinceRequest:
        before === null
          ? null
          : this.compared(this.sideOf(source, before), after),
    };
  }

  private async fileOf(id: string): Promise<EditedFile | null> {
    const found = await this.catalog.find(id);
    if (found === null) {
      return null;
    }
    const { place, base } = found;
    const flow = found.locals.get(found.flow.ref.name)?.flow ?? found.flow;
    const root = flowDirOf(place);
    return {
      level: found.place.level,
      place,
      flow,
      root,
      path: relative(root, join(place.folder, flow.file)),
      base,
      localTools: found.localTools,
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
      trustTools: this.trustChangeOf(before.definition, after.definition),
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

  private trustChangeOf(
    before: FlowDefinition,
    after: FlowDefinition,
  ): ToolTrustChange | null {
    if ((before.trustTools === null) === (after.trustTools === null)) {
      return null;
    }
    return after.trustTools === null ? "removed" : "added";
  }
}
