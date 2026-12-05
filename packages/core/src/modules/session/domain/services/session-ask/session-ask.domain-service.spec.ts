import { SessionAskDomainService } from "@repo/core/modules/session/domain/services/session-ask/session-ask.domain-service";
import { describe, expect, it } from "vitest";

const rule = new SessionAskDomainService();

describe("SessionAskDomainService", () => {
  describe("what a session asks", () => {
    it("names the tool and the command of a permission request for Bash", () => {
      expect(
        rule.askOf("PermissionRequest", {
          tool_name: "Bash",
          tool_input: {
            command: "pnpm install --frozen-lockfile",
            description: "Install",
          },
        }),
      ).toEqual({
        ask: "permission",
        request: "Bash: pnpm install --frozen-lockfile",
      });
    });

    it("names the file of a permission request for a tool that writes or reads one", () => {
      expect(
        rule.askOf("PermissionRequest", {
          tool_name: "Edit",
          tool_input: { file_path: "/repo/src/a.ts", old_string: "a" },
        }),
      ).toEqual({ ask: "permission", request: "Edit: /repo/src/a.ts" });
    });

    it("puts any other tool input on one line", () => {
      expect(
        rule.askOf("PermissionRequest", {
          tool_name: "mcp__linear__create",
          tool_input: { title: "Fix\nthe   login" },
        }),
      ).toEqual({
        ask: "permission",
        request: 'mcp__linear__create: {"title":"Fix\\nthe login"}',
      });
    });

    it("names only the tool when its input is missing", () => {
      expect(rule.askOf("PermissionRequest", { tool_name: "Bash" })).toEqual({
        ask: "permission",
        request: "Bash",
      });
    });

    it("gives the first question of AskUserQuestion as an answer to give", () => {
      expect(
        rule.askOf("PreToolUse", {
          tool_name: "AskUserQuestion",
          tool_input: {
            questions: [
              { question: "Which database?", header: "DB", options: [] },
              { question: "Which port?", header: "Port", options: [] },
            ],
          },
        }),
      ).toEqual({ ask: "answer", request: "Which database?" });
    });

    it("asks nothing for any other tool that starts", () => {
      expect(
        rule.askOf("PreToolUse", {
          tool_name: "Bash",
          tool_input: { command: "ls" },
        }),
      ).toBeNull();
    });

    it("gives the message of an elicitation as an answer to give", () => {
      expect(
        rule.askOf("Elicitation", {
          mcp_server_name: "github",
          message: "Pick a repository",
        }),
      ).toEqual({ ask: "answer", request: "Pick a repository" });
    });

    it("reads the asking notifications, and only them", () => {
      expect(
        rule.askOf("Notification", {
          notification_type: "permission_prompt",
          message: "Claude needs your permission to use Bash",
        }),
      ).toEqual({
        ask: "permission",
        request: "Claude needs your permission to use Bash",
      });
      expect(
        rule.askOf("Notification", {
          notification_type: "elicitation_dialog",
          message: "Claude asks a question",
        }),
      ).toEqual({ ask: "answer", request: "Claude asks a question" });
      expect(
        rule.askOf("Notification", {
          notification_type: "idle_prompt",
          message: "Claude is waiting for your input",
        }),
      ).toBeNull();
    });

    it("reads nothing from a body it cannot read", () => {
      expect(rule.askOf("PermissionRequest", "garbage")).toEqual({
        ask: "permission",
        request: "",
      });
      expect(rule.askOf("Stop", {})).toBeNull();
    });
  });

  describe("how a reply stopped", () => {
    it("keeps the last message of the reply", () => {
      expect(
        rule.stopOf({ last_assistant_message: "Done, the tests pass." }),
      ).toEqual({ lastMessage: "Done, the tests pass.", waitsOnWork: false });
    });

    it("says the reply waits on work when a background task still runs", () => {
      expect(
        rule.stopOf({
          last_assistant_message: "I started the build.",
          background_tasks: [
            { id: "t1", type: "shell", status: "completed" },
            { id: "t2", type: "shell", status: "running" },
          ],
        }),
      ).toEqual({ lastMessage: "I started the build.", waitsOnWork: true });
    });

    it("does not wait on background tasks that are over", () => {
      expect(
        rule.stopOf({
          background_tasks: [{ id: "t1", type: "shell", status: "completed" }],
        }),
      ).toEqual({ lastMessage: null, waitsOnWork: false });
    });

    it("reads nothing from a body it cannot read", () => {
      expect(rule.stopOf(null)).toEqual({
        lastMessage: null,
        waitsOnWork: false,
      });
    });
  });
});
