import { bytesText } from "@repo/host/command/amounts";
import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
  type RunnerPlace,
} from "@repo/host/command/command-plan";
import { storageScopeOf } from "@repo/host/command/storage-scope";
import { storageChangeOf } from "@repo/host/command/storage-setting";
import type { PreviewKeepRuleInput, StorageChoicesChange } from "@repo/sdk";

const HELP = "verdikt help storage set";

const DAY_LENGTH = "2026-01-01".length;

type DeviceStorage = RunnerPlace["host"]["deviceStorage"];

const UNCOUNTED: ReadonlySet<string> = new Set([
  "conversations",
  "archived-documents",
  "onArchive",
]);

const MOVES =
  " What moves leaves this device only once the server holds all of it.";

async function removedText(
  storage: DeviceStorage,
  asked: PreviewKeepRuleInput,
): Promise<string> {
  const names = [...Object.keys(asked.keep), ...(asked.inherit ?? [])];
  if (names.length === 0 || names.some((name) => UNCOUNTED.has(name))) {
    return (asked.keep.conversations ?? asked.keep["archived-documents"]) ==
      null
      ? ""
      : MOVES;
  }
  const { count, bytes, waits, leavesAt } = await storage.previewRule(asked);
  if (count === 0) {
    return " It removes nothing now.";
  }
  const removes = ` It removes ${String(count)} ${count === 1 ? "item" : "items"}, ${bytesText(bytes)}`;
  return waits && leavesAt !== null
    ? `${removes}, not before ${leavesAt.slice(0, DAY_LENGTH)}. Until then: verdikt storage cancel.`
    : `${removes}, at once.`;
}

async function limitText(
  storage: DeviceStorage,
  settings: Extract<StorageChoicesChange, { type: "device" }>["settings"],
): Promise<string> {
  const { maxBytes, atLimit } = { ...(await storage.choices()), ...settings };
  await storage.measure();
  const { totalBytes } = await storage.overview();
  if (maxBytes === null || atLimit !== "make-room" || totalBytes <= maxBytes) {
    return "";
  }
  return ` Verdikt uses ${bytesText(totalBytes)}: the next clean-up removes what can come back.`;
}

async function effectOf(
  storage: DeviceStorage,
  change: StorageChoicesChange,
): Promise<string> {
  if (change.type === "device") {
    return limitText(storage, change.settings);
  }
  if (change.type === "choose") {
    return removedText(storage, { scope: change.scope, keep: change.keep });
  }
  return change.type === "inherit"
    ? removedText(storage, {
        scope: change.scope,
        keep: {},
        inherit: change.keep,
      })
    : "";
}

export class StorageSetRunner implements CommandRunner<"storage set"> {
  public async plan({
    words: { setting, value },
    options,
    shared,
    at,
  }: RunnerInput<"storage set">): Promise<CommandPlan> {
    const asked = await storageScopeOf(at, {
      organization: shared.organization,
      personal: options.personal,
      help: HELP,
    });
    const change = storageChangeOf({ setting, value, scope: asked.scope });
    const where =
      change.type === "device" ? "for the whole device" : asked.title;
    const effect = await effectOf(at.host.deviceStorage, change);
    return {
      kind: "do",
      preview: `Sets ${setting} to ${value}, ${where}.${effect} Nothing was done.`,
      calls: [
        planned("deviceStorage.changeChoices", {
          input: { change },
          about: { title: setting, detail: `${value}, ${where}.${effect}` },
        }),
      ],
    };
  }
}
