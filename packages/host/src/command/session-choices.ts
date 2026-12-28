import { agentNamed, modelsCommandOf } from "@repo/host/command/agent-names";
import type { RunnerPlace } from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { modelGone, unknownModel } from "@repo/host/command/session-models";
import type { Preferences } from "@repo/sdk";
import { EFFORTS, keptChoiceOf, startChoiceFrom } from "@repo/sdk/start-choice";

export interface ChosenOptions {
  readonly agent?: string | null;
  readonly model: string | null;
  readonly effort: string | null;
  readonly permission: string | null;
  readonly fast: boolean;
}

export interface SessionChoicesInput extends Pick<
  Preferences,
  "model" | "effort" | "permissionMode" | "fastMode"
> {
  agent?: string;
}

export const AS_PREFERRED: ChosenOptions = {
  model: null,
  effort: null,
  permission: null,
  fast: false,
};

function effortOf(asked: string): Preferences["effort"] {
  const found = EFFORTS.find((effort) => effort === asked);
  if (found === undefined) {
    throw mistyped(
      `--effort takes one of ${EFFORTS.join(", ")}.`,
      "verdikt agent models",
    );
  }
  return found;
}

export async function sessionChoices(
  at: Pick<RunnerPlace, "host" | "startingMode" | "say">,
  { agent: named = null, model, effort, permission, fast }: ChosenOptions,
): Promise<SessionChoicesInput> {
  const agent = await agentNamed(at.host, named);
  const [preferences, models] = await Promise.all([
    at.host.preference.get(),
    at.host.agentProvider.models({ agent: agent.id, fresh: false }),
  ]);
  const preferred = keptChoiceOf(preferences, agent);
  const list = modelsCommandOf(agent);
  const asked = effort === null ? null : effortOf(effort);
  const { offered, ...choice } = startChoiceFrom(
    {
      model: model ?? preferred.model,
      effort: asked ?? preferred.effort,
      permissionMode: await at.startingMode(
        permission,
        preferred.permissionMode,
      ),
      fastMode: fast || preferred.fastMode,
    },
    models,
  );
  const warning =
    model === null ? null : unknownModel(model, { ...models, list });
  if (warning !== null) {
    at.say(warning);
  } else if (model === null && !offered) {
    at.say(modelGone(preferred.model, list));
  }
  if (asked !== null && asked !== choice.effort) {
    at.say(
      `The model "${choice.model}" has no effort "${asked}": it runs at ${choice.effort}. See: ${list}`,
    );
  }
  return named === null ? choice : { ...choice, agent: agent.id };
}
