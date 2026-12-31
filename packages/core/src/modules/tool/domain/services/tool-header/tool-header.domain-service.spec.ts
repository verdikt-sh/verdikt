import { ToolCommentDomainService } from "@repo/core/modules/tool/domain/services/tool-comment/tool-comment.domain-service";
import { ToolHeaderDomainService } from "@repo/core/modules/tool/domain/services/tool-header/tool-header.domain-service";
import { ToolValuesDomainService } from "@repo/core/modules/tool/domain/services/tool-values/tool-values.domain-service";
import { describe, expect, it } from "vitest";

const headers = new ToolHeaderDomainService(
  new ToolCommentDomainService(),
  new ToolValuesDomainService(),
);

function read(...lines: string[]) {
  return headers.read(lines.join("\n"));
}

const EMPTY = {
  description: null,
  inputs: [],
  outputs: [],
  secrets: [],
  confirm: "none",
  timeoutMs: 600_000,
  notifier: false,
  trigger: false,
  problem: null,
};

const TEXT_INPUT = {
  type: "text",
  required: false,
  default: null,
  options: [],
  min: null,
  max: null,
  many: false,
  description: null,
};

describe("ToolHeaderDomainService", () => {
  it("reads every line of a header", () => {
    expect(
      read(
        "#!/usr/bin/env python3",
        "# Search public videos",
        "# about a topic. It asks the API.",
        "#",
        "# inputs:",
        "#   query: { type: text, required: true, description: What to look for }",
        "#   limit: { type: number, default: 30, min: 1, max: 100 }",
        "#   client: { type: choice, options: [acme, nova], many: true }",
        "#   dry-run: { type: switch, default: false }",
        "# outputs: [count, file]",
        "# secrets: [VIDEO_API_KEY]",
        "# confirm: once",
        "# timeout: 30s",
        "",
        "import json",
      ),
    ).toEqual({
      description: "Search public videos about a topic.",
      inputs: [
        {
          ...TEXT_INPUT,
          name: "query",
          required: true,
          description: "What to look for",
        },
        {
          ...TEXT_INPUT,
          name: "limit",
          type: "number",
          default: "30",
          min: 1,
          max: 100,
        },
        {
          ...TEXT_INPUT,
          name: "client",
          type: "choice",
          options: ["acme", "nova"],
          many: true,
        },
        { ...TEXT_INPUT, name: "dry-run", type: "switch", default: "false" },
      ],
      outputs: [
        { name: "count", type: "text", required: true },
        { name: "file", type: "text", required: true },
      ],
      secrets: ["VIDEO_API_KEY"],
      confirm: "once",
      timeoutMs: 30_000,
      notifier: false,
      trigger: false,
      problem: null,
    });
  });

  it.each([
    ["an empty file", ""],
    ["a script with no comment", "import json\nprint(1)\n"],
    ["a comment that only comes after the code", "print(1)\n# Then stops.\n"],
  ])("finds nothing in %s", (_what, source) => {
    expect(headers.read(source)).toEqual(EMPTY);
  });

  it("reads // comments, Windows line ends and a byte order mark", () => {
    expect(
      headers.read(
        "\uFEFF// Publish a report.\r\n//\r\n// confirm: true\r\n\r\nrun();\r\n",
      ),
    ).toMatchObject({
      description: "Publish a report.",
      confirm: "always",
      problem: null,
    });
  });

  it("goes on after a blank line, up to the first line of code", () => {
    expect(
      read("# Licence.", "", "# confirm: true", "", "set -e", "# timeout: 1s"),
    ).toMatchObject({ confirm: "always", timeoutMs: 600_000, problem: null });
  });

  it("reads lists written one item a line, and outputs with their type", () => {
    expect(
      read(
        "# secrets:",
        "# - A_KEY",
        "# - B_KEY",
        "# outputs:",
        "#   url: { type: url }",
        "#   note: { required: false }",
      ),
    ).toMatchObject({
      secrets: ["A_KEY", "B_KEY"],
      outputs: [
        { name: "url", type: "url", required: true },
        { name: "note", type: "text", required: false },
      ],
      problem: null,
    });
  });

  it("reads whether it receives notifications", () => {
    expect(read("# Publish.", "# notifier: true")).toMatchObject({
      notifier: true,
      problem: null,
    });
    expect(read("# Publish.", "# notifier: phone")).toMatchObject({
      notifier: false,
      problem: { line: 2 },
    });
  });

  it("reads whether it finds what starts an automation", () => {
    expect(read("# Watch.", "# trigger: true")).toMatchObject({
      trigger: true,
      problem: null,
    });
    expect(read("# Watch.", "# trigger: always")).toMatchObject({
      trigger: false,
      problem: { line: 2, reason: "`trigger:` is true or false." },
    });
  });

  it.each(["true", "once"])(
    "refuses confirm: %s beside trigger: true, since nobody is there to ask",
    (confirm) => {
      expect(
        read("# Watch.", "# trigger: true", `# confirm: ${confirm}`),
      ).toMatchObject({
        trigger: true,
        problem: {
          line: 3,
          reason:
            "A tool that says `trigger: true` runs with nobody to ask: remove `confirm:`.",
        },
      });
    },
  );

  it("reads a header whose lines are all shifted", () => {
    expect(
      read(
        "#   Publish.",
        "#   inputs:",
        "#     name: {}",
        "#   confirm: true",
      ),
    ).toMatchObject({
      description: "Publish.",
      inputs: [{ ...TEXT_INPUT, name: "name" }],
      confirm: "always",
      problem: null,
    });
  });

  it("keeps a sentence a sentence, whatever its colon", () => {
    expect(
      read(
        "# Note: this one is slow.",
        "# Usage: run it at night",
        "# See https://example.com: it says more",
        "# Confirm the order of a client.",
      ),
    ).toMatchObject({
      description: "Note: this one is slow.",
      confirm: "none",
      problem: null,
    });
  });

  it.each([
    ["# -*- coding: utf-8 -*-"],
    ["# frozen_string_literal: true"],
    ["# shellcheck disable=SC2086"],
    ["// @ts-check"],
    ["// eslint-disable no-console"],
  ])("does not take %s for the description", (line) => {
    const mark = line.startsWith("//") ? "//" : "#";
    expect(read(line, `${mark} Does it.`)).toMatchObject({
      description: "Does it.",
      problem: null,
    });
  });

  it("passes over the metadata block a Python script gives its runner", () => {
    expect(
      read(
        "# /// script",
        '# requires-python = ">=3.12"',
        '# dependencies = ["httpx"]',
        "# ///",
        "# Fetch the videos.",
      ),
    ).toMatchObject({ description: "Fetch the videos.", problem: null });
  });

  it("accepts confirm: false as no question", () => {
    expect(read("# confirm: false")).toMatchObject({
      confirm: "none",
      problem: null,
    });
  });

  describe("a badly written header is a problem with its line", () => {
    it.each([
      ["confirm: yes please", "`confirm:` is true or once, not `yes please`."],
      ["confirm: yes", "`confirm:` is true or once, not `yes`."],
      ["confirm:", "`confirm:` is true or once."],
      ["confirm:true", "Put a space after `confirm:`."],
      ["confirm = true", "Write it as `confirm: true`."],
      ["confirm true", "Write it as `confirm: true`."],
      ["Confirm: true", "Unknown key `Confirm`. Did you mean `confirm`?"],
      ["confrim: true", "Unknown key `confrim`. Did you mean `confirm`?"],
      [
        "confirmation: true",
        "Unknown key `confirmation`. Did you mean `confirm`?",
      ],
      ["secret: [A_KEY]", "Unknown key `secret`. Did you mean `secrets`?"],
      ["input:", "Unknown key `input`. Did you mean `inputs`?"],
      ["time-out: 3s", "Unknown key `time-out`. Did you mean `timeout`?"],
    ])("%s", (line, reason) => {
      expect(
        read("#!/bin/bash", "# Publish.", `# ${line}`, "ls"),
      ).toMatchObject({
        description: "Publish.",
        confirm: "always",
        problem: { reason, line: 3 },
      });
    });

    it.each([
      ["timeout: soon", "`timeout:` is 90s, 10m or 2h, from 1s to 24h."],
      ["timeout: 30", "`timeout:` is 90s, 10m or 2h, from 1s to 24h."],
      [
        "secrets: MY_KEY",
        "`secrets:` is a list of names, such as [MY_API_KEY].",
      ],
      ["secrets: [my key]", "A secret is named like MY_API_KEY, not `my key`."],
      ["secrets: [A_KEY, A_KEY]", "`secrets:` names `A_KEY` twice."],
      ["outputs: count", "`outputs:` is a list of names, such as [count, id]."],
      [
        "outputs: [a-b]",
        "An output is named with letters, digits and _, 64 at most, not `a-b`.",
      ],
      [
        "inputs: [name]",
        "`inputs:` gives each input its line, such as name: { type: text }.",
      ],
    ])("%s", (line, reason) => {
      expect(read("# Publish.", `# ${line}`).problem).toEqual({
        reason,
        line: 2,
      });
    });

    it.each([
      [
        "name: { type: url }",
        "The type of `name` is text, number, choice, file or switch.",
      ],
      [
        "name: { requird: true }",
        "Unknown key `requird` in `name`. Did you mean `required`?",
      ],
      ["name: { required: maybe }", "`required` of `name` is true or false."],
      [
        "name: { type: choice }",
        "`name` is a choice, so it lists its options.",
      ],
      [
        "name: { type: number, min: 3, max: 1 }",
        "The min of `name` is above its max.",
      ],
      [
        "name: { type: number, default: many }",
        "The default of `name` is not a number.",
      ],
      [
        "name: { type: choice, options: [a], default: b }",
        "The default of `name` is not one of its options.",
      ],
      [
        "name: { type: switch, default: on }",
        "The default of `name` is true or false.",
      ],
      ["name: text", "`name` is written as name: { type: text }."],
      [
        "my name: {}",
        "An input is named with letters, digits, - and _, not `my name`.",
      ],
    ])("inputs, %s", (line, reason) => {
      expect(read("# inputs:", "#   first: {}", `#   ${line}`).problem).toEqual(
        { reason, line: 3 },
      );
    });

    it("says where the YAML breaks", () => {
      const { problem, confirm } = read(
        "# Publish.",
        "# confirm: true",
        "# outputs: [count",
        "# ",
      );
      expect(problem?.line).toBe(3);
      expect(problem?.reason).toMatch(/^The header is not valid YAML: /u);
      expect(confirm).toBe("always");
    });

    it("refuses the same key twice", () => {
      expect(read("# confirm: true", "# confirm: false")).toMatchObject({
        confirm: "always",
        problem: { line: 2 },
      });
    });

    it("tells the first problem of the file", () => {
      expect(
        read("# timeout: never", "# secret: [A]", "# confirm: maybe").problem,
      ).toMatchObject({ line: 1 });
    });

    it.each([
      ["below the code", ["import json", "# confirm: true"]],
      ["in a block comment", ["/*", " * confirm: once", " */"]],
      ["in a block comment of one line", ["/* confirm: true */"]],
    ])("refuses a confirm: %s, which nobody would read", (_where, lines) => {
      const { problem, confirm } = read(...lines);
      expect(problem?.reason).toBe(
        "`confirm:` goes in the first comment of the file, written with # or //.",
      );
      expect(confirm).toBe("always");
    });

    it("holds against aliases that grow without end", () => {
      const { problem } = read(
        "# inputs:",
        "#   a: &a [x, x, x, x, x, x, x, x, x, x]",
        "#   b: &b [*a, *a, *a, *a, *a, *a, *a, *a, *a, *a]",
        "#   c: &c [*b, *b, *b, *b, *b, *b, *b, *b, *b, *b]",
        "#   d: [*c, *c, *c, *c, *c, *c, *c, *c, *c, *c]",
      );
      expect(problem).not.toBeNull();
    });

    it("caps the outputs at 100", () => {
      const outputs = Array.from({ length: 101 }, (_, index) => `o${index}`);
      expect(read(`# outputs: [${outputs.join(", ")}]`).problem?.reason).toBe(
        "`outputs:` names 100 outputs at most.",
      );
    });
  });
});
