import type { RunnersOf } from "@repo/host/command/command-plan";
import { ToolAnswerRunner } from "@repo/host/command/runners/tool/tool-answer.runner";
import { ToolCallsRunner } from "@repo/host/command/runners/tool/tool-calls.runner";
import { ToolChangeRunner } from "@repo/host/command/runners/tool/tool-change.runner";
import { ToolCheckRunner } from "@repo/host/command/runners/tool/tool-check.runner";
import { ToolCreateRunner } from "@repo/host/command/runners/tool/tool-create.runner";
import { ToolDeleteRunner } from "@repo/host/command/runners/tool/tool-delete.runner";
import { ToolGuideRunner } from "@repo/host/command/runners/tool/tool-guide.runner";
import { ToolListRunner } from "@repo/host/command/runners/tool/tool-list.runner";
import { ToolOpenRunner } from "@repo/host/command/runners/tool/tool-open.runner";
import { ToolQuestionsRunner } from "@repo/host/command/runners/tool/tool-questions.runner";
import { ToolRunRunner } from "@repo/host/command/runners/tool/tool-run.runner";
import { ToolShowRunner } from "@repo/host/command/runners/tool/tool-show.runner";
import { ToolStopRunner } from "@repo/host/command/runners/tool/tool-stop.runner";
import { ToolWaitRunner } from "@repo/host/command/runners/tool/tool-wait.runner";
import { ToolWriteRunner } from "@repo/host/command/runners/tool/tool-write.runner";

export const toolRunners: RunnersOf<"tool"> = {
  "tool answer": new ToolAnswerRunner(),
  "tool calls": new ToolCallsRunner(),
  "tool change": new ToolChangeRunner(),
  "tool check": new ToolCheckRunner(),
  "tool create": new ToolCreateRunner(),
  "tool delete": new ToolDeleteRunner(),
  "tool guide": new ToolGuideRunner(),
  "tool list": new ToolListRunner(),
  "tool open": new ToolOpenRunner(),
  "tool questions": new ToolQuestionsRunner(),
  "tool run": new ToolRunRunner(),
  "tool show": new ToolShowRunner(),
  "tool stop": new ToolStopRunner(),
  "tool wait": new ToolWaitRunner(),
  "tool write": new ToolWriteRunner(),
};
