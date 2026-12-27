import { objectNamed, shortIdOf } from "@repo/host/command/object-names";
import { describe, expect, it } from "vitest";

const LOGIN = {
  id: "0190a3c2-7b1e-7c00-8000-0000000a7f3a",
  title: "Fix the login",
};
const SEARCH = {
  id: "0190a3c2-7b1e-7c00-8000-0000000b7f3a",
  title: "Speed up the search",
};
const COPY = {
  id: "0190a3c2-7b1e-7c00-8000-0000000091ce",
  title: "Copy review",
  also: ["copy.md"],
};
const among = {
  kind: "task",
  objects: [LOGIN, SEARCH, COPY],
  list: "verdikt task list",
};

describe("the name of an object", () => {
  it("is the end of its id, its title or another of its names", () => {
    expect(objectNamed("91ce", among)).toBe(COPY);
    expect(objectNamed("91CE", among)).toBe(COPY);
    expect(objectNamed(LOGIN.id, among)).toBe(LOGIN);
    expect(objectNamed("Fix the login", among)).toBe(LOGIN);
    expect(objectNamed("fix the login", among)).toBe(LOGIN);
    expect(objectNamed("copy.md", among)).toBe(COPY);
  });

  it("never picks one when several match, and lists ids that tell them apart", () => {
    expect(() => objectNamed("7f3a", among)).toThrow(
      '"7f3a" names several tasks:\n  a7f3a  Fix the login\n  b7f3a  Speed up the search',
    );
  });

  it("needs four characters of an id, and refuses the start of one", () => {
    expect(() => objectNamed("1ce", among)).toThrow('No task is named "1ce".');
    expect(() => objectNamed("0190a3c2", among)).toThrow("No task is named");
  });

  it("shortens an id to what tells it from the others", () => {
    expect(shortIdOf(COPY.id)).toBe("91ce");
    expect(shortIdOf(LOGIN.id, [LOGIN.id, SEARCH.id])).toBe("a7f3a");
    expect(shortIdOf("ship")).toBe("ship");
  });
});
