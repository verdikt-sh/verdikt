import type { AutomationDetail, FoundAutomation } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { triggeredAutomation } from "~/__tests__/automations";
import { useUpdateAutomation } from "~/api/automation.mutations";
import { useAutomation, useAutomations } from "~/api/automation.queries";
import {
  useAnswerBurst,
  useLookNow,
  useResumeTrigger,
} from "~/api/trigger.mutations";

const host = vi.hoisted(() => ({
  get: vi.fn<() => Promise<FoundAutomation>>(),
  answer: vi.fn<() => Promise<FoundAutomation>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    automation: {
      get: () => host.get(),
      list: async () => {
        const { automation } = await host.get();
        return {
          automations: automation === null ? [] : [automation.automation],
        };
      },
      look: () => host.answer(),
      update: async () => ({ ...(await host.answer()), errors: null }),
      resume: () => host.answer(),
      answerBurst: async () => ({
        outcome: "answered",
        queued: 0,
        ...(await host.answer()),
      }),
      occurrences: () =>
        Promise.resolve({ occurrences: [], total: 0, next: null }),
    },
  });
});

const GOES_ON = triggeredAutomation();

const STOPPED = triggeredAutomation({
  stop: {
    reason: "secret-missing",
    since: "2026-12-26T08:00:00.000Z",
    problem: null,
  },
});

const { id } = GOES_ON;

const ACTIONS = {
  look: () => useLookNow().mutateAsync,
  resume: () => useResumeTrigger().mutateAsync,
  answerBurst: () => {
    const answer = useAnswerBurst();
    return () =>
      answer.mutateAsync({
        id,
        burstAt: "2026-12-26T08:00:00.000Z",
        start: { kind: "all" },
      });
  },
  update: () => {
    const save = useUpdateAutomation();
    return () =>
      save.mutateAsync({
        id,
        name: GOES_ON.name,
        flow: { level: "project", name: GOES_ON.flow.name },
        repoId: "repo",
        launchText: null,
        inputs: {},
        starts: GOES_ON.starts,
      });
  },
} satisfies Record<string, () => (input: { id: string }) => Promise<unknown>>;

function found(automation: AutomationDetail["automation"]): FoundAutomation {
  return {
    automation: {
      automation,
      launchText: null,
      agent: null,
      inputs: {},
      secretInputs: [],
      needsEvent: true,
      askedEvents: [],
      queued: [],
    },
  };
}

beforeEach(() => {
  host.get.mockReset();
  host.answer.mockReset();
});

describe("the answer of a change to a trigger", () => {
  it.each(["look", "resume", "answerBurst", "update"] as const)(
    "of %s never hides what a later read says, on the page and in the lists",
    async (action) => {
      const client = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      host.get.mockResolvedValue(found(GOES_ON));
      const { result } = renderHook(
        () => ({
          detail: useAutomation(id).detail,
          listed: useAutomations(null).automations?.[0],
          act: ACTIONS[action](),
        }),
        {
          wrapper: ({ children }: { children: ReactNode }) => (
            <QueryClientProvider client={client}>
              {children}
            </QueryClientProvider>
          ),
        },
      );
      await waitFor(() => {
        expect(result.current.listed).toBeDefined();
        expect(result.current.detail).not.toBeNull();
      });
      const answer = Promise.withResolvers<FoundAutomation>();
      host.answer.mockReturnValue(answer.promise);

      const acting = result.current.act({ id });
      host.get.mockResolvedValue(found(STOPPED));
      await act(async () => {
        answer.resolve(found(GOES_ON));
        await acting;
      });

      await waitFor(() => {
        expect(result.current.detail?.automation.reading?.stop?.reason).toBe(
          "secret-missing",
        );
        expect(result.current.listed?.reading?.stop?.reason).toBe(
          "secret-missing",
        );
      });
    },
  );
});
