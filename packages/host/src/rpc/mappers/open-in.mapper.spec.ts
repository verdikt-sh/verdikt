import type { OpenFileResponseDto } from "@repo/core/modules/open-in/commands/open-file/open-file.response.dto";
import type { OpenTaskResponseDto } from "@repo/core/modules/open-in/commands/open-task/open-task.response.dto";
import type { ListOpenInResponseDto } from "@repo/core/modules/open-in/queries/list-open-in/list-open-in.response.dto";
import {
  toOpenFileCommand,
  toOpenFileResult,
  toOpenInList,
  toOpenInOpened,
  toOpenTaskCommand,
  toSaveOpenInCommand,
} from "@repo/host/rpc/mappers/open-in.mapper";
import type {
  OpenFileResult,
  OpenInItem,
  OpenInList,
  OpenInOpened,
} from "@repo/sdk";
import { expect, expectTypeOf, it } from "vitest";

const TMUX: OpenInItem = {
  id: "c1",
  kind: "command",
  name: "tmux",
  command: "tmux -c {path}",
};

const FINDER: OpenInItem = {
  id: "finder",
  kind: "finder",
  name: "Finder",
  hidden: true,
};

it("describes the list the same way in the contract and in core", () => {
  expectTypeOf<OpenInList>().toEqualTypeOf<ListOpenInResponseDto>();
});

it("copies every field of the list the page saves", () => {
  expect(toSaveOpenInCommand({ items: [TMUX, FINDER] }).props).toEqual({
    items: [TMUX, FINDER],
  });
});

it("copies every field of the list it answers, and whether the apps were detected", () => {
  expect(toOpenInList({ items: [TMUX, FINDER], detected: false })).toEqual({
    items: [TMUX, FINDER],
    detected: false,
  });
});

it("describes what an opening answers the same way in the contract and in core", () => {
  expectTypeOf<OpenInOpened>().toEqualTypeOf<OpenTaskResponseDto>();
  expectTypeOf<OpenFileResult>().toEqualTypeOf<OpenFileResponseDto>();
});

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";

it("hands core the task and the item to open, and nothing else", () => {
  expect(toOpenTaskCommand({ taskId: TASK_ID, itemId: "zed" }).props).toEqual({
    taskId: TASK_ID,
    itemId: "zed",
  });
  expect(toOpenInOpened({ shown: "~/Verdikt/x" })).toEqual({
    shown: "~/Verdikt/x",
  });
});

it("hands core the task and the file to open, and copies what it answers", () => {
  expect(
    toOpenFileCommand({
      taskId: TASK_ID,
      path: "docs/notes.md",
      with: "default-app",
    }).props,
  ).toEqual({ taskId: TASK_ID, path: "docs/notes.md", with: "default-app" });
  expect(
    toOpenFileResult({ outcome: "opened", name: "Zed", shown: "~/x.md" }),
  ).toEqual({ outcome: "opened", name: "Zed", shown: "~/x.md" });
  expect(
    toOpenFileResult({ outcome: "not-found", name: null, shown: null }),
  ).toEqual({ outcome: "not-found", name: null, shown: null });
});
