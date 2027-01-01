import { grokBed } from "@repo/core/test-utils/grok-testing";
import { describe, expect, it } from "vitest";

const CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";
const FILE = `${CONVERSATION}.jsonl`;

function line(role: string, texts: string[]): string {
  return JSON.stringify({
    role,
    message: { content: texts.map((text) => ({ type: "text", text })) },
  });
}

describe("GrokConversationService", () => {
  const { conversation, shell } = grokBed();

  it("keeps its conversations under the projects folder of the Grok home", () => {
    shell.launchEnv = { HOME: "/home/ada" };
    expect(conversation.folder()).toBe("/home/ada/.grok/agent-host/projects");

    shell.launchEnv = { HOME: "/home/ada", GROK_HOME: "/work/grok" };
    expect(conversation.folder()).toBe("/work/grok/agent-host/projects");
  });

  it.each([
    { inside: ["repo", "agent-transcripts", CONVERSATION, FILE], named: true },
    { inside: ["agent-transcripts", CONVERSATION, FILE], named: false },
    {
      inside: ["repo", "agent-transcripts", "parent", "subagents", FILE],
      named: false,
    },
    {
      inside: ["repo", "agent-transcripts", CONVERSATION, "other.jsonl"],
      named: false,
    },
  ])("takes $inside for its file: $named", ({ inside, named }) => {
    expect(conversation.isNamed(inside, CONVERSATION)).toBe(named);
  });

  it("goes to another account with the folder Grok keeps of the session", () => {
    const inside = `repo/agent-transcripts/${CONVERSATION}/${FILE}`;

    expect(
      conversation.carriedTo(
        "/work/agent-host/projects",
        `/own/agent-host/projects/${inside}`,
      ),
    ).toEqual({
      file: `/work/agent-host/projects/${inside}`,
      folders: [
        {
          from: `/own/agent-host/sessions/${CONVERSATION}`,
          to: `/work/agent-host/sessions/${CONVERSATION}`,
        },
      ],
    });
  });

  it("cannot go on without the database of its session, and names the tool outputs it wrote", () => {
    const file = `/own/agent-host/projects/repo/agent-transcripts/${CONVERSATION}/${FILE}`;

    expect(conversation.sidePlaces(file)).toMatchObject([
      {
        name: "session",
        folder: `/own/agent-host/sessions/${CONVERSATION}`,
        needed: ["session.sqlite", "meta.json"],
        databases: ["session.sqlite"],
      },
      {
        name: "agent-tools",
        folder: "/own/agent-host/projects/repo/agent-tools",
        needed: [],
        mentioned: { database: "session/session.sqlite" },
      },
    ]);
    expect(conversation.sidePlaces("/elsewhere/other.jsonl")).toEqual([]);
  });

  it("reads what the user asked, out of what Grok puts around it, and what Grok answered", () => {
    const asked = line("user", [
      "<timestamp>Monday</timestamp>\n<user_query>\nFix the login\n</user_query>",
    ]);
    expect(conversation.saidIn(asked)).toEqual({
      from: "user",
      text: "Fix the login",
    });
    expect(conversation.turnIn(asked)).toEqual({ from: "user" });
    expect(conversation.saidIn(line("assistant", ["One", "Two"]))).toEqual({
      from: "assistant",
      text: "One\n\nTwo",
    });
    expect(conversation.turnIn(line("assistant", ["One", "Two"]))).toEqual({
      from: "assistant",
      text: "Two",
    });
  });

  it.each([
    ["a line that is no JSON", "{"],
    ["the context Grok adds", line("user", ["<system-reminder>x"])],
    ["a line of another role", line("system", ["Rules"])],
  ])("reads nothing in %s", (_name, text) => {
    expect(conversation.saidIn(text)).toBeNull();
    expect(conversation.turnIn(text)).toBeNull();
  });
});
