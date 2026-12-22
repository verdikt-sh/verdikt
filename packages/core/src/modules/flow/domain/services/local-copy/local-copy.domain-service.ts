import { Injectable } from "@nestjs/common";
import { FLOWS_FOLDER } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type {
  Flow,
  FlowDefinition,
  FlowFile,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { LocalFileChange } from "@repo/core/modules/flow/domain/flow/local-flow.types";

export interface LocalSources {
  base: readonly FlowFile[];
  workingTree: readonly FlowFile[];
  changedScripts: ReadonlyMap<string, LocalFileChange["change"]>;
}

@Injectable()
export class LocalCopyDomainService {
  private contentOf({ definition, problem }: FlowFile): string {
    return JSON.stringify({ definition, problem });
  }

  public fileNameOf({ ref }: Flow): string {
    const colon = ref.name.indexOf(":");
    return colon === -1 ? ref.name : ref.name.slice(colon + 1);
  }

  public scriptsRunBy(definition: FlowDefinition | null): string[] {
    return [
      ...new Set(
        (definition?.steps ?? []).flatMap((step) =>
          step.kind === "unknown" ||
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
              ],
        ),
      ),
    ];
  }

  public changedNamesOf({
    base,
    workingTree,
    changedScripts,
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
              ...this.scriptsRunBy(file.definition),
              ...this.scriptsRunBy(atBase.get(file.name)?.definition ?? null),
            ].some((path) => changedScripts.has(path)),
        )
        .map((file) => file.name),
    );
  }

  public localFilesOf({
    base,
    workingTree,
    changedScripts,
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
          this.scriptsRunBy(file.definition),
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
