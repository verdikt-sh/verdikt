import { ORPCError } from "@orpc/client";
import { EXCEPTION_CODES } from "@repo/sdk/exception-code-list";
import { expect, expectTypeOf, it } from "vitest";

import {
  failureCodeOf,
  MESSAGES,
  type MessageCode,
  messageOf,
} from "~/lib/messages";
import { otherMemberValues } from "~/lib/other-member-messages";

const codes = Object.keys(MESSAGES) as MessageCode[];

it("gives every exception code of the host a text of its own", () => {
  expect(codes).toEqual(expect.arrayContaining(Object.values(EXCEPTION_CODES)));
});

it.each(codes)("gives %s a text", (code) => {
  expect(MESSAGES[code].text.trim()).not.toBe("");
});

it.each(codes)("never says host in %s", (code) => {
  expect(JSON.stringify(MESSAGES[code])).not.toMatch(/host/i);
});

it("says a refused save the way the design does", () => {
  expect(MESSAGES["CHANGE.NOT_SAVED"]).toEqual({
    text: "Couldn't save your change",
    detail: "Try again in a moment.",
    action: "Try again",
  });
});

it("says the local engine stopped the way the mockup does", () => {
  expect(MESSAGES["HOST.STOPPED"]).toEqual({
    text: "Verdikt stopped unexpectedly several times.",
    detail: "Your agents keep their conversations.",
    action: "Restart",
  });
});

it("says the terminal refused the window's size and how to try again", () => {
  expect(MESSAGES["TERMINAL.NOT_RESIZED"]).toEqual({
    text: "The terminal could not take the window's size.",
    detail: "Resize the window to try again.",
  });
});

it("gives the reason agents are off the way the mockup does", () => {
  expect(messageOf("AGENTS.MISSING", { agent: "Claude Code" })).toEqual({
    text: "Needs Claude Code, which is not installed on this device.",
  });
});

it("says a session that is off or still running the way the mockup does", () => {
  expect(MESSAGES["SESSION.OFF"]).toEqual({
    text: "This session is off. Its conversation is kept.",
  });
  expect(MESSAGES["SESSION.ALREADY_RUNNING"].text).toBe(
    "This session's agent is still running.",
  );
});

it("fills the values of a page message and of an exception message alike", () => {
  expect(messageOf("PROMPT.TOO_LONG", { limit: "100,000" }).detail).toBe(
    "Keep it under 100,000 characters, or put the rest in a file.",
  );
  expect(messageOf("SERVER.UNREACHABLE", { server: "acme" }).text).toBe(
    "Can't reach acme.",
  );
});

it("confirms the install command was copied", () => {
  expect(MESSAGES["INSTALL_COMMAND.COPIED"]).toEqual({
    text: "Install command copied",
  });
});

it("says each state of the search for the agents", () => {
  expect(MESSAGES["AGENTS.LOOKING"]).toEqual({
    text: "Looking for your coding agents…",
    detail: "In your PATH and the usual install folders",
  });
  expect(
    messageOf("AGENTS.NOT_INSTALLED", { agent: "Codex", command: "codex" }),
  ).toEqual({
    text: "Codex is not installed",
    detail: "Verdikt drives the real codex, with your own subscription.",
  });
  expect(MESSAGES["AGENTS.NOT_FOUND"]).toEqual({
    text: "No coding agent found",
    detail: "You can read and comment.",
    action: "Install one",
  });
  expect(MESSAGES["AGENTS.NOT_ON_THIS_DEVICE"].text).toBe(
    "Not found on this device",
  );
});

it("says a custom command was removed, with Undo", () => {
  expect(MESSAGES["CUSTOM_COMMAND.REMOVED"]).toEqual({
    text: "Custom command removed",
    action: "Undo",
  });
});

it("says why Connect failed the way the mockup's grammar does", () => {
  const server = { server: "verdikt.northwind.dev" };

  expect(messageOf("CONNECT.UNREACHABLE", server).text).toBe(
    "Can't reach verdikt.northwind.dev. Check the address and your network, then try again.",
  );
  expect(messageOf("SERVER.SIGN_IN_REFUSED", server).text).toBe(
    "Wrong email or password for verdikt.northwind.dev. Your account has to exist on this server: if you have none, ask an admin for an access link.",
  );
  expect(messageOf("SERVER.APP_TOO_OLD", server).text).toBe(
    "verdikt.northwind.dev needs a newer Verdikt. Update Verdikt, then try again.",
  );
  expect(messageOf("SERVER.TOO_OLD", server).text).toBe(
    "verdikt.northwind.dev runs a server too old for this Verdikt. An admin has to update it.",
  );
  expect(messageOf("SERVER.ADDRESS_INVALID").text).toBe(
    "Enter your server's address, such as https://verdikt.your-company.com.",
  );
  expect(messageOf("SERVER.KEYCHAIN_UNAVAILABLE").text).toBe(
    "Verdikt can't keep your sign-in in the keychain, so it did not connect.",
  );
});

