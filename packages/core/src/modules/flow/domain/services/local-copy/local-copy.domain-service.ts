import { Injectable } from "@nestjs/common";
import { FLOWS_FOLDER } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type {
  Flow,
  FlowDefinition,
  FlowFile,
  FlowLevel,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { LocalFileChange } from "@repo/core/modules/flow/domain/flow/local-flow.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import { isNamedBy } from "@repo/core/modules/flow/domain/services/tool-step/tool-step.domain-service";
import { WorkflowStepDomainService } from "@repo/core/modules/flow/domain/services/workflow-step/workflow-step.domain-service";
import { SkillReferenceVO } from "@repo/core/modules/flow/domain/skill-reference/skill-reference.vo";
import type { OfferedTool } from "@repo/core/modules/tool/domain/tool/tool.types";

export interface LocalSources {
  base: readonly FlowFile[];
  workingTree: readonly FlowFile[];
  changedScripts: ReadonlyMap<string, LocalFileChange>;
  changedSkills: ReadonlyMap<string, readonly LocalFileChange[]>;
  tools: readonly OfferedTool[];
  level: FlowLevel;
}

export interface FlowToolsInput {
  definition: FlowDefinition | null;
  text: string;
  tools: readonly OfferedTool[];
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

const TOOL_NAMED = /\btool:\s*["']?(?<name>[^\s"',{}[\]]+)/gu;

@Injectable()
export class LocalCopyDomainService {
  public constructor(
    private readonly workflowSteps: WorkflowStepDomainService,
    private readonly references: FlowReferenceDomainService,
    private readonly overrides: ItemOverrideDomainService,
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

  public toolFilesRunBy(
    definition: FlowDefinition | null,
    tools: readonly OfferedTool[],
  ): string[] {
    return this.filesOf(
      (definition?.steps ?? []).flatMap((step) => {
        if (step.kind === "tool") {
          return [step.tool];
        }
        return step.kind === "skill" ? step.tools : [];
      }),
      tools,
    );
  }

  public toolFilesOf({ definition, text, tools }: FlowToolsInput): string[] {
    const named = [...this.codeOf(text).matchAll(TOOL_NAMED)].map(
      ({ groups }) => groups?.name ?? "",
    );
    return [
      ...new Set([
        ...this.toolFilesRunBy(definition, tools),
        ...this.filesOf(named, tools),
      ]),
    ];
  }

  private filesOf(
    names: readonly string[],
    tools: readonly OfferedTool[],
  ): string[] {
    return [
      ...new Set(
        tools
          .filter(
            (tool) =>
              tool.level === "project" &&
              names.some((name) => isNamedBy(tool, name)),
          )
          .flatMap(({ files }) => files),
      ),
    ];
  }

  private codeOf(text: string): string {
    return text
      .split("\n")
      .map((line) => line.replace(COMMENT, ""))
      .join("\n");
  }

  public skillsRunBy(definition: FlowDefinition | null): string[] {
    return [
      ...new Set(
        (definition?.steps ?? []).flatMap((step) =>
          step.kind === "skill"
            ? [
                ...(new SkillReferenceVO({ skill: step.skill }).isWritten()
                  ? [step.skill]
                  : []),
                ...(step.foreach === null
                  ? []
                  : this.references
                      .itemsOf(step.foreach)
                      .map((item) => this.overrides.overrideOf(item).skill)
                      .filter((skill) => skill !== null)),
              ]
            : [],
        ),
      ),
    ];
  }

  public mayRunAnySkill(definition: FlowDefinition | null): boolean {
    return (definition?.steps ?? []).some(
      (step) =>
        step.kind === "skill" &&
        (!new SkillReferenceVO({ skill: step.skill }).isWritten() ||
          (step.foreach !== null &&
            this.references.referencesOf(step.foreach).length > 0)),
    );
  }

  private skillFilesOf(
    definitions: readonly (FlowDefinition | null)[],
    changed: ReadonlyMap<string, readonly LocalFileChange[]>,
  ): LocalFileChange[] {
    const named = definitions.flatMap((each) => this.skillsRunBy(each));
    const files = named.flatMap((skill) => changed.get(skill) ?? []);
    const paths = new Set(files.map(({ path }) => path));
    const possible = definitions.some((each) => this.mayRunAnySkill(each))
      ? [...changed.values()].flat().filter(({ path }) => !paths.has(path))
      : [];
    return [
      ...files,
      ...possible.map((file) => ({ ...file, discarded: false })),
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
    const code = this.codeOf(text);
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
    changedSkills,
    tools,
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
            [file.definition, atBase.get(file.name)?.definition ?? null]
              .flatMap((definition) => [
                ...this.scriptsRunBy(definition, level),
                ...this.toolFilesRunBy(definition, tools),
              ])
              .some((path) => changedScripts.has(path)) ||
            this.skillFilesOf(
              [file.definition, atBase.get(file.name)?.definition ?? null],
              changedSkills,
            ).length > 0,
        )
        .map((file) => file.name),
    );
  }

  public localFilesOf({
    base,
    workingTree,
    changedScripts,
    changedSkills,
    tools,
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
          return [{ path, change: "new", discarded: true }];
        }
        return [
          {
            path,
            change: is === undefined ? "deleted" : "changed",
            discarded: true,
          },
        ];
      });
    const scripts = [
      ...new Set(
        [...base, ...workingTree].flatMap(({ definition }) => [
          ...this.scriptsRunBy(definition, level),
          ...this.toolFilesRunBy(definition, tools),
        ]),
      ),
    ]
      .toSorted((a, b) => a.localeCompare(b, "en"))
      .flatMap((path): LocalFileChange[] => {
        const change = changedScripts.get(path);
        return change === undefined ? [] : [change];
      });
    const skills = this.skillFilesOf(
      [...base, ...workingTree].map((file) => file.definition),
      changedSkills,
    );
    const files = [...flowFiles, ...scripts, ...skills];
    return files.filter(
      ({ path }, at) => files.findIndex((file) => file.path === path) === at,
    );
  }
}
