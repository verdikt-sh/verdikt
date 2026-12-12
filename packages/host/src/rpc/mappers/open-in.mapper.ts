import { OpenFileCommand } from "@repo/core/modules/open-in/commands/open-file/open-file.command";
import type { OpenFileResponseDto } from "@repo/core/modules/open-in/commands/open-file/open-file.response.dto";
import { OpenTaskCommand } from "@repo/core/modules/open-in/commands/open-task/open-task.command";
import type { OpenTaskResponseDto } from "@repo/core/modules/open-in/commands/open-task/open-task.response.dto";
import { SaveOpenInCommand } from "@repo/core/modules/open-in/commands/save-open-in/save-open-in.command";
import { ListOpenInQuery } from "@repo/core/modules/open-in/queries/list-open-in/list-open-in.query";
import type { ListOpenInResponseDto } from "@repo/core/modules/open-in/queries/list-open-in/list-open-in.response.dto";
import type {
  CustomCommandItem,
  OpenInAppItem,
  OpenFileInput,
  OpenFileResult,
  OpenInDone,
  OpenInList,
  OpenInOpened,
  OpenTaskInput,
  SaveOpenInInput,
} from "@repo/sdk";

type CoreOpenInItem = ListOpenInResponseDto["items"][number];

type CoreCustomCommandItem = Extract<CoreOpenInItem, { kind: "command" }>;

type CoreOpenInAppItem = Exclude<CoreOpenInItem, CoreCustomCommandItem>;

function toOpenInAppItem(item: CoreOpenInAppItem): OpenInAppItem {
  return { id: item.id, kind: item.kind, name: item.name, hidden: item.hidden };
}

function toCustomCommandItem(item: CoreCustomCommandItem): CustomCommandItem {
  return {
    id: item.id,
    kind: item.kind,
    name: item.name,
    command: item.command,
  };
}

export function toListOpenInQuery(): ListOpenInQuery {
  return new ListOpenInQuery();
}

export function toOpenInList(list: ListOpenInResponseDto): OpenInList {
  return {
    items: list.items.map((item) =>
      item.kind === "command"
        ? toCustomCommandItem(item)
        : toOpenInAppItem(item),
    ),
    detected: list.detected,
  };
}

export function toSaveOpenInCommand(input: SaveOpenInInput): SaveOpenInCommand {
  return new SaveOpenInCommand({
    items: input.items.map((item) =>
      item.kind === "command"
        ? toCustomCommandItem(item)
        : toOpenInAppItem(item),
    ),
  });
}

export function toOpenInDone(_done: void): OpenInDone {
  return null;
}

export function toOpenTaskCommand(input: OpenTaskInput): OpenTaskCommand {
  return new OpenTaskCommand({ taskId: input.taskId, itemId: input.itemId });
}

export function toOpenInOpened(opened: OpenTaskResponseDto): OpenInOpened {
  return { shown: opened.shown };
}

export function toOpenFileCommand(input: OpenFileInput): OpenFileCommand {
  return new OpenFileCommand({
    taskId: input.taskId,
    path: input.path,
    with: input.with,
  });
}

export function toOpenFileResult(result: OpenFileResponseDto): OpenFileResult {
  return { outcome: result.outcome, name: result.name, shown: result.shown };
}
