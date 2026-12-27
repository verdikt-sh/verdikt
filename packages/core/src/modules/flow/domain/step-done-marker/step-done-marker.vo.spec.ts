import { StepDoneMarkerVO } from "@repo/core/modules/flow/domain/step-done-marker/step-done-marker.vo";
import { describe, expect, it } from "vitest";

function signalled(message: string | null): boolean {
  return new StepDoneMarkerVO({ message }).isSignalled();
}

describe("StepDoneMarkerVO", () => {
  it("is signalled by the marker alone on the last non-empty line", () => {
    expect(signalled("Research written.\n\n<verdikt-step-done/>")).toBe(true);
    expect(signalled("<verdikt-step-done/>")).toBe(true);
  });

  it("ignores the spaces and the empty lines around the last line", () => {
    expect(signalled("Done.\n  <verdikt-step-done/>  \n\n  \n")).toBe(true);
    expect(signalled("Done.\r\n<verdikt-step-done/>\r\n")).toBe(true);
  });

  it("is not signalled by a marker in the middle of the reply", () => {
    expect(signalled("<verdikt-step-done/>\nThen I will go on.")).toBe(false);
  });

  it("is not signalled by a marker that shares its line with other text", () => {
    expect(signalled("I end with <verdikt-step-done/>")).toBe(false);
    expect(signalled("`<verdikt-step-done/>`")).toBe(false);
  });

  it("is not signalled by a marker quoted in a code block", () => {
    expect(
      signalled("Write this when done:\n```\n<verdikt-step-done/>\n```"),
    ).toBe(false);
    expect(signalled("Example:\n```text\n<verdikt-step-done/>")).toBe(false);
  });

  it.each([
    ["a shorter fence inside it", "````md\n```\n<verdikt-step-done/>"],
    ["a fence of the other kind inside it", "~~~\n```\n<verdikt-step-done/>"],
    ["a fence with a language inside it", "```md\n```ts\n<verdikt-step-done/>"],
    ["tildes, with a backtick in its title", "~~~ a`b\n<verdikt-step-done/>"],
    [
      "a nested fence of equal length, whose end closes the outer one and whose last fence opens another",
      "```md\n```ts\nconst a = 1;\n```\n```\n<verdikt-step-done/>",
    ],
    [
      "a closing fence indented by four spaces",
      "```ts\nconst a = 1;\n    ```\n<verdikt-step-done/>",
    ],
    [
      "a closing fence indented by a tab",
      "```ts\nconst a = 1;\n\t```\n<verdikt-step-done/>",
    ],
    ["a fence on a bullet's line", "- ```\n  <verdikt-step-done/>"],
    ["a fence on a numbered line", "10. ```sh\n    <verdikt-step-done/>"],
    ["a fence in a nested list item", "- 1. ```\n     <verdikt-step-done/>"],
    [
      "a fence under a list item's text",
      "10. Run:\n\n    ```sh\n    <verdikt-step-done/>",
    ],
    [
      "a fence that follows a quote's code block",
      "> ```\n> a\n```\n<verdikt-step-done/>",
    ],
    [
      "a fence under the text of a bullet, set by a tab",
      "-\tRun:\n    ```\n    <verdikt-step-done/>",
    ],
    ["a fence on a plus bullet", "+ ```\n  <verdikt-step-done/>"],
    ["a fence on a star bullet", "* ```\n  <verdikt-step-done/>"],
    [
      "a fence on a bullet that ends a paragraph",
      "Run:\n- ```\n  <verdikt-step-done/>",
    ],
    [
      "a fence on a first number that ends a paragraph",
      "Run:\n1. ```\n   <verdikt-step-done/>",
    ],
    [
      "a fence on a number in a bullet that ends a paragraph",
      "Run:\n- 2. ```\n     <verdikt-step-done/>",
    ],
    [
      "a fence on a numbered line, after a tab",
      "10.\t```\n    <verdikt-step-done/>",
    ],
    [
      "a fence under an empty bullet, less indented than its content",
      "-\n ```\na\n<verdikt-step-done/>",
    ],
  ])("is not signalled in a code block left open by %s", (_name, message) => {
    expect(signalled(message)).toBe(false);
  });

  it.each([
    [
      "a heading in a quote with no space",
      "># Example\n    <verdikt-step-done/>",
    ],
    ["a quote's code block", "> ```\n> a\n    <verdikt-step-done/>"],
    ["a line of stars", "* * *\n    <verdikt-step-done/>"],
    ["an empty bullet and a blank line", "-\n\n    <verdikt-step-done/>"],
    ["an empty nested item", "- 1.\n\n      <verdikt-step-done/>"],
    ["an underlined heading", "Example\n===\n    <verdikt-step-done/>"],
    [
      "an empty bullet that goes on from a paragraph",
      "Done\n*\n\n    <verdikt-step-done/>",
    ],
  ])(
    "is not signalled by a marker in an indented code block after %s",
    (_name, message) => {
      expect(signalled(message)).toBe(false);
    },
  );

  it("is not signalled by a marker in an indented code block", () => {
    expect(signalled("Example:\n\n    <verdikt-step-done/>")).toBe(false);
    expect(signalled("# Example\n\t<verdikt-step-done/>")).toBe(false);
  });

  it.each([
    ["a list item's text", "- Done.\n\n    <verdikt-step-done/>"],
    ["a paragraph", "Done.\n    <verdikt-step-done/>"],
    ["a list item's lazy paragraph", "10. Done\nnow\n    <verdikt-step-done/>"],
    ["a quote's text", "> Done.\n    <verdikt-step-done/>"],
    ["a paragraph with a wide gap", "Done    now\n    <verdikt-step-done/>"],
    ["a line of dashes with a text", "- - - a\n    <verdikt-step-done/>"],
    ["a line that holds a #", "See # 1\n    <verdikt-step-done/>"],
    ["a line that ends in dashes", "Done\nand ---\n    <verdikt-step-done/>"],
    ["a line that starts with dashes", "Done\n--now\n    <verdikt-step-done/>"],
    [
      "a quote's paragraph and a line of equal signs",
      "> Done\n===\n    <verdikt-step-done/>",
    ],
    [
      "a quote's closed code block and its text",
      "> ```\n> ```\n> Done\n    <verdikt-step-done/>",
    ],
    ["a bullet that ends in dashes", "- Done ---\n\n    <verdikt-step-done/>"],
    [
      "a list item whose lazy paragraph a blank line ends",
      "10. Done\nnow\n\n    <verdikt-step-done/>",
    ],
    [
      "a year in a paragraph, with a fence after it",
      "Since\n2024. ```\n      <verdikt-step-done/>",
    ],
    [
      "a dash in a paragraph, with a fence after it",
      "See - ```\n        <verdikt-step-done/>",
    ],
  ])(
    "is signalled by an indented marker that goes on from %s",
    (_name, message) => {
      expect(signalled(message)).toBe(true);
    },
  );

  it.each([
    [
      "a closed code block of a bullet",
      "- ```\n  a\n  ```\n<verdikt-step-done/>",
    ],
    [
      "a closed code block of a numbered item, four spaces deep",
      "10. Run:\n\n    ```sh\n    a\n    ```\n\n<verdikt-step-done/>",
    ],
    [
      "a list item that ends with its code block open",
      "- ```\n  a\n<verdikt-step-done/>",
    ],
    [
      "a quote that ends with its code block open",
      "> ```\n> a\n\n<verdikt-step-done/>",
    ],
    [
      "a fence indented by four spaces, which is code itself",
      "Example:\n\n    ```\n\n<verdikt-step-done/>",
    ],
    [
      "a year that starts a line of a paragraph",
      "Since\n2024. ```\n<verdikt-step-done/>",
    ],
    ["a line of dashes", "- - -\n<verdikt-step-done/>"],
    [
      "a code block that shows an open fence",
      "````md\n```ts\nconst a = 1;\n````\n<verdikt-step-done/>",
    ],
    [
      "a code block closed by a longer fence",
      "~~~\n```\n~~~~  \n<verdikt-step-done/>",
    ],
    [
      "a line that starts with inline code in three backticks",
      "```pnpm test``` passes.\n<verdikt-step-done/>",
    ],
    [
      "a line that names a fence further on",
      "I closed the ``` fence.\n<verdikt-step-done/>",
    ],
    [
      "a code block of a list item that held a bullet",
      "10. - a\n    ```\n    b\n    ```\n<verdikt-step-done/>",
    ],
    [
      "a wide bullet that ends with its code block open",
      "-   ```\n   <verdikt-step-done/>",
    ],
    [
      "the widest bullet that ends with its code block open",
      "-    ```\n  <verdikt-step-done/>",
    ],
    [
      "a bullet of indented code that ends with its code block open",
      "-     a\n  ```\n  b\n<verdikt-step-done/>",
    ],
  ])("is signalled after %s", (_name, message) => {
    expect(signalled(message)).toBe(true);
  });

  it("is signalled by a marker after a closed code block", () => {
    expect(signalled("```ts\nconst a = 1;\n```\n<verdikt-step-done/>")).toBe(
      true,
    );
  });

  it("is not signalled without a message, nor by another marker", () => {
    expect(signalled(null)).toBe(false);
    expect(signalled("")).toBe(false);
    expect(signalled("<verdikt-step-done>")).toBe(false);
  });

  it.each([
    ["Research written.\n\n<verdikt-step-done/>", "Research written."],
    ["Done.\r\n  <verdikt-step-done/>  \r\n", "Done."],
    ["<verdikt-step-done/>", ""],
  ])("is taken out of a reply it ends: %j", (message, text) => {
    expect(new StepDoneMarkerVO({ message }).withoutMarker()).toBe(text);
  });

  it.each([
    "I end with <verdikt-step-done/>",
    "Example:\n```text\n<verdikt-step-done/>",
    "<verdikt-step-done/>\nThen I will go on.",
  ])("stays in a reply that quotes it: %j", (message) => {
    expect(new StepDoneMarkerVO({ message }).withoutMarker()).toBe(message);
  });
});
