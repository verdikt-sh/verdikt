import { agentNamed, modelsCommandOf } from "@repo/host/command/agent-names";
import type {
  CommandPlan,
  CommandRunner,
  InputAt,
  PlannedCall,
  RunnerInput,
  RunnerPlace,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { quoted, shellWord } from "@repo/host/command/command-text";
import { unknownModel } from "@repo/host/command/session-models";
import {
  type Agent,
  type Preferences,
  setPreferenceInputSchema,
} from "@repo/sdk";
import {
  type ChoiceChange,
  choiceSettingOf,
  keptChoiceOf,
} from "@repo/sdk/start-choice";

type Setting = Extract<InputAt<"preference.set">["name"], keyof Preferences>;

interface ReadValue {
  readonly name: Setting;
  readonly value: string;
  readonly before: unknown;
}

const LIST = "verdikt preference list";
const NONE = "none";
const TAKES_NONE: ReadonlySet<Setting> = new Set([
  "currentOrganisation",
  "defaultAgent",
]);
const SWITCHES = new Map([
  ["on", true],
  ["true", true],
  ["off", false],
  ["false", false],
]);

function isSetting(preferences: Preferences, name: string): name is Setting {
  return Object.hasOwn(preferences, name);
}

function plain(name: string): string {
  return name
    .replaceAll(/[-_ ]/gu, "")
    .toLowerCase()
    .replace("organization", "organisation");
}

function settingNamed(preferences: Preferences, word: string): Setting | null {
  return (
    Object.keys(preferences)
      .filter((name) => isSetting(preferences, name))
      .find((name) => plain(name) === plain(word)) ?? null
  );
}

function asWritten(value: unknown): string {
  if (typeof value === "boolean") {
    return value ? "on" : "off";
  }
  if (typeof value === "string") {
    return value;
  }
  return value === null ? NONE : JSON.stringify(value);
}

const OF_NEW_SESSIONS = [
  "model",
  "effort",
  "permissionMode",
  "fastMode",
] as const satisfies readonly ChoiceChange["name"][];

function choiceNamed(name: string): ChoiceChange["name"] | null {
  return OF_NEW_SESSIONS.find((choice) => choice === name) ?? null;
}

function choiceChangeOf(asked: {
  name: string;
  value: unknown;
}): ChoiceChange | null {
  const { data = null } = setPreferenceInputSchema.safeParse(asked);
  return data?.name === "model" ||
    data?.name === "effort" ||
    data?.name === "permissionMode" ||
    data?.name === "fastMode"
    ? data
    : null;
}

function changeSaid(
  name: Setting,
  { before, said }: { before: unknown; said: string },
): string {
  const scope =
    choiceNamed(name) !== null
      ? ", for the sessions you start from now on"
      : "";
  return `From ${asWritten(before)} to ${said}${scope}.`;
}

function agentOptionOf(agent: Agent | null, named: string | null): string {
  return agent === null || (named === null && agent.ownPreferences)
    ? ""
    : ` --agent ${agent.id}`;
}

export class PreferenceSetRunner implements CommandRunner<"preference set"> {
  public async plan({
    words: { name: word, value },
    options: { agent: named },
    at,
  }: RunnerInput<"preference set">): Promise<CommandPlan> {
    const preferences = await at.host.preference.get();
    const name = settingNamed(preferences, word);
    if (name === null) {
      throw mistyped(
        `There is no setting "${word}". There are: ${Object.keys(preferences).join(", ")}.`,
        LIST,
      );
    }
    if (name === "agentChoices") {
      throw mistyped(
        `"agentChoices" is set one value at a time, with --agent beside ${OF_NEW_SESSIONS.join(", ")}.`,
        "verdikt help preference set",
      );
    }
    const choice = choiceNamed(name);
    if (named !== null && choice === null) {
      throw mistyped(
        `--agent goes with ${OF_NEW_SESSIONS.join(", ")}: "${name}" is the same for every agent.`,
        "verdikt help preference set",
      );
    }
    const agent = choice === null ? null : await agentNamed(at.host, named);
    const before =
      choice === null || agent === null
        ? preferences[name]
        : keptChoiceOf(preferences, agent)[choice];
    const wanted = await this.read(at, { name, value, before });
    if (name === "model" && agent !== null) {
      await this.warnOfUnknownModel(at, { agent, model: value });
    }
    const said = typeof wanted === "boolean" ? asWritten(wanted) : value;
    const asked = { name, value: wanted };
    const change =
      agent === null || agent.ownPreferences ? null : choiceChangeOf(asked);
    const call: PlannedCall = {
      path: "preference.set",
      input:
        agent === null || change === null
          ? asked
          : choiceSettingOf(preferences, { agent, change }),
      about: {
        title: name,
        detail: changeSaid(name, { before, said }),
        grants: change?.name === "permissionMode" ? [change.value] : [],
      },
    };
    const undo = this.undoOf(name, before);
    const forAgent = agentOptionOf(agent, named);
    return {
      kind: "do",
      calls: [call],
      after: () =>
        Promise.resolve({
          data: asked,
          text: `Set ${quoted(name)} to ${quoted(said)}.${undo === null ? "" : ` Undo: verdikt preference set ${name} ${shellWord(undo)}${forAgent}`}`,
        }),
    };
  }

  private async warnOfUnknownModel(
    at: RunnerPlace,
    { agent, model }: { agent: Agent; model: string },
  ): Promise<void> {
    const models = await at.host.agentProvider.models({
      agent: agent.id,
      fresh: false,
    });
    const warning = unknownModel(model, {
      ...models,
      list: modelsCommandOf(agent),
    });
    if (warning !== null) {
      at.say(warning);
    }
  }

  private undoOf(name: Setting, before: unknown): string | null {
    const isFinal =
      name === "firstLaunch" || (before === null && !TAKES_NONE.has(name));
    return isFinal ? null : asWritten(before);
  }

  private async read(
    at: RunnerPlace,
    { name, value, before }: ReadValue,
  ): Promise<unknown> {
    if (name === "currentOrganisation") {
      return value === NONE ? null : (await at.names.organization(value)).id;
    }
    if (name === "defaultAgent") {
      return value === NONE ? null : (await agentNamed(at.host, value)).id;
    }
    if (name === "lastRepo") {
      return (await at.names.find("repo", value)).id;
    }
    if (name === "shortcuts") {
      return this.json(value);
    }
    if (typeof before === "boolean") {
      const isOn = SWITCHES.get(value);
      if (isOn === undefined) {
        throw mistyped(`"${name}" takes on or off.`, LIST);
      }
      return isOn;
    }
    return value;
  }

  private json(value: string): unknown {
    try {
      const read: unknown = JSON.parse(value);
      return read;
    } catch {
      throw mistyped(
        '"shortcuts" takes JSON, as "verdikt preference list --json" prints it.',
        LIST,
      );
    }
  }
}