it("fills the text and the detail with the values it is given", () => {
  expect(
    messageOf("SERVER.SESSION_ENDED", { organisation: "Northwind" }),
  ).toEqual({
    text: "You were signed out of Northwind.",
    detail: "Verdikt is in solo mode. What is on this device stays here.",
  });
});

it("leaves a placeholder it has no value for as it is", () => {
  expect(messageOf("SERVER.UNREACHABLE").text).toBe("Can't reach {server}.");
});

it("says sharing is paused the way the mockup does, filling the action too", () => {
  expect(
    messageOf("SHARING.APP_TOO_OLD", {
      organisation: "Northwind",
      version: "0.1.0",
      needed: "0.4.0",
    }),
  ).toEqual({
    text: "Update Verdikt to 0.4.0 or later to sync with Northwind.",
    detail:
      "This version, 0.1.0, no longer talks to its server. Sharing is paused; you keep working on this device.",
    action: "Get 0.4.0",
  });
  expect(
    messageOf("SHARING.SERVER_TOO_OLD", {
      organisation: "Northwind",
      version: "0.2.3",
      needed: "0.3.0",
    }),
  ).toEqual({
    text: "Northwind's server needs an update to 0.3.0 or later.",
    detail:
      "It runs 0.2.3, which this Verdikt no longer talks to. Sharing is paused; you keep working on this device.",
    action: "Update guide",
  });
});

it("types the action of a copy that declares one as always there", () => {
  const code =
    Math.random() > 0.5 ? "SHARING.APP_TOO_OLD" : "SHARING.SERVER_TOO_OLD";
  expectTypeOf(messageOf(code).action).toEqualTypeOf<string>();
  expectTypeOf(
    messageOf("SERVER.SESSION_ENDED").detail,
  ).toEqualTypeOf<string>();
});

it("says each state of a task's script the way the mockup does", () => {
  expect(MESSAGES["SCRIPT.WAITING"]).toEqual({
    text: "Waiting for your decision on {file}",
    detail: "The worktree is ready. The script runs only once you trust it.",
  });
  expect(MESSAGES["SCRIPT.LAUNCH_DECLINED"]).toEqual({
    text: "launch did not run, so the agent has not started",
    detail:
      "You chose not to run {file}. Nothing ran. The worktree is ready at {worktree}.",
  });
  expect(MESSAGES["SCRIPT.LAUNCH_DECLINED_STEP"].text).toBe(
    "launch did not run, so the step has not started",
  );
  expect(MESSAGES["SCRIPT.RUNNING"].text).toBe(
    "Running {file}. The agent starts when it passes.",
  );
  expect(MESSAGES["SCRIPT.LAUNCH_FAILED"]).toEqual({
    text: "launch failed, so the agent has not started.",
    detail: "Fix the script or what it needs, then run it again.",
    action: "Run again",
  });
  expect(MESSAGES["SCRIPT.EXITED"].text).toBe(
    "{file} exited with code {code} after {seconds}s",
  );
  expect(MESSAGES["SCRIPT.DROPPED"].text).toBe(
    "earlier lines of the log were dropped",
  );
});

it("says a task turned off or on, and names a task that is off, the way the mockup does", () => {
  expect(MESSAGES["TASK.TURNED_OFF"]).toEqual({
    text: "Task turned off. Worktree and branch are kept.",
  });
  expect(MESSAGES["TASK.TURNING_ON"]).toEqual({ text: "Turning on…" });
  expect(MESSAGES["TASK.OFF_NAME"]).toEqual({ text: "{title}, off" });

  expect(MESSAGES["TASK.OFF"]).toEqual({
    text: "This task is off. Its worktree and branch are kept.",
  });
});

it("says an Open in item could not open, or stopped with an error, by its name", () => {
  expect(messageOf("OPEN_IN.APP_MISSING", { name: "Zed" })).toEqual({
    text: "Could not open in Zed",
    detail: "It was not found on this device.",
  });
  expect(messageOf("OPEN_IN.COMMAND_FAILED", { name: "tmux" })).toEqual({
    text: "tmux stopped with an error",
    detail: "Check its command in Settings › Open in.",
  });
});

