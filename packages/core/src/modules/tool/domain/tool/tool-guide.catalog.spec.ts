import { ToolCommandDomainService } from "@repo/core/modules/tool/domain/services/tool-command/tool-command.domain-service";
import { TOOL_GUIDE } from "@repo/core/modules/tool/domain/tool/tool-guide.catalog";
import {
  KEY_REFUSED_CODE,
  SERVICE_DOWN_CODES,
  SINCE_VARIABLE,
  TRIGGER_WORDS,
} from "@repo/core/modules/tool/domain/tool/trigger-tool.catalog";
import {
  CAN_REPLY_INPUT,
  CHOICE_OUTPUT,
  CHOICES_INPUT,
  REPLY_OUTPUT,
} from "@repo/core/modules/tool/services/tool-notifier/tool-notifier.service";
import { expect, it } from "vitest";

it("names the inputs and the outputs a notifier tool can declare", () => {
  for (const word of [
    "notifier: true",
    CHOICES_INPUT,
    CAN_REPLY_INPUT,
    CHOICE_OUTPUT,
    REPLY_OUTPUT,
  ]) {
    expect(TOOL_GUIDE).toContain(word);
  }
});

it("names what a trigger tool is given, what it prints and how it exits", () => {
  for (const word of [
    "trigger: true",
    SINCE_VARIABLE,
    ...Object.values(TRIGGER_WORDS),
    String(KEY_REFUSED_CODE),
    ...SERVICE_DOWN_CODES.map(String),
    "names the change",
  ]) {
    expect(TOOL_GUIDE).toContain(word);
  }
});

it("names only words the command of a session knows", () => {
  const commands = new ToolCommandDomainService();
  const named = [
    ...TOOL_GUIDE.matchAll(/"\$VERDIKT_COMMAND" tool ([a-z]+(?: <tool>)?)/gu),
  ].map(([, words = ""]) => commands.read(words.split(" ")).kind);

  expect(named).toEqual(["list", "check"]);
  expect(TOOL_GUIDE).not.toMatch(/\bverdikt tool\b/u);
});
