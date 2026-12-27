import { ToolLanguageDomainService } from "@repo/core/modules/tool/domain/services/tool-language/tool-language.domain-service";
import { describe, expect, it } from "vitest";

const languages = new ToolLanguageDomainService();

describe("ToolLanguageDomainService", () => {
  it.each([
    [
      { extension: ".py", content: "" },
      { language: "py", runsWith: "python3" },
    ],
    [
      { extension: ".js", content: "" },
      { language: "js", runsWith: "node" },
    ],
    [
      { extension: ".mjs", content: "" },
      { language: "js", runsWith: "node" },
    ],
    [
      { extension: ".ts", content: "" },
      { language: "ts", runsWith: "node" },
    ],
    [
      { extension: ".sh", content: "" },
      { language: "sh", runsWith: "bash" },
    ],
    [
      { extension: ".rb", content: "" },
      { language: "rb", runsWith: "ruby" },
    ],
    [
      { extension: ".sh", content: "#!/bin/zsh -f\n" },
      { language: "sh", runsWith: "zsh" },
    ],
    [
      { extension: ".py", content: "#!/usr/bin/env python3.12" },
      { language: "py", runsWith: "python3.12" },
    ],
    [
      { extension: ".ts", content: "#!/usr/bin/env -S deno run" },
      { language: "ts", runsWith: "deno" },
    ],
    [
      { extension: null, content: "#!/usr/bin/env A=b node" },
      { language: "js", runsWith: "node" },
    ],
    [
      { extension: null, content: "#!/usr/bin/python3" },
      { language: "py", runsWith: "python3" },
    ],
    [
      { extension: null, content: "#!/usr/bin/perl" },
      { language: null, runsWith: "perl" },
    ],
  ] as const)("reads %j", (file, expected) => {
    expect(languages.languageOf(file)).toEqual(expected);
  });

  it.each([
    [
      { extension: ".py", content: "print(1)\n" },
      { program: "python3", command: "python3", args: ["/t/a"] },
    ],
    [
      { extension: ".sh", content: "" },
      { program: "bash", command: "bash", args: ["/t/a"] },
    ],
    [
      { extension: ".py", content: "#!/usr/bin/env python3.12\n" },
      {
        program: "python3.12",
        command: "/usr/bin/env",
        args: ["python3.12", "/t/a"],
      },
    ],
    [
      { extension: null, content: "#!/bin/zsh -f\n" },
      { program: "/bin/zsh", command: "/bin/zsh", args: ["-f", "/t/a"] },
    ],
  ] as const)("runs %j with its interpreter", (file, expected) => {
    expect(languages.commandOf({ ...file, path: "/t/a" })).toEqual(expected);
  });
});
