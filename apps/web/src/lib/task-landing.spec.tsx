import { beforeEach, expect, it, vi } from "vitest";

import type * as TaskLanding from "~/lib/task-landing";
import type * as TaskPanels from "~/lib/task-panels";

const TASK = "0190a4c0-0000-7000-8000-000000000001";
const OTHER = "0190a4c0-0000-7000-8000-000000000002";
const FIRST = "0190a4c0-0000-7000-8000-00000000000a";
const SECOND = "0190a4c0-0000-7000-8000-00000000000b";

let landing: typeof TaskLanding;

let memory: typeof TaskPanels;

beforeEach(async () => {
  localStorage.clear();
  vi.resetModules();
  memory = await import("~/lib/task-panels");
  landing = await import("~/lib/task-landing");
});

const TASK_VIEW = { to: "/tasks/$taskId", params: { taskId: TASK } };

it("opens the session the task was last on, while it still lives", () => {
  memory.rememberLastSession(TASK, SECOND);

  expect(landing.taskLanding(TASK, [{ id: FIRST }, { id: SECOND }])).toEqual({
    to: "/tasks/$taskId/sessions/$sessionId",
    params: { taskId: TASK, sessionId: SECOND },
  });
});

it("opens the task view when the task was last on it", () => {
  memory.rememberLastSession(TASK, SECOND);
  memory.rememberLastSession(TASK, null);

  expect(landing.taskLanding(TASK, [{ id: SECOND }])).toEqual(TASK_VIEW);
});

it("opens the task view when the session it was last on is gone", () => {
  memory.rememberLastSession(TASK, SECOND);

  expect(landing.taskLanding(TASK, [{ id: FIRST }])).toEqual(TASK_VIEW);
});

it("opens the task view of a task it knows nothing of", () => {
  memory.rememberLastSession(OTHER, SECOND);

  expect(landing.taskLanding(TASK, [{ id: SECOND }])).toEqual(TASK_VIEW);
});
