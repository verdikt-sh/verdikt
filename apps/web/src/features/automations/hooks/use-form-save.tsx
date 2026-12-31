import type { Repo } from "@repo/sdk";
import { type ReactNode, useState } from "react";

import { TriggerToolTrust } from "~/features/automations/components/trigger-tool-trust";
import {
  type AutomationForm,
  fieldsOf,
} from "~/features/automations/hooks/use-automation-form";
import { useScriptQuestion } from "~/features/automations/hooks/use-script-question";
import { focusField } from "~/features/automations/lib/focus-field";
import type { FormIds } from "~/features/automations/lib/form-ids";
import type { FormProblems } from "~/features/automations/lib/form-problems";
import { LAUNCH_TEXT } from "~/features/automations/stores/automation-drafts";
import { useConfirm } from "~/hooks/use-confirm";

export type AutomationFields = NonNullable<ReturnType<typeof fieldsOf>>;

type FormSave = {
  tried: boolean;
  busy: boolean;
  submit: () => void;
  readScript: () => void;
  questions: ReactNode;
};

function firstOf(
  names: readonly string[],
  problems: FormProblems["inputs"],
): string | null {
  return names.find((name) => name in problems) ?? null;
}

function firstWrongOf(
  { flow, trigger, preview, ownProblems }: AutomationForm,
  ids: FormIds,
): string | null {
  const { name, repo, inputs, trigger: ofTool } = ownProblems;
  const value = firstOf(
    trigger?.tool?.inputs.map((input) => input.name) ?? [],
    ofTool.values,
  );
  const input = firstOf(
    [...(flow?.inputs.map((one) => one.name) ?? []), LAUNCH_TEXT],
    inputs,
  );
  const inOrder = [
    name === null ? null : ids.name,
    (preview?.problem ?? null) === null ? null : ids.cron,
    ofTool.tool === null ? null : ids.tool,
    value === null ? null : ids.valueOf(value),
    ofTool.people === null ? null : ids.people,
    ownProblems.flow === null ? null : ids.flow,
    repo === null ? null : ids.repo,
    input === null ? null : ids.inputOf(input),
  ];
  return inOrder.find((id) => id !== null) ?? null;
}

export function useFormSave(
  form: AutomationForm,
  {
    ids,
    saving,
    onSave,
  }: {
    ids: FormIds;
    saving: boolean;
    onSave: (fields: AutomationFields, repo: Repo) => void;
  },
): FormSave {
  const [tried, setTried] = useState(false);
  const [reading, setReading] = useState<"alone" | "to-save" | null>(null);
  const { asking, approvedFirst, dialog } = useScriptQuestion();
  const { flow, repo } = form;
  const tool = form.trigger?.tool ?? null;
  const busy = saving || asking;

  const save = (): void => {
    const fields = fieldsOf(form);
    if (fields !== null && flow !== null && repo !== null) {
      const { launchText, inputs, agent = null } = fields;
      approvedFirst({ flow, repo, launchText, inputs, agent }, () => {
        onSave(fields, repo);
      });
    }
  };

  const submit = (): void => {
    if (busy) {
      return;
    }
    setTried(true);
    const wrong = firstWrongOf(form, ids);
    if (wrong !== null) {
      focusField(wrong);
    } else if (tool !== null && tool.trust !== "trusted") {
      setReading("to-save");
    } else {
      save();
    }
  };
  useConfirm(submit, true);

  return {
    tried,
    busy,
    submit,
    readScript: () => {
      setReading("alone");
    },
    questions: (
      <>
        {tool !== null && (
          <TriggerToolTrust
            tool={{ level: tool.level, repoId: tool.repoId, name: tool.name }}
            open={reading !== null}
            trustLabel={reading === "to-save" ? "Trust and continue" : "Trust"}
            onOpenChange={(open) => {
              if (!open) {
                setReading(null);
              }
            }}
            onTrusted={reading === "to-save" ? save : undefined}
          />
        )}
        {dialog}
      </>
    ),
  };
}
