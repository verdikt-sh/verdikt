import { describe, expect, it } from "vitest";

import { pathsOf, withPaths } from "~/components/flow-fields/dropped-paths";

const ON_DISK: Record<string, string> = {
  "notes.md": "/Users/me/notes.md",
  "incident 0811.md": "/Users/me/Downloads/incident 0811.md",
};

function pathOfFile(dropped: File): string | null {
  return ON_DISK[dropped.name] ?? null;
}

function file(name: string): File {
  return new File(["x"], name);
}

describe("pathsOf", () => {
  it("gives the path on disk of each file, in order", () => {
    expect(
      pathsOf([file("notes.md"), file("incident 0811.md")], pathOfFile),
    ).toEqual({
      paths: ["/Users/me/notes.md", "/Users/me/Downloads/incident 0811.md"],
      missing: 0,
    });
  });

  it("leaves out a file with no path on disk, and counts it", () => {
    expect(
      pathsOf([file("image.png"), file("notes.md"), file("a.png")], pathOfFile),
    ).toEqual({ paths: ["/Users/me/notes.md"], missing: 2 });
  });

  it("gives no path when no file has one", () => {
    expect(pathsOf([file("notes.md")], () => null)).toEqual({
      paths: [],
      missing: 1,
    });
  });
});

describe("withPaths", () => {
  it("puts a path and a space in an empty draft, the caret at the end", () => {
    expect(withPaths("", ["/Users/me/notes.md"])).toEqual({
      text: "/Users/me/notes.md ",
      caret: 19,
    });
  });

  it("adds a space before the path when the draft does not end with a blank", () => {
    expect(withPaths("Read", ["/Users/me/notes.md"]).text).toBe(
      "Read /Users/me/notes.md ",
    );
  });

  it("adds no second space when the draft ends with a blank", () => {
    expect(withPaths("Read ", ["/a.md"]).text).toBe("Read /a.md ");
    expect(withPaths("Read\n", ["/a.md"]).text).toBe("Read\n/a.md ");
  });

  it("joins several paths with spaces", () => {
    expect(withPaths("Compare", ["/a.md", "/b.md"]).text).toBe(
      "Compare /a.md /b.md ",
    );
  });

  it("wraps a path holding a blank in double quotes", () => {
    expect(withPaths("", ["/Users/me/Downloads/incident 0811.md"]).text).toBe(
      '"/Users/me/Downloads/incident 0811.md" ',
    );
  });
});
