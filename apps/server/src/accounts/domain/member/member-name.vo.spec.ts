import { describe, expect, it } from "vitest";

import { MemberNameVO } from "~/accounts/domain/member/member-name.vo";

describe("MemberNameVO", () => {
  it.each([
    ["thomas.petit@northwind.dev", "Thomas Petit"],
    ["LEA.MOREAU@northwind.dev", "Lea Moreau"],
    ["ines_laurent-rey@northwind.dev", "Ines Laurent Rey"],
    ["alex+verdikt@northwind.dev", "Alex"],
    ["marie@northwind.dev", "Marie"],
  ])("names %s %s", (email, name) => {
    expect(MemberNameVO.fromEmail(email).value).toBe(name);
  });

  it("falls back to the whole email when its local part holds no word", () => {
    expect(MemberNameVO.fromEmail("._@northwind.dev").value).toBe(
      "._@northwind.dev",
    );
  });

  it("cuts a name drawn from a long email to the longest a name may be", () => {
    const email = `${"a".repeat(70)}@northwind.dev`;

    expect(MemberNameVO.fromEmail(email).value).toHaveLength(64);
  });

  it("keeps a typed name, trimmed", () => {
    expect(MemberNameVO.from("  Léa Moreau ").value).toBe("Léa Moreau");
  });

  it.each(["", "   ", "x".repeat(65)])("refuses the typed name %j", (typed) => {
    expect(() => MemberNameVO.from(typed)).toThrow(/name/);
  });
});
