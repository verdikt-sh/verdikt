import {
  type AutomationSaveArgs,
  automationSaveArgsSchema,
  SYNC_MUTATION_NAMES,
  SYNC_TRIGGER_MAX,
} from "@repo/server-contract/sync.contract";

export interface AutomationSaveMutation {
  name: typeof SYNC_MUTATION_NAMES.AUTOMATION_SAVE;
  args: AutomationSaveArgs;
  target: { table: "automation_copy"; id: string };
  parent: null;
}

function holdsASecret({ inputs, secretInputs }: AutomationSaveArgs): boolean {
  return secretInputs.some((name) => Object.hasOwn(inputs, name));
}

function isTriggerTooLong({ trigger }: AutomationSaveArgs): boolean {
  return JSON.stringify(trigger ?? null).length > SYNC_TRIGGER_MAX;
}

export class AutomationSaveReader {
  public read(args: unknown): AutomationSaveMutation | null {
    const parsed = automationSaveArgsSchema.safeParse(args);
    if (
      !parsed.success ||
      holdsASecret(parsed.data) ||
      isTriggerTooLong(parsed.data)
    ) {
      return null;
    }
    return {
      name: SYNC_MUTATION_NAMES.AUTOMATION_SAVE,
      args: parsed.data,
      target: { table: "automation_copy", id: parsed.data.id },
      parent: null,
    };
  }
}
