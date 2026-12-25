import { frontmatterOf } from "@repo/core/libs/frontmatter/frontmatter";
import { describe, expect, it } from "vitest";

function fieldsOf(text: string): Record<string, string> {
  return Object.fromEntries(frontmatterOf(text).fields);
}

describe("frontmatterOf", () => {
  it("reads plain values and gives the body after the closing line", () => {
    const read = frontmatterOf(
      "---\nname: create-plan\ndescription: Write a plan: phases, checks\n---\n# Plan\n\nBody.\n",
    );

    expect(Object.fromEntries(read.fields)).toEqual({
      name: "create-plan",
      description: "Write a plan: phases, checks",
    });
    expect(read.body).toBe("# Plan\n\nBody.\n");
  });

  it("reads single-quoted and double-quoted values, with their escapes", () => {
    expect(
      fieldsOf(
        "---\nname: 'it''s'\ndescription: \"Say \\\"hi\\\"\\nthen go\"\n---\n",
      ),
    ).toEqual({ name: "it's", description: 'Say "hi"\nthen go' });
  });

  it("drops a comment after a plain value, and keeps a # inside a word", () => {
    expect(fieldsOf("---\nname: c#-tools # a comment\n---\n")).toEqual({
      name: "c#-tools",
    });
  });

  it("reads a literal block, keeping its line breaks and one final one", () => {
    expect(
      fieldsOf(
        "---\ndescription: |\n  First line\n    indented\n\n  Last\nname: x\n---\n",
      ),
    ).toEqual({ description: "First line\n  indented\n\nLast\n", name: "x" });
  });

  it("reads a folded block, joining its lines with spaces", () => {
    expect(
      fieldsOf("---\ndescription: >\n  One\n  two\n\n  three\n---\n"),
    ).toEqual({ description: "One two\nthree\n" });
  });

  it("strips or keeps the final line breaks of a block by its - or + sign", () => {
    expect(fieldsOf("---\na: |-\n  kept\n\nb: >+\n  kept\n\n---\n")).toEqual({
      a: "kept",
      b: "kept\n\n",
    });
  });

  it("folds a plain value that goes on over indented lines", () => {
    expect(
      fieldsOf(
        "---\ndescription: Reviews a branch\n  along three axes.\n---\n",
      ),
    ).toEqual({ description: "Reviews a branch along three axes." });
  });

  it("reads Windows line endings", () => {
    expect(fieldsOf("---\r\nname: tdd\r\n---\r\nBody\r\n")).toEqual({
      name: "tdd",
    });
  });

  it("finds no fields in a file that does not open with ---", () => {
    const read = frontmatterOf("# Title\n---\nname: x\n---\n");

    expect(read.fields.size).toBe(0);
    expect(read.body).toBe("# Title\n---\nname: x\n---\n");
  });

  it("finds no fields when the frontmatter never closes", () => {
    const read = frontmatterOf("---\nname: x\n");

    expect(read.fields.size).toBe(0);
    expect(read.body).toBe("---\nname: x\n");
  });

  it("leaves out a field it cannot read, and keeps the others", () => {
    expect(
      fieldsOf(
        '---\nallowed-tools:\n  - Read\n  - Bash\nmeta: { a: 1 }\nlist: [a, b]\nquoted: "never closed\nname: tdd\n---\n',
      ),
    ).toEqual({ name: "tdd" });
  });

  it("leaves out a field with no value, and keeps a quoted empty one", () => {
    expect(fieldsOf("---\nname:\ndescription: ''\n---\n")).toEqual({
      description: "",
    });
  });

  it("leaves out a double-quoted value with an escape YAML does not have", () => {
    expect(fieldsOf('---\nname: "a\\qb"\ndescription: ok\n---\n')).toEqual({
      description: "ok",
    });
  });

  it("leaves out an anchor, an alias or a tagged value", () => {
    expect(
      fieldsOf("---\na: &x one\nb: *x\nc: !!str two\nname: tdd\n---\n"),
    ).toEqual({ name: "tdd" });
  });

  it("leaves out a block whose header or indentation it does not read", () => {
    expect(
      fieldsOf(
        "---\na: |2\n    two\nb: >1-\n  one\nc: |text\nd: |\n\ttab\nname: tdd\n---\n",
      ),
    ).toEqual({ name: "tdd" });
  });

  it("keeps the line breaks around a more indented line of a folded block", () => {
    expect(
      fieldsOf("---\na: >\n  one\n    two\n  three\n  four\n---\n"),
    ).toEqual({ a: "one\n  two\nthree four\n" });
  });

  it("keeps a line of blanks that holds a tab in a block, as text", () => {
    expect(
      fieldsOf(
        "---\na: |\n  \t\nb: >\n  one\n  \t\n  two\nc: |\n \t\n  n\n---\n",
      ),
    ).toEqual({ a: "\t\n", b: "one\n\t\ntwo\n", c: "\t\n n\n" });
  });

  it("leaves out a block that starts with a tab, and keeps the others", () => {
    expect(fieldsOf("---\na: |\n\t\nname: tdd\n---\n")).toEqual({
      name: "tdd",
    });
  });

  it("drops the comments under a block that are less indented than its text", () => {
    expect(
      fieldsOf(
        "---\na: |\n  one\n # two\nb: >\n  one\n\n #\n   # deeper\nc: |+\n  one\n\n # two\n\nname: tdd\n---\n",
      ),
    ).toEqual({ a: "one\n", b: "one\n", c: "one\n\n", name: "tdd" });
  });

  it("loses no line of a block that goes on after a less indented comment", () => {
    expect(fieldsOf("---\na: |\n  one\n # two\n  three\n---\n")).toEqual({
      a: " one\n# two\n three\n",
    });
  });

  it("keeps a line that starts with # as text when the block is not less indented", () => {
    expect(fieldsOf("---\na: |\n #\n  n\nb: |\n  # one\n---\n")).toEqual({
      a: "#\n n\n",
      b: "# one\n",
    });
  });

  it("keeps the empty lines a block starts with, and those of a kept block with no content", () => {
    expect(fieldsOf("---\na: >\n\n  x\n  y\nb: |+\n\nc: |\n\n---\n")).toEqual({
      a: "\nx y\n",
      b: "\n",
      c: "",
    });
  });

  it("keeps a no-break space, which is no blank to YAML", () => {
    expect(fieldsOf("---\ndescription: Issue n°\u00a0#12\n---\n")).toEqual({
      description: "Issue n°\u00a0#12",
    });
  });

  it("folds a quoted value that goes on over indented lines", () => {
    expect(
      fieldsOf(
        "---\na: \"Say \\\"hi\\\"\n  then go\n\n  home\" # done\nb: 'it''s\n  here'\n---\n",
      ),
    ).toEqual({ a: 'Say "hi" then go\nhome', b: "it's here" });
  });

  it("reads a value that starts on the line below its key", () => {
    expect(
      fieldsOf(
        '---\na:\n  "Solve: problems\n  with proofs"\nb: # a comment\n  Reviews a branch\n  along three axes.\n---\n',
      ),
    ).toEqual({
      a: "Solve: problems with proofs",
      b: "Reviews a branch along three axes.",
    });
  });

  it("leaves out a double-quoted value with an escaped line break", () => {
    expect(fieldsOf('---\na: "one\\\n  two"\nname: tdd\n---\n')).toEqual({
      name: "tdd",
    });
  });

  it("opens after a byte order mark, and with blanks after ---", () => {
    const read = frontmatterOf("\uFEFF--- \nname: tdd\n---\t\nBody\n");

    expect(Object.fromEntries(read.fields)).toEqual({ name: "tdd" });
    expect(read.body).toBe("Body\n");
  });

  it("takes for a key only a word at the start of a line, with a blank after its colon", () => {
    expect(
      fieldsOf(
        "---\nname: tdd\ntools:\n- name: Read\n- model: opus\nurl:x\n---\n",
      ),
    ).toEqual({ name: "tdd" });
  });

  it("leaves out a quoted value with a text after its quote, and a value that opens with ?", () => {
    expect(
      fieldsOf("---\na: \"one\" two\nb: 'one' two\nc: ? x\nname: tdd\n---\n"),
    ).toEqual({ name: "tdd" });
  });

  it("leaves out two quoted values on one line", () => {
    expect(
      fieldsOf("---\na: \"one\" \"two\"\nb: 'one' 'two'\nname: tdd\n---\n"),
    ).toEqual({ name: "tdd" });
  });

  it("closes on a line of three dashes only", () => {
    const read = frontmatterOf("---\n----\n--- x\nname: tdd\n---\nBody\n");

    expect(Object.fromEntries(read.fields)).toEqual({ name: "tdd" });
    expect(read.body).toBe("Body\n");
  });

  it.each([
    { name: "a double-quoted value", value: '"foo" # C:\\', read: "foo" },
    {
      name: "a double-quoted value, with quotes in it",
      value: '"foo" # say "x" \\',
      read: "foo",
    },
    { name: "a single-quoted value", value: "'foo' # C:\\", read: "foo" },
    { name: "a plain value", value: "foo # C:\\", read: "foo" },
  ])(
    "drops a comment that ends in a backslash after $name",
    ({ value, read }) => {
      expect(fieldsOf(`---\na: ${value}\nname: tdd\n---\n`)).toEqual({
        a: read,
        name: "tdd",
      });
    },
  );

  it("reads a quoted value with a comment on a line of its own under it", () => {
    expect(fieldsOf('---\na: "one\n  two"\n\n  # C:\\\n---\n')).toEqual({
      a: "one two",
    });
  });

  const LONG_BLANK = " ".repeat(300_000);

  it.each([
    {
      name: "inside a value",
      value: `x${LONG_BLANK}y`,
      read: `x${LONG_BLANK}y`,
    },
    {
      name: "before a line separator",
      value: `${LONG_BLANK}\u2028`,
      read: null,
    },
    { name: "after a quoted value", value: `"x"${LONG_BLANK}y`, read: null },
    { name: "after a block's sign", value: `|${LONG_BLANK}y`, read: null },
  ])(
    "reads a long run of blanks $name in linear time, which a quadratic reader would not finish",
    ({ value, read }) => {
      const { fields } = frontmatterOf(`---\na: ${value}\nname: tdd\n---\n`);

      expect(fields.get("name")).toBe("tdd");
      expect((fields.get("a") ?? null) === read).toBe(true);
    },
  );
});
