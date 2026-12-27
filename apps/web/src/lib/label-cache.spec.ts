import type { LabelledTasks } from "@repo/sdk";
import type { Label } from "@repo/sdk/label";
import { expect, it } from "vitest";

import {
  withLabelHidden,
  withLabelHiddenBack,
  withTaskLabels,
  withTaskLabelsBack,
} from "~/lib/label-cache";

const FROM_SAM = {
  key: "client",
  value: "acme",
  origin: "hand",
  by: "Sam",
} as const;

const KNOWN: LabelledTasks = {
  tasks: [
    {
      taskId: "report",
      editable: true,
      nameable: true,
      labels: [FROM_SAM],
      found: [{ key: "client", value: "nova", by: "triage" }],
    },
  ],
};

const NOVA: Label = { key: "client", value: "nova" };
const URGENT: Label = { key: "urgent", value: null };

function setOn(taskId: string, ...set: Label[]) {
  return { taskId, set, remove: [] };
}

it("changes a value at once, as mine", () => {
  const { tasks } = withTaskLabels(KNOWN, setOn("report", NOVA));

  expect(tasks[0]?.labels).toEqual([{ ...NOVA, origin: "hand", by: null }]);
});

it("keeps who set a label the change does not touch, in the order of the keys", () => {
  const { tasks } = withTaskLabels(
    KNOWN,
    setOn("report", URGENT, { key: "budget", value: "q1" }),
  );

  expect(tasks[0]?.labels.map(({ key }) => key)).toEqual([
    "budget",
    "client",
    "urgent",
  ]);
  expect(tasks[0]?.labels[1]).toEqual(FROM_SAM);
});

it("forgets what a flow found once the label is changed, and gives it back when the host refuses", () => {
  const input = setOn("report", NOVA);
  const changed = withTaskLabels(KNOWN, input);

  expect(changed.tasks[0]?.found).toEqual([]);
  expect(withTaskLabelsBack(changed, { input, before: KNOWN })).toEqual(KNOWN);
});

it("removes a label", () => {
  const { tasks } = withTaskLabels(KNOWN, {
    taskId: "report",
    set: [],
    remove: ["client"],
  });

  expect(tasks[0]?.labels).toEqual([]);
});

it("adds the first label of a task the list does not hold yet", () => {
  const { tasks } = withTaskLabels(KNOWN, setOn("other", URGENT));

  expect(tasks).toHaveLength(2);
  expect(tasks[1]).toMatchObject({
    taskId: "other",
    editable: true,
    labels: [URGENT],
  });
});

it("puts back what a refused change replaced or removed", () => {
  const replaced = setOn("report", NOVA);
  const removed = { taskId: "report", set: [], remove: ["client"] };

  for (const input of [replaced, removed]) {
    expect(
      withTaskLabelsBack(withTaskLabels(KNOWN, input), {
        input,
        before: KNOWN,
      }),
    ).toEqual(KNOWN);
  }
});

it("takes a refused label away and leaves a later change alone", () => {
  const first = setOn("report", NOVA, URGENT);
  const orbit: Label = { key: "client", value: "orbit" };
  const shown = withTaskLabels(
    withTaskLabels(KNOWN, first),
    setOn("report", orbit),
  );

  const { tasks } = withTaskLabelsBack(shown, { input: first, before: KNOWN });

  expect(tasks[0]?.labels).toEqual([{ ...orbit, origin: "hand", by: null }]);
});

it("hides a label on every task it is named for, and puts it back", () => {
  const input = { orgId: null, label: { key: "client", value: "ACME" } };
  const detached = { ...KNOWN.tasks[0], taskId: "detached", nameable: false };
  const before = { tasks: [...KNOWN.tasks, detached] } as LabelledTasks;

  const hidden = withLabelHidden(before, input);

  expect(hidden.tasks.map(({ labels }) => labels)).toEqual([[], [FROM_SAM]]);
  expect(withLabelHiddenBack(hidden, { input, before })).toEqual(before);
});
