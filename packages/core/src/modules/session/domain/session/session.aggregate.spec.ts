import { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-11-16T10:00:00.000Z");
const LATER = new Date("2026-11-16T10:05:00.000Z");

function session(prompt = "Fix the login"): SessionAggregate {
  return SessionAggregate.create({
    id: "0190a3c2-7b1e-7c00-9000-000000000001",
    taskId: "0190a3c2-7b1e-7c00-8000-000000000001",
    conversationId: "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b",
    prompt,
    model: "opus",
    effort: "high",
    permissionMode: "own",
    fastMode: false,
    at: AT,
  });
}

describe("SessionAggregate", () => {
  it("starts on, never started, titled by the first line of its prompt that is not blank", () => {
    const created = session(
      "\n   \n  Rate limit the public API  \nUse a bucket",
    );

    expect({
      title: created.title,
      state: created.state,
      started: created.started,
      lastActiveAt: created.lastActiveAt,
    }).toEqual({
      title: "Rate limit the public API",
      state: "on",
      started: false,
      lastActiveAt: AT,
    });
  });

  it("gives its wording: its title, without its prompts", () => {
    expect(session("Fix the login\nthen the logout").wording).toEqual({
      id: "0190a3c2-7b1e-7c00-9000-000000000001",
      taskId: "0190a3c2-7b1e-7c00-8000-000000000001",
      title: "Fix the login",
    });
  });

  it("keeps when it first started", () => {
    const fresh = session();

    fresh.start(LATER);
    fresh.start(new Date("2026-11-16T11:00:00.000Z"));

    expect(fresh.firstStartedAt).toEqual(LATER);
  });

  it("cuts its title at 120 characters, never in the middle of a word", () => {
    expect(session(`${"a".repeat(110)} internationalization`).title).toBe(
      `${"a".repeat(110)}…`,
    );
    expect(session("x".repeat(130)).title).toBe(`${"x".repeat(119)}…`);
  });

  it("turns off and on, and tells when nothing changed", () => {
    const created = session();

    expect(created.turn("on", LATER)).toBe(false);
    expect(created.updatedAt).toEqual(AT);
    expect(created.turn("off", LATER)).toBe(true);
    expect(created.isOn()).toBe(false);
    expect(created.updatedAt).toEqual(LATER);
  });

  it("is started, and active, once a start went through", () => {
    const created = session();

    created.start(LATER);

    expect(created.started).toBe(true);
    expect(created.lastActiveAt).toEqual(LATER);
  });

  it("starts idle, takes a new status, and tells when nothing changed", () => {
    const created = session();

    expect(created.status).toBe("idle");
    expect(created.mark("idle", LATER)).toBe(false);
    expect(created.updatedAt).toEqual(AT);
    expect(created.mark("unread", LATER)).toBe(true);
    expect(created.status).toBe("unread");
    expect(created.updatedAt).toEqual(LATER);
  });

  it("starts with no unread mark, takes one whatever its status, and tells when nothing changed", () => {
    const created = session();
    created.mark("working", AT);

    expect(created.markedUnread).toBe(false);
    expect(created.markUnread(false, LATER)).toBe(false);
    expect(created.updatedAt).toEqual(AT);
    expect(created.markUnread(true, LATER)).toBe(true);
    expect(created.markedUnread).toBe(true);
    expect(created.status).toBe("working");
    expect(created.updatedAt).toEqual(LATER);
  });

  it("follows the conversation Claude Code moved to, and tells when it did not move", () => {
    const created = session();
    const moved = "9d2c1b0a-1111-4222-8333-444455556666";

    expect(created.converse(created.conversationId, LATER)).toBe(false);
    expect(created.converse(moved, LATER)).toBe(true);
    expect(created.conversationId).toBe(moved);
    expect(created.updatedAt).toEqual(LATER);
  });

  it("knows no conversation file until Claude Code reports one, then keeps the one it last reported", () => {
    const created = session();
    const file = "/home/.claude/projects/-work/4b1f6c1e.jsonl";

    expect(created.conversationFile).toBeNull();
    expect(created.locate(file, LATER)).toBe(true);
    expect(created.conversationFile).toBe(file);
    expect(created.updatedAt).toEqual(LATER);
    expect(created.locate(file, new Date("2026-11-16T10:09:00.000Z"))).toBe(
      false,
    );
    expect(created.updatedAt).toEqual(LATER);
  });

  it("forgets the conversation file once Claude Code moves to another conversation, and keeps it when it stays", () => {
    const created = session();
    const file = "/home/.claude/projects/-work/4b1f6c1e.jsonl";
    created.locate(file, LATER);

    created.converse(created.conversationId, LATER);
    expect(created.conversationFile).toBe(file);
    created.converse("9d2c1b0a-1111-4222-8333-444455556666", LATER);
    expect(created.conversationFile).toBeNull();
  });

  it("takes the title the user wrote, by the rule of a title", () => {
    const created = session();

    expect(
      created.rename(`\n  Login on Safari${"!".repeat(130)}\nmore`, LATER),
    ).toBe(true);

    expect(created.title).toBe(`Login on Safari${"!".repeat(104)}…`);
    expect(created.updatedAt).toEqual(LATER);
  });

  it.each(["", "  \n  ", "Fix the login", "  Fix the login  "])(
    "ignores the rename %j, empty or the title it already has",
    (title) => {
      const created = session();

      expect(created.rename(title, LATER)).toBe(false);
      expect(created.title).toBe("Fix the login");
      expect(created.updatedAt).toEqual(AT);
    },
  );

  it("is active again when a reply starts or ends", () => {
    const created = session();

    created.active(LATER);

    expect(created.lastActiveAt).toEqual(LATER);
    expect(created.started).toBe(false);
  });
});

describe("SessionAggregate.shorten", () => {
  const PROMPT = "Fix the login page, which crashes on Safari\nSee the logs";

  it.each([
    ["Login crash on Safari", "Login crash on Safari"],
    ['"Login crash on Safari"', "Login crash on Safari"],
    ["“Login crash on Safari.”", "Login crash on Safari"],
    ["'Login crash on Safari'.", "Login crash on Safari"],
    ["Login crash on Safari.", "Login crash on Safari"],
    ["\n  Login crash on Safari  \nA second line", "Login crash on Safari"],
    ['"Login crash on Safari" .', "Login crash on Safari"],
    ["«\u00a0Login crash on Safari.\u00a0»", "Login crash on Safari"],
    ["Login crash on Safari...", "Login crash on Safari"],
    ["'Don't crash on Safari'", "Don't crash on Safari"],
    ['"Fix the "login" page"', 'Fix the "login" page'],
    ['"Fix login”', "Fix login"],
    ['“Fix login"', "Fix login"],
    ["\"Fix login'", "Fix login"],
    ["\"Fix the users' 'login' page\"", "Fix the users' 'login' page"],
    [
      '“Fix the "login" and "logout" pages"',
      'Fix the "login" and "logout" pages',
    ],
    ['"Rename `a` to `b`"', "Rename `a` to `b`"],
    ['"Fix the 5" screen"', 'Fix the 5" screen'],
    ["y".repeat(130), `${"y".repeat(119)}…`],
    ["é".repeat(118) + "😀😀😀", `${"é".repeat(118)}😀…`],
  ])("takes %j as the short title %j", (printed, title) => {
    const created = session(PROMPT);

    expect(created.shorten(printed, LATER)).toEqual({
      from: "Fix the login page, which crashes on Safari",
      to: title,
    });
    expect(created.title).toBe(title);
    expect(created.updatedAt).toEqual(LATER);
  });

  it.each([
    "`getUser` returns `undefined`",
    '"Save" overlaps "Cancel"',
    '"A" becomes "B"',
    "“Save” overlaps “Cancel”",
    '"Save" becomes «Enregistrer»',
    "'Save' overlaps \"Cancel\"",
    '"Save” overlaps “Cancel"',
    "'Don't' becomes 'Do not'",
    '"Save"/"Cancel"',
    '\'90s theme for "dark mode"',
  ])(
    "keeps the quotes of the print %j, which quote a part of it only",
    (printed) => {
      const created = session(PROMPT);

      created.shorten(printed, LATER);

      expect(created.title).toBe(printed);
    },
  );

  it.each(["", "  \n ", '""', ".", "..."])(
    "ignores the empty print %j",
    (printed) => {
      const created = session(PROMPT);

      expect(created.shorten(printed, LATER)).toBeNull();
      expect(created.title).toBe("Fix the login page, which crashes on Safari");
      expect(created.updatedAt).toEqual(AT);
    },
  );

  it("ignores a print that is already the title", () => {
    const created = session("Login crash");

    expect(created.shorten("Login crash.", LATER)).toBeNull();
    expect(created.updatedAt).toEqual(AT);
  });

  it("never shortens a title the user renamed", () => {
    const created = session(PROMPT);
    created.rename("Safari login", LATER);

    expect(created.shorten("Login crash on Safari", LATER)).toBeNull();
    expect(created.title).toBe("Safari login");
  });

  it("still tells the short title of its prompt once renamed, and changes nothing", () => {
    const created = session(PROMPT);
    created.rename("Safari login", LATER);

    expect(created.shortened('"Login crash on Safari."')).toEqual({
      from: "Fix the login page, which crashes on Safari",
      to: "Login crash on Safari",
    });
    expect(created.title).toBe("Safari login");
  });

  it.each(["", '""', "Fix the login page, which crashes on Safari."])(
    "tells no short title for the print %j",
    (printed) => {
      expect(session(PROMPT).shortened(printed)).toBeNull();
    },
  );

  it("never shortens a title that is no longer the first line of its prompt", () => {
    const created = session(PROMPT);
    created.shorten("Login crash on Safari", LATER);

    expect(created.shorten("Safari login", LATER)).toBeNull();
    expect(created.title).toBe("Login crash on Safari");
  });
});

describe("SessionAggregate.archive", () => {
  it("is not archived when it is made", () => {
    const created = session();

    expect(created.isArchived()).toBe(false);
    expect(created.archivedAt).toBeNull();
  });

  it("is archived at a date and keeps its state", () => {
    const archived = session();
    archived.turn("off", AT);

    expect(archived.archive(LATER)).toBe(true);

    expect(archived.isArchived()).toBe(true);
    expect(archived.archivedAt).toEqual(LATER);
    expect(archived.state).toBe("off");
    expect(archived.updatedAt).toEqual(LATER);
  });

  it("changes nothing when it is archived already", () => {
    const archived = session();
    archived.archive(AT);

    expect(archived.archive(LATER)).toBe(false);
    expect(archived.archivedAt).toEqual(AT);
  });

  it("cannot be turned on while it is archived, but can be turned off", () => {
    const archived = session();
    archived.turn("off", AT);
    archived.archive(AT);

    expect(archived.turn("on", LATER)).toBe(false);
    expect(archived.state).toBe("off");

    const running = session();
    running.archive(AT);
    expect(running.turn("off", LATER)).toBe(true);
    expect(running.state).toBe("off");
  });

  it("is not on while it is archived, even when its state stays on", () => {
    const archived = session();
    archived.archive(AT);

    expect(archived.state).toBe("on");
    expect(archived.isOn()).toBe(false);
    archived.restore(LATER);
    expect(archived.isOn()).toBe(true);
  });

  it("is restored without its date, and can then be turned on", () => {
    const archived = session();
    archived.turn("off", AT);
    archived.archive(AT);

    expect(archived.restore(LATER)).toBe(true);

    expect(archived.isArchived()).toBe(false);
    expect(archived.archivedAt).toBeNull();
    expect(archived.updatedAt).toEqual(LATER);
    expect(archived.turn("on", LATER)).toBe(true);
  });

  it("changes nothing when it is restored and was not archived", () => {
    const created = session();

    expect(created.restore(LATER)).toBe(false);
    expect(created.updatedAt).toEqual(AT);
  });
});
