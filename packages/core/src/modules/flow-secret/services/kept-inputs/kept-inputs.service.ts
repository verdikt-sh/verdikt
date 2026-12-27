import { Injectable } from "@nestjs/common";
import { FlowRunInputsService } from "@repo/core/modules/flow-secret/services/flow-run-inputs/flow-run-inputs.service";

export type KeptInputs =
  | { state: "kept"; values: Record<string, string> }
  | { state: "unreadable" };

function keptKeyOf(holderId: string): string {
  return `kept:${holderId}`;
}

@Injectable()
export class KeptInputsService {
  public constructor(private readonly inputs: FlowRunInputsService) {}

  public async keep(
    holderId: string,
    values: Readonly<Record<string, string>>,
  ): Promise<boolean> {
    const key = keptKeyOf(holderId);
    const before = await this.inputs.valuesOf(key);
    const kept = await this.inputs
      .keep(key, {
        secrets: Object.entries(values).map(([name, value]) => ({
          name,
          value,
        })),
        originals: {},
      })
      .catch(() => false);
    if (!kept) {
      await (
        before === null ? this.forget(holderId) : this.inputs.keep(key, before)
      ).catch(() => null);
    }
    return kept;
  }

  public async of(holderId: string): Promise<KeptInputs> {
    const kept = await this.inputs.valuesOf(keptKeyOf(holderId));
    if (kept === null && (await this.inputs.place()) === "unreadable") {
      return { state: "unreadable" };
    }
    return {
      state: "kept",
      values: Object.fromEntries(
        (kept?.secrets ?? []).flatMap(({ name, value }) =>
          name === null ? [] : [[name, value]],
        ),
      ),
    };
  }

  public forget(holderId: string): Promise<void> {
    return this.inputs.forget(keptKeyOf(holderId));
  }
}
