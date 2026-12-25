import { scrub } from "@repo/logging/scrub";
import type { HiddenKind, KnownValue, TextKind } from "@repo/logging/scrub";
import { describe, expect, it } from "vitest";

function known(kind: HiddenKind, value: string): KnownValue {
  return { kind, value };
}

describe("scrub", () => {
  it.each<[HiddenKind, string, string, string]>([
    ["home", "/Users/jane", "at /Users/jane now", "at ~ now"],
    ["user", "janedoe", "owned by janedoe", "owned by [user]"],
    ["device", "janes-mac", "on janes-mac now", "on [device] now"],
    ["repo", "widgets", "opening widgets", "opening [repo]"],
    [
      "remote",
      "git@github.com:acme/widgets.git",
      "from git@github.com:acme/widgets.git now",
      "from [remote] now",
    ],
    ["branch", "feat/cart", "on feat/cart", "on [branch]"],
    ["title", "Fix the cart", "task Fix the cart", "task [title]"],
    ["member", "Ada Lovelace", "by Ada Lovelace", "by [member]"],
    ["organisation", "Acme", "at Acme", "at [organisation]"],
  ])("hides a known %s and says so", (kind, value, text, expected) => {
    expect(scrub(text, [known(kind, value)])).toEqual({
      text: expected,
      hidden: [{ kind, value }],
    });
  });

  it("hides every e-mail address", () => {
    expect(scrub("mail ada@acme.example.com, please", [])).toEqual({
      text: "mail [email], please",
      hidden: [{ kind: "email", value: "ada@acme.example.com" }],
    });
  });

  it.each([
    ["in quotes", "to 'ada@acme.com' now", "to '[email]' now"],
    ["after a quote", "cc'ada@acme.com now", "[email] now"],
    ["after another", "a@acme.com'ada@acme.com", "[email]'[email]"],
    ["after a version", "zod@4.1.2'ada@acme.com", "zod@[email]"],
  ])("hides an e-mail address %s", (_where, text, expected) => {
    expect(scrub(text, []).text).toBe(expected);
  });

  it.each<[TextKind, string]>(
    (["words", "generated"] as const).flatMap((kind) =>
      [
        "jane@beta.acme.com",
        "jane@next.fr",
        "jane@latest.com",
        "jane@canary.acme.com",
        "jane@next-acme.com",
        "jane@latest.été.fr",
        "jane@18-acme.com",
        "jane@18--acme.com",
        "jane@2x.com",
        "jane@9-11.org",
        "jane@163.com",
        "jane@1.2.3-acme.com",
        "jane@10.0.0.4",
      ].map((address): [TextKind, string] => [kind, address]),
    ),
  )("hides, in %s, the address %s", (kind, address) => {
    expect(scrub(`mail ${address} now`, [], { text: kind })).toEqual({
      text: "mail [email] now",
      hidden: [{ kind: "email", value: address }],
    });
  });

  it.each<[TextKind, string]>(
    (["words", "generated"] as const).flatMap((kind) =>
      [
        "pkg@1.2.3",
        "pkg@18",
        "pkg@4.1",
        "pkg@latest",
        "pkg@next",
        "pkg@beta",
        "pkg@canary",
        "icon@2x",
        "pkg@1.2.3-beta.1",
        "pkg@1.2.3-canary.20260101-ab12",
        "@orpc/client@1.16.1",
        "@scope/pkg@2.0.0+build",
        "@scope/pkg@2.0.0-rc.1+build.5",
      ].map((version): [TextKind, string] => [kind, version]),
    ),
  )("leaves, in %s, the package version %s", (kind, version) => {
    const text = `with ${version}, then ${version}.`;

    expect(scrub(text, [], { text: kind })).toEqual({ text, hidden: [] });
  });

  it.each([
    ["mail élodie@société.example.fr", "mail [email]"],
    ["mail o'neil+work%x@acme.example.com", "mail [email]"],
    [`mail ${"a".repeat(80)}@acme.example.com`, "mail [email]"],
    ["ssh root@buildbox now", "ssh [email] now"],
    ["ssh root@10.0.0.4", "ssh [email]"],
    ["from git@github.com:acme/widgets.git now", "from [remote] now"],
    ["from git@buildbox:widgets now", "from [remote] now"],
    ["from 'git@buildbox:acme/widgets' now", "from '[remote]' now"],
    ["from acme@buildbox:acme/widgets now", "from [remote] now"],
  ])("hides the address in %j", (text, expected) => {
    expect(scrub(text, []).text).toBe(expected);
  });

  it.each([
    ["open /opt/acme/secret/plan.md:12 twice", "open [path] twice"],
    ["open /Users/x/secret.", "open [path]."],
    ["open ~/secret, please", "open [path], please"],
    ["open $HOME/secret", "open [path]"],
    [String.raw`open /opt/My\ Disk/plan.md now`, "open [path] now"],
    ["open '/Volumes/My Disk/acme/plan.md' now", "open '[path]' now"],
    ['open "/Volumes/Jane\'s Disk/plan.md" now', 'open "[path]" now'],
    ["open `~/My Disk/plan.md` now", "open `[path]` now"],
    ["open /opt/jane's/plan.md now", "open [path] now"],
    ["at file:///opt/acme/plan.md", "at file://[path]"],
    ["in (/opt/acme/plan.md), twice", "in ([path]), twice"],
    ["in (/opt/acme(1)/plan.md)", "in ([path])"],
    ["at /opt/acme/café.md", "at [path]"],
    ["at %2Fopt%2Facme%2Fplan.md now", "at [path] now"],
    [String.raw`at "\/opt\/acme\/plan.md" now`, 'at "[path]" now'],
  ])("hides the path of %j and nothing around it", (text, expected) => {
    const scrubbed = scrub(text, []);

    expect(scrubbed.text).toBe(expected);
    expect(scrubbed.hidden.map(({ kind }) => kind)).toEqual(["path"]);
  });

  it.each([
    ["Error:/opt/acme/plan.md now", "Error:[path] now"],
    ["cwd:/opt/acme now", "cwd:[path] now"],
    ["file:/opt/acme/plan.md now", "file:[path] now"],
    ["file://localhost/opt/acme/plan.md", "file://localhost[path]"],
    ["vscode://file/opt/acme/plan.md", "vscode://file[path]"],
    [
      "at http://localhost:5173/@fs/opt/acme/plan.ts",
      "at http://localhost:5173/@fs[path]",
    ],
    ["cwd=/opt/acme/plan", "cwd=[path]"],
    ["cwd:~/secret now", "cwd:[path] now"],
    ['"cwd:/opt/My Disk/plan" now', '"cwd:[path]" now'],
    ['"file:///opt/My Disk/plan" now', '"file://[path]" now'],
    [String.raw`Error:/opt/My\ Disk/plan now`, "Error:[path] now"],
  ])("hides the path after the prefix of %j", (text, expected) => {
    expect(scrub(text, []).text).toBe(expected);
    expect(scrub(text, [], { text: "generated" }).text).not.toMatch(
      /opt|acme|plan|secret/u,
    );
  });

  it.each([
    ["at /Users/jane/ClientX/secret", "at [path]"],
    ["cwd:/Users/jane/ClientX/secret", "cwd:[path]"],
    ["in:/Users/jane/ClientX", "in:[path]"],
    [
      "http://localhost:5173/@fs/Users/jane/ClientX/a.ts",
      "http://localhost:5173/@fs[path]",
    ],
    [
      "http://localhost:5173/Users/jane/ClientX/a.ts",
      "http://localhost:5173[path]",
    ],
    ["-Users-jane-ClientX-secret", "[path]"],
    ["%2FUsers%2Fjane%2FClientX%2Fsecret", "[path]"],
    [String.raw`"\/Users\/jane\/ClientX"`, '"[path]"'],
    ["/Users/jane/ClientX/my secret", "[path] secret"],
  ])("hides what is under the home folder in %j", (text, expected) => {
    expect(scrub(text, [known("home", "/Users/jane")]).text).toBe(expected);
  });

  it("hides a path under the home folder, whole", () => {
    expect(
      scrub("open /Users/jane/git/widgets/src/cart.ts", [
        known("home", "/Users/jane"),
        known("repo", "widgets"),
      ]).text,
    ).toBe("open [path]");
  });

  it("leaves what is no path of this device", () => {
    const text =
      "and/or https://example.com/a/b, https://github.com/x/y/issues/1, http://localhost:5173/a/b, https://example.edu/~jane/a, /compact, ~, src/cart.ts, 12/11, n/a, at 9:30/10:30";

    expect(scrub(text, [])).toEqual({ text, hidden: [] });
  });

  describe("in a text Verdikt made", () => {
    it.each([
      ["cannot read /opt/My Disk/acme plan (1)", "cannot read [path]"],
      ["cannot read '/opt/My Disk/plan' twice", "cannot read '[path]' twice"],
      ["cannot read (~/My Disk/plan) twice", "cannot read ([path]) twice"],
      ["cannot read /opt/My Disk/plan\nnext", "cannot read [path]\nnext"],
      ["cannot read src/lib/cart now", "cannot read [path] now"],
      ["cannot read src/cart.ts now", "cannot read [path] now"],
      ["cannot read Northwind-bid.docx now", "cannot read [path] now"],
    ])("hides all that may be of a path or a file in %j", (text, expected) => {
      expect(scrub(text, [], { text: "generated" }).text).toBe(expected);
    });

    it("leaves a place it is told to keep, versions and names of code", () => {
      const text = [
        "  /tasks/$taskId/sessions/$sessionId",
        "  /settings/reports",
        "0.3.0 macOS 15.1 task.list REPO.NOT_A_REPOSITORY",
        "Debian GNU/Linux 12 (bookworm)",
        "2026-12-05T09:12:03.120Z error host",
      ].join("\n");

      expect(
        scrub(text, [], {
          text: "generated",
          kept: new Set([
            "/tasks/$taskId/sessions/$sessionId",
            "/settings/reports",
          ]),
        }),
      ).toEqual({ text, hidden: [] });
    });
  });

  it.each([
    ["another composition of its accents", "by Zoë now"],
    ["its URL", "?by=Zo%C3%AB&x"],
    ["a JSON escape", String.raw`"by\nZoë"`],
    ["a terminal colour", "\u001b[31mZoë"],
    ["a URL, after a slash", "Users%2FZo%C3%AB%2Fx"],
  ])("hides a known value written as %s", (_form, text) => {
    const scrubbed = scrub(text, [known("member", "Zoë")]);

    expect(scrubbed.text).toContain("[member]");
    expect(scrubbed.text.normalize("NFC")).not.toMatch(/Zo/u);
  });

  it("hides a known value of several words in a URL and in a folder of Claude Code", () => {
    expect(
      scrub("q=Fix+the+cart Fix%20the%20cart -tmp-fix-the-cart", [
        known("title", "Fix the cart"),
      ]).text,
    ).toBe("q=[title] [title] -tmp-[title]");
  });

  it("hides the domain of the device with its name", () => {
    expect(
      scrub("on janes-mac.corp.example.com:22 and janes-mac.local.", [
        known("device", "janes-mac"),
      ]).text,
    ).toBe("on [device]:22 and [device].");
  });

  it.each<[TextKind, string]>([
    ["words", "invite"],
    ["words", "reset"],
    ["generated", "invite"],
    ["generated", "reset"],
  ])("hides, in %s, the token of a link of /%s/", (kind, page) => {
    const token = "k7Qm-2x_".repeat(6).slice(0, 43);
    const scrubbed = scrub(
      `open https://verdikt.example.com/${page}/${token} now`,
      [],
      { text: kind },
    );

    expect(scrubbed).toEqual({
      text: `open https://verdikt.example.com/${page}/[REDACTED] now`,
      hidden: [{ kind: "secret", value: null }],
    });
    expect(scrub(scrubbed.text, [], { text: kind }).text).toBe(scrubbed.text);
  });

  it.each([
    ["?email=ada%40acme.example.com&a=b", "?email=[email]&a=b"],
    ["?next=email%3Dada%40acme.com", "?next=email%3D[email]"],
    ["?email=ada%2Bwork%40acme.com now", "?email=[email] now"],
    [`?email=${"a".repeat(80)}%40acme.com`, "?email=[email]"],
    ["ssh%3A%2F%2Fgit%40example.com", "ssh%3A%2F%2F[remote]"],
  ])("hides the URL-encoded address in %j", (text, expected) => {
    expect(scrub(text, []).text).toBe(expected);
  });

  it("lists the URL-encoded address it hid as it was written", () => {
    expect(scrub("?email=ada%40acme.com", []).hidden).toEqual([
      { kind: "email", value: "ada%40acme.com" },
    ]);
  });

  it.each([
    "https://registry.example.com/%40scope%2Fpkg",
    "https://cdn.example.com/pkg%401.2.3",
    "https://cdn.example.com/pkg%401.2.3-beta.1",
    "?q=50%40home",
  ])("leaves %s, which holds no address", (text) => {
    expect(scrub(text, [])).toEqual({ text, hidden: [] });
  });

  it.each([
    ["see /opt/acme/plan[1] now", "see [path] now"],
    ["see /opt/acme/plan(1) now", "see [path] now"],
    ["see (/opt/acme/plan(1)) now", "see ([path]) now"],
    ["see [/opt/acme/plan[1]] now", "see [[path]] now"],
    ["see (/opt/acme/plan), now", "see ([path]), now"],
    ["see [/opt/acme/plan]. Now", "see [[path]]. Now"],
  ])("closes the brackets of %j", (text, expected) => {
    expect(scrub(text, []).text).toBe(expected);
  });

  it("hides a known value whose accents are written as Unicode escapes", () => {
    expect(
      scrub(String.raw`{"by":"Zo\u00eb Petit"}`, [known("member", "Zoë Petit")])
        .text,
    ).toBe('{"by":"[member]"}');
  });

  it("hides a known value whose quotes and slashes JSON escaped", () => {
    const text = String.raw`{"title":"Fix \"a\/b\" now"}`;

    expect(scrub(text, [known("title", 'Fix "a/b" now')]).text).toBe(
      '{"title":"[title]"}',
    );
  });

  it("keeps the first kind given of a value known twice", () => {
    expect(
      scrub("at Acme", [known("organisation", "Acme"), known("repo", "acme")])
        .hidden,
    ).toEqual([{ kind: "organisation", value: "Acme" }]);
  });

  it("never lists a known secret", () => {
    expect(scrub("with hunter", [known("secret", "hunter")])).toEqual({
      text: "with [REDACTED]",
      hidden: [{ kind: "secret", value: null }],
    });
  });

  it("says a secret was hidden and never which", () => {
    expect(scrub("password=hunter2hunter2", [])).toEqual({
      text: "password=[REDACTED]",
      hidden: [{ kind: "secret", value: null }],
    });
  });

  it("hides a secret before a known value that sits inside it", () => {
    const scrubbed = scrub("token=widgets-4f9a8b7c6d5e4f3a", [
      known("repo", "widgets"),
    ]);

    expect(scrubbed.text).toBe("token=[REDACTED]");
    expect(scrubbed.hidden).toEqual([{ kind: "secret", value: null }]);
  });

  it("replaces the longest of the values that match at one place", () => {
    expect(
      scrub("acme/widgets and acme", [
        known("organisation", "acme"),
        known("remote", "acme/widgets"),
      ]).text,
    ).toBe("[remote] and [organisation]");
  });

  it("replaces whole words only", () => {
    const text = "cartel decart cart2";

    expect(scrub(text, [known("repo", "cart")]).text).toBe(text);
  });

  it("finds a value between dashes, dots and underscores", () => {
    expect(
      scrub("-Users-janedoe-git my_janedoe.log", [known("user", "janedoe")])
        .text,
    ).toBe("-Users-[user]-git my_[user].log");
  });

  it("finds a value written in another case, and lists it as it was written", () => {
    expect(scrub("by JaneDoe", [known("user", "janedoe")])).toEqual({
      text: "by [user]",
      hidden: [{ kind: "user", value: "JaneDoe" }],
    });
  });

  it.each([
    ["a value of two characters", known("repo", "ab"), "ab cd"],
    ["main", known("branch", "main"), "on main"],
    ["master", known("branch", "master"), "on master"],
    ["develop", known("branch", "develop"), "on develop"],
    ["Verdikt", known("repo", "verdikt"), "Verdikt starting"],
    ["Claude", known("organisation", "Claude"), "Claude Code 2.4.1"],
    ["an empty value", known("title", ""), "any text"],
    ["a blank value", known("title", "   "), "any    text"],
  ])("ignores %s", (_name, value, text) => {
    expect(scrub(text, [value])).toEqual({ text, hidden: [] });
  });

  it("lists a value once, however often it appears", () => {
    expect(scrub("widgets widgets", [known("repo", "widgets")]).hidden).toEqual(
      [{ kind: "repo", value: "widgets" }],
    );
  });

  it("changes nothing the second time, even when a value is the name of a label", () => {
    const values = [
      known("repo", "repo"),
      known("title", "email"),
      known("home", "/Users/jane"),
      known("branch", "feat/cart"),
    ];
    const once = scrub(
      "repo, email ada@acme.com, /Users/jane/a/b.ts, /opt/a/b.ts, feat/cart, token=abcdef1234567890",
      values,
    );

    expect(scrub(once.text, values)).toEqual({ text: once.text, hidden: [] });
  });

  it.each(["/@acme.ts", "'@acme.ts'", "@acme/widgets/src", "a@@b/widgets/src"])(
    "hides %s, a path with an @, in generated text",
    (path) => {
      expect(
        scrub(`at ${path} now`, [], { text: "generated" }).hidden,
      ).not.toEqual([]);
    },
  );
});
