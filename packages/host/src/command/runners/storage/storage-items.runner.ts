import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { deviceKindOf } from "@repo/host/command/device-kinds";
import { storedItemsText } from "@repo/host/command/device-storage-text";
import { storageScopeOf } from "@repo/host/command/storage-scope";

const HELP = "verdikt help storage items";
const PER_PAGE = 50;
const CURSOR = /^\d+:\d+$/u;

export class StorageItemsRunner implements CommandRunner<"storage items"> {
  public async plan({
    words,
    options,
    shared,
    at,
  }: RunnerInput<"storage items">): Promise<CommandPlan> {
    if (options.from !== null && !CURSOR.test(options.from)) {
      throw mistyped("--from takes the cursor of the page before.", HELP);
    }
    const { scope } = await storageScopeOf(at, {
      organization: shared.organization,
      personal: options.personal,
      help: HELP,
    });
    const page = await at.host.deviceStorage.items({
      kinds: words.kind === null ? [] : [deviceKindOf(words.kind, HELP)],
      scope,
      where: null,
      search: options.search ?? "",
      searchKinds: [],
      sort: "size",
      groupBy: "none",
      cursor: options.from,
      limit: PER_PAGE,
    });
    return show(page, storedItemsText(page));
  }
}
