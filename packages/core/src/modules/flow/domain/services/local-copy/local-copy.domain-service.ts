import { Injectable } from "@nestjs/common";
import { FLOWS_FOLDER } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type {
  Flow,
  FlowDefinition,
  FlowFile,
  FlowLevel,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { LocalFileChange } from "@repo/core/modules/flow/domain/flow/local-flow.types";
import { WorkflowStepDomainService } from "@repo/core/modules/flow/domain/services/workflow-step/workflow-step.domain-service";

export interface LocalSources {
  base: readonly FlowFile[];
  workingTree: readonly FlowFile[];
  changedScripts: ReadonlyMap<string, LocalFileChange["change"]>;
  level: FlowLevel;
}

interface FlowScriptsInput {
  definition: FlowDefinition | null;
  text: string;
  level: FlowLevel;
}

const COMMENT = /(?:^|\s)#.*$/u;

const SCRIPT_NAMED =
  /\b(?:run|suggest|refresh|notify|path):\s*["']?\.\/(?<path>[^\s"',{}[\]]+)/gu;

const WORKFLOW_NAMED = /\bworkflow:\s*["']?(?<name>[^\s"',{}[\]/]+)/gu;

@Injectable()
export class LocalCopyDomainService {
  public constructor(
    private readonly workflowSteps: WorkflowStepDomainService,
  ) {}

  private contentOf({ definition, problem }: FlowFile): string {
    return JSON.stringify({ definition, problem });
  }

  public fileNameOf({ ref }: Flow): string {
    const colon = ref.name.indexOf(":");
    return colon === -1 ? ref.name : ref.name.slice(colon + 1);
  }

  public workflowsRunBy(
    definition: FlowDefinition | null,
    level: FlowLevel,
  ): string[] {
    return (definition?.steps ?? []).flatMap((step) =>
      step.kind === "workflow"
        ? [this.workflowSteps.pathOf({ workflow: step.workflow, level })]
        : [],
    );
  }

  public scriptsRunBy(
    definition: FlowDefinition | null,
    level: FlowLevel,
  ): string[] {
    return [
      ...new Set(
        (definition?.steps ?? []).flatMap((step) => {
          if (step.kind === "workflow") {
            return [
              this.workflowSteps.pathOf({ workflow: step.workflow, level }),
            ];
          }
          return step.kind === "unknown" ||
            step.kind === "merge" ||
            step.kind === "flow"
            ? []
            : [
                ...(step.kind === "script" ? [step.path] : []),
                ...(step.notify === null ? [] : [step.notify.path]),
                ...(step.kind === "ask" || step.kind === "choose"
                  ? []
                  : (step.outputs ?? []).flatMap(({ refresh }) =>
                      refresh === null ? [] : [refresh],
                    )),
              ];
        }),
      ),
    ];
  }

  public scriptsOf({ definition, text, level }: FlowScriptsInput): string[] {
    return [
      ...new Set([
        ...this.scriptsRunBy(definition, level),
        ...this.scriptsNamedIn(text, level),
      ]),
    ];
  }

  private scriptsNamedIn(text: string, level: FlowLevel): string[] {
    const code = text
      .split("\n")
      .map((line) => line.replace(COMMENT, ""))
      .join("\n");
    const scripts = [...code.matchAll(SCRIPT_NAMED)].map(
      ({ groups }) => groups?.path ?? "",
    );
    const workflows = [...code.matchAll(WORKFLOW_NAMED)].map(({ groups }) =>
      this.workflowSteps.pathOf({ workflow: groups?.name ?? "", level }),
    );
    return [...scripts, ...workflows].filter(
      (path) => !path.split("/").includes(".."),
    );
  }

  public changedNamesOf({
    base,
    workingTree,
    changedScripts,
    level,
  }: LocalSources): Set<string> {
    const merged = new Map(
      base.map((file) => [file.file, this.contentOf(file)]),
    );
    const atBase = new Map(base.map((file) => [file.name, file]));
    return new Set(
      workingTree
        .filter(
          (file) =>
            merged.get(file.file) !== this.contentOf(file) ||
            [
              ...this.scriptsRunBy(file.definition, level),
              ...this.scriptsRunBy(
                atBase.get(file.name)?.definition ?? null,
                level,
              ),
            ].some((path) => changedScripts.has(path)),
        )
        .map((file) => file.name),
    );
  }

  public localFilesOf({
    base,
    workingTree,
    changedScripts,
    level,
  }: LocalSources): LocalFileChange[] {
    const before = new Map(
      base.map((file) => [file.file, this.contentOf(file)]),
    );
    const after = new Map(
      workingTree.map((file) => [file.file, this.contentOf(file)]),
    );
    const flowFiles = [...new Set([...before.keys(), ...after.keys()])]
      .toSorted((a, b) => a.localeCompare(b, "en"))
      .flatMap((file): LocalFileChange[] => {
        const was = before.get(file);
        const is = after.get(file);
        if (was === is) {
          return [];
        }
        const path = `${FLOWS_FOLDER}/${file}`;
        if (was === undefined) {
          return [{ path, change: "new" }];
        }
        return [{ path, change: is === undefined ? "deleted" : "changed" }];
      });
    const scripts = [
      ...new Set(
        [...base, ...workingTree].flatMap((file) =>
          this.scriptsRunBy(file.definition, level),
        ),
      ),
    ]
      .toSorted((a, b) => a.localeCompare(b, "en"))
      .flatMap((path): LocalFileChange[] => {
        const change = changedScripts.get(path);
        return change === undefined ? [] : [{ path, change }];
      });
    return [...flowFiles, ...scripts];
  }
}
