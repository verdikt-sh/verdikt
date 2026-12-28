import type { RunnersOf } from "@repo/host/command/command-plan";
import { FileListRunner } from "@repo/host/command/runners/file/file-list.runner";
import { FileReadRunner } from "@repo/host/command/runners/file/file-read.runner";

export const fileRunners: RunnersOf<"file"> = {
  "file read": new FileReadRunner(),
  "file list": new FileListRunner(),
};
