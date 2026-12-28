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
import type { Preferences } from "@repo/sdk";

type Setting = Extract<InputAt<"preference.set">["name"], keyof Preferences>;

interface ReadValue {
  readonly name: Setting;
  readonly value: string;
  readonly before: unknown;
}

const LIST = "verdikt preference list";
const NONE = "none";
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

const OF_NEW_SESSIONS: ReadonlySet<string> = new Set([
  "model",
  "effort",
  "permissionMode",
  "fastMode",
]);

function changeSaid(
  name: Setting,
  { before, said }: { before: unknown; said: string },
): string {
  const scope = OF_NEW_SESSIONS.has(name)
    ? ", for the sessions you start from now on"
    : "";
  return `From ${asWritten(before)} to ${said}${scope}.`;
}

export class PreferenceSetRunner implements CommandRunner<"preference set"> {
  public async plan({
    words: { name: word, value },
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
    const before = preferences[name];
    const wanted = await this.read(at, { name, value, before });
    if (name === "model") {
      const models = await at.host.claudeCode.models({ fresh: false });
      const warning = unknownModel(value, models);
      if (warning !== null) {
        at.say(warning);
      }
    }
    const said = typeof wanted === "boolean" ? asWritten(wanted) : value;
    const call: PlannedCall = {
      path: "preference.set",
      input: { name, value: wanted },
      about: { title: name, detail: changeSaid(name, { before, said }) },
    };
    const undo = this.undoOf(name, before);
    return {
      kind: "do",
      calls: [call],
      after: () =>
        Promise.resolve({
          data: call.input,
          text: `Set ${quoted(name)} to ${quoted(said)}.${undo === null ? "" : ` Undo: verdikt preference set ${name} ${shellWord(undo)}`}`,
        }),
    };
  }

  private undoOf(name: Setting, before: unknown): string | null {
    const isFinal =
      name === "firstLaunch" ||
      (before === null && name !== "currentOrganisation");
    return isFinal ? null : asWritten(before);
  }

  private async read(
    at: RunnerPlace,
    { name, value, before }: ReadValue,
  ): Promise<unknown> {
    if (name === "currentOrganisation") {
      return value === NONE ? null : (await at.names.organization(value)).id;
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