it("says Verdikt opens no program, and offers the file manager instead", () => {
  expect(
    messageOf("OPEN_IN.PROGRAM_REFUSED", { reveal: "Show in Finder" }),
  ).toEqual({
    text: "Verdikt doesn't open programs or installers",
    action: "Show in Finder",
  });
});

it("says an export failed, or is no longer in Downloads, the way the mockup does", () => {
  expect(messageOf("EXPORT.FAILED")).toEqual({
    text: "Couldn't export a copy of your work",
  });
  expect(messageOf("EXPORT.NOT_FOUND")).toEqual({
    text: "That export is no longer in Downloads",
  });
  expect(
    messageOf("EXPORT.DONE", {
      file: "~/Downloads/verdikt-export-2026-11-13.zip",
    }),
  ).toEqual({
    text: "Exported a copy of your work",
    detail: "~/Downloads/verdikt-export-2026-11-13.zip",
    action: "Show in folder",
  });
});

const NORTHWIND_HELD = {
  orgId: "org-northwind",
  organisation: "Northwind",
  name: "Alex Martin",
  email: "alex@northwind.dev",
};

const ON_A_MAC = { device: "this Mac", Device: "This Mac" };

it("says who holds the organisation when another member signs in, the way the mockup does", () => {
  expect(
    messageOf("SERVER.OTHER_MEMBER", {
      ...otherMemberValues(NORTHWIND_HELD),
      ...ON_A_MAC,
    }),
  ).toEqual({
    text: "This Mac holds Alex Martin's work in Northwind. Sign in as alex@northwind.dev, or {action} first.",
    action: "remove Northwind from this Mac",
  });
});

it("names the device the way Linux does when another member signs in", () => {
  expect(
    messageOf("SERVER.OTHER_MEMBER", {
      ...otherMemberValues(NORTHWIND_HELD),
      device: "this computer",
      Device: "This computer",
    }),
  ).toEqual({
    text: "This computer holds Alex Martin's work in Northwind. Sign in as alex@northwind.dev, or {action} first.",
    action: "remove Northwind from this computer",
  });
});

it("says the organisation is still connected as its member, and how to disconnect it", () => {
  expect(
    messageOf("OTHER_MEMBER.CONNECTED", otherMemberValues(NORTHWIND_HELD)),
  ).toEqual({
    text: "Northwind is connected as Alex Martin. {action}",
    action: "Disconnect it first.",
  });
});

it.each([
  [
    { name: null, email: "alex@northwind.dev" },
    "alex@northwind.dev",
    "alex@northwind.dev",
  ],
  [{ name: "Alex Martin", email: null }, "Alex Martin", "Alex Martin"],
  [{ name: null, email: null }, "another member", "another member"],
])("names the holder %o by what it knows of them", (known, name, email) => {
  expect(otherMemberValues({ ...NORTHWIND_HELD, ...known })).toEqual({
    organisation: "Northwind",
    name,
    email,
  });
});

it.each([
  [
    "OTHER_MEMBER.JOINED",
    "Your account is ready, but this Mac still holds Alex Martin's work in Northwind. {action}, then connect as sam@northwind.dev in Settings › Organization.",
  ],
  [
    "OTHER_MEMBER.PASSWORD_SET",
    "Your new password is set, but this Mac still holds Alex Martin's work in Northwind. {action}, then connect as sam@northwind.dev in Settings › Organization.",
  ],
] as const)(
  "says with %s that the link worked but the Mac holds another member's work, the way the mockup does",
  (code, text) => {
    expect(
      messageOf(code, {
        ...otherMemberValues(NORTHWIND_HELD),
        ...ON_A_MAC,
        joining: "sam@northwind.dev",
      }),
    ).toEqual({ text, action: "Remove Northwind from this Mac" });
  },
);

it.each([
  [
    "an unreachable server",
    new ORPCError("SERVER.UNREACHABLE"),
    "CONNECT.UNREACHABLE",
  ],
  [
    "another member's refusal",
    new ORPCError("SERVER.OTHER_MEMBER"),
    "UNEXPECTED",
  ],
  ["an error with no code", new Error("down"), "UNEXPECTED"],
  [
    "a code of the host",
    new ORPCError("SERVER.EMAIL_TAKEN"),
    "SERVER.EMAIL_TAKEN",
  ],
] as const)(
  "says a failed sign-in after %s by its own message",
  (_, error, code) => {
    expect(failureCodeOf(error)).toBe(code);
  },
);
