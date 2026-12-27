import { ToolCommandDomainService } from "@repo/core/modules/tool/domain/services/tool-command/tool-command.domain-service";
import { TOOL_GUIDE } from "@repo/core/modules/tool/domain/tool/tool-guide.catalog";
import { expect, it } from "vitest";

it("names only words the command of a session knows", () => {
  const commands = new ToolCommandDomainService();
  const named = [
    ...TOOL_GUIDE.matchAll(/"\$VERDIKT_COMMAND" tool ([a-z]+(?: <tool>)?)/gu),
  ].map(([, words = ""]) => commands.read(words.split(" ")).kind);

  expect(named).toEqual(["list", "check"]);
  expect(TOOL_GUIDE).not.toMatch(/\bverdikt tool\b/u);
});
