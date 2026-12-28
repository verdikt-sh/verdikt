import { describe, expect, it } from "vitest";

import {
  commandQuestionNote,
  commandQuestionTitle,
} from "~/lib/command-question-text";

describe("commandQuestionTitle", () => {
  it("says who wants to do what, to every object of the question", () => {
    expect(
      commandQuestionTitle({
        asker: "Claude",
        action: "delete",
        subjects: ["plan.md", "notes.md"],
      }),
    ).toBe("Claude wants to delete plan.md, notes.md.");
  });

  it("adds no space for a question about no object", () => {
    expect(
      commandQuestionTitle({
        asker: "Codex",
        action: "quit Verdikt",
        subjects: [],
      }),
    ).toBe("Codex wants to quit Verdikt.");
  });

  it("adds no full stop to a title that already ends a sentence", () => {
    expect(
      commandQuestionTitle({
        asker: "Claude",
        action: "answer",
        subjects: ["Ship it?"],
      }),
    ).toBe("Claude wants to answer Ship it?");
  });
});

describe("commandQuestionNote", () => {
  const question = {
    details: ["To Northwind"],
    cannotUndo: false,
    lasting: null,
  };

  it("gives the details", () => {
    expect(commandQuestionNote(question, { detailed: true })).toBe(
      "To Northwind.",
    );
  });

  it("says nothing when a review shows the details instead", () => {
    expect(commandQuestionNote(question, { detailed: false })).toBeUndefined();
  });

  it("still warns of what cannot be undone when a review shows the details", () => {
    expect(
      commandQuestionNote(
        { ...question, cannotUndo: true },
        { detailed: false },
      ),
    ).toMatch(/undo/iu);
  });
});
