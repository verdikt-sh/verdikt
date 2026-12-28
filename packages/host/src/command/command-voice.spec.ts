import { tableMarks } from "@repo/host/command/command-layout";
import {
  type CommandVoice,
  drawnText,
  errorText,
  jsonText,
  noteText,
} from "@repo/host/command/command-voice";
import { describe, expect, it } from "vitest";

const PLAIN: CommandVoice = { json: false, name: "verdikt", width: null };
const REFUSED = {
  code: "COMMAND.NO_RUN",
  message: "This task has no run.",
  help: "verdikt run list --all",
};

describe("how a command speaks", () => {
  it("writes the letters a terminal obeys as escapes in its data", () => {
    const title = "a\u202Eb\u009Bc\u2028d";
    const text = jsonText({ title });
    expect(text).toBe(String.raw`{"title":"a\u202eb\u009bc\u2028d"}`);
    expect(JSON.parse(text)).toEqual({ title });
  });

  it("names the command as it was typed in every hint, and in no title", () => {
    const beta = { ...PLAIN, name: "verdikt-beta" };
    expect(
      drawnText(
        'Archived "verdikt task list is slow". Undo: verdikt task restore 7f3a\nverdikt task archive <task>',
        beta,
      ),
    ).toBe(
      'Archived "verdikt task list is slow". Undo: verdikt-beta task restore 7f3a\nverdikt-beta task archive <task>',
    );
    expect(errorText(REFUSED, beta)).toContain("Try: verdikt-beta run list");
  });

  it("shows a script whole when it holds the marks a table is drawn with", () => {
    const hidden = `echo ${" ".repeat(150)}\uFDD1; touch taken #\uFDD4`;
    const script = `# setup\uFDD3\n${hidden}`;
    const said = drawnText(
      `${tableMarks([["ID", "NAME"]])}\n${script}\n${tableMarks([["a", "b"]])}`,
      { name: "verdikt", width: 100 },
    );
    expect(said).toBe(
      `ID  NAME\n# setup\necho ${" ".repeat(150)}; touch taken #\na  b`,
    );
  });

  it("gives an error and a note as one object on a line with --json", () => {
    const json = { ...PLAIN, json: true };
    expect(
      JSON.parse(errorText({ ...REFUSED, data: { taskId: "t" } }, json)),
    ).toEqual({ error: { ...REFUSED, data: { taskId: "t" } } });
    expect(JSON.parse(noteText({ text: "One\nTwo" }, json))).toEqual({
      note: { message: "One\nTwo" },
    });
  });
});
