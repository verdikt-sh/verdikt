import type { Repo, SuggestAnswer, SuggestInput } from "@repo/sdk";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useInputSuggestions } from "~/features/new-task/hooks/use-input-suggestions";

const api = vi.hoisted(() => ({
  asked: [] as (SuggestInput | null)[],
  answers: new Map<string, SuggestAnswer>(),
}));

vi.mock("~/api/flow.queries", () => ({
  useKeptSuggestions: (input: SuggestInput | null) =>
    input === null
      ? null
      : (api.answers.get(`${String(input.startRef)} ${input.query}`) ?? null),
  useSuggestions: (input: SuggestInput | null) => {
    api.asked.push(input);
    const answer =
      input === null
        ? null
        : (api.answers.get(`${String(input.startRef)} ${input.query}`) ?? null);
    return { answer, loading: input !== null && answer === null };
  },
}));

const REPO: Repo = {
  id: "0190a3c2-7b1e-7c00-8000-000000000001",
  name: "platform",
  firstName: "platform",
  root: "/code/platform",
  startBranch: null,
};

const NEXT: Repo = {
  ...REPO,
  startBranch: { ref: "refs/heads/next", name: "next" },
};

function answering(...values: string[]): SuggestAnswer {
  return {
    kind: "suggestions",
    suggestions: values.map((value) => ({ value, label: value, url: null })),
  };
}

function hooked() {
  return renderHook(
    ({ repo }: { repo: Repo }) =>
      useInputSuggestions({ repo, flow: "greet", input: "name" }),
    { initialProps: { repo: REPO } },
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  api.asked.length = 0;
  api.answers.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

it("asks the script nothing before the field is used, then at once, then only when the typing rests", () => {
  const { result } = hooked();
  expect(api.asked.at(-1)).toBeNull();

  act(() => {
    result.current.suggested.search("");
  });
  expect(api.asked.at(-1)?.query).toBe("");
  expect(result.current.suggested.loading).toBe(true);

  act(() => {
    result.current.suggested.search("a");
  });
  act(() => {
    result.current.suggested.search("ad");
  });
  expect(api.asked.at(-1)?.query).toBe("");
  act(() => {
    vi.advanceTimersByTime(250);
  });
  expect(api.asked.map((input) => input?.query)).not.toContain("a");
  expect(api.asked.at(-1)?.query).toBe("ad");
});

it("keeps the values of the answer before while the next one is on its way or gave way to a newer one, never those of another branch", () => {
  api.answers.set("null ", answering("ada", "grace"));
  api.answers.set("null ad", { kind: "failed", reason: "superseded" });
  const { result, rerender } = hooked();
  const values = (): string[] =>
    result.current.suggested.suggestions.map(({ value }) => value);

  act(() => {
    result.current.suggested.search("");
  });
  expect(values()).toEqual(["ada", "grace"]);
  for (const query of ["ad", "ada"]) {
    act(() => {
      result.current.suggested.search(query);
      vi.advanceTimersByTime(250);
    });
    expect(api.asked.at(-1)?.query).toBe(query);
    expect(values()).toEqual(["ada", "grace"]);
    expect(result.current.answer?.kind).toBe("suggestions");
  }

  rerender({ repo: NEXT });

  expect(values()).toEqual([]);
  expect(result.current.suggested.loading).toBe(true);
});
