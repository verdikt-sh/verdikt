import type { Skill } from "@repo/sdk";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import type { OfferedSkills } from "~/api/skill.queries";
import { SkillPicker } from "~/components/flow-fields/skill-picker";

const RETITLE: Skill = {
  name: "retitle",
  description: "Change the page title.",
  level: "project",
};
const JUDGE: Skill = { name: "judge", description: null, level: "project" };
const MY_NOTES: Skill = { name: "notes", description: null, level: "personal" };
const MY_RETITLE: Skill = {
  name: "retitle",
  description: "Mine.",
  level: "personal",
};

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  Element.prototype.scrollIntoView = vi.fn();
});

function picker(
  offered: Partial<OfferedSkills> = {},
  {
    value = "",
    flowLevel = "project",
  }: { value?: string; flowLevel?: "project" | "personal" } = {},
) {
  const onChoose = vi.fn<(value: string) => void>();
  const reread = vi.fn<() => void>();
  render(
    <SkillPicker
      id="skill"
      label="Skill to run"
      flowLevel={flowLevel}
      value={value}
      skills={{
        skills: [MY_NOTES, RETITLE, JUDGE],
        outranked: [],
        folders: { project: [], personal: [] },
        loading: false,
        failed: false,
        reread,
        ...offered,
      }}
      onChoose={onChoose}
      aria-describedby={undefined}
      aria-invalid={undefined}
    />,
  );
  return { onChoose, reread };
}

function openList(): HTMLElement {
  fireEvent.click(screen.getByRole("button", { name: /^Skill to run/u }));
  return screen.getByRole("combobox", { name: "Find a skill" });
}

function namesIn(group: string): (string | null)[] {
  return within(screen.getByRole("group", { name: group }))
    .getAllByRole("option")
    .map((option) => option.textContent);
}

it("lists the skills of the repo, then yours, read again when the list opens", () => {
  const { reread } = picker();
  expect(reread).not.toHaveBeenCalled();

  openList();

  expect(reread).toHaveBeenCalledOnce();
  expect(namesIn("This repository")).toEqual([
    "/judge",
    "/retitleChange the page title.",
  ]);
  expect(namesIn("Your skills")).toEqual(["/notes"]);
  expect(screen.getAllByRole("option")[0]).toHaveTextContent("/judge");
});

it("finds a skill by its name, typed with or without its slash, and picks it on Enter", () => {
  const { onChoose } = picker();
  const search = openList();

  fireEvent.change(search, { target: { value: "/ret" } });
  expect(screen.getAllByRole("option")).toHaveLength(1);
  fireEvent.keyDown(search, { key: "Enter" });

  expect(onChoose).toHaveBeenCalledWith("project/retitle");
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
});

it("offers both skills of one name, each in its group, and sends the one picked", () => {
  const { onChoose } = picker({
    skills: [MY_RETITLE],
    outranked: [RETITLE],
    folders: { project: [], personal: [] },
  });
  openList();

  expect(namesIn("This repository")).toEqual([
    "/retitleChange the page title.",
  ]);
  expect(namesIn("Your skills")).toEqual(["/retitleMine."]);
  fireEvent.click(screen.getByRole("option", { name: /Mine/u }));

  expect(onChoose).toHaveBeenCalledWith("personal/retitle");
});

it("says which one is chosen when a project skill and a personal skill have the same name", () => {
  picker(
    {
      skills: [MY_RETITLE],
      outranked: [RETITLE],
      folders: { project: [], personal: [] },
    },
    { value: "project/retitle" },
  );

  expect(
    screen.getByRole("button", {
      name: "Skill to run: /retitle, This repository",
    }),
  ).toHaveTextContent("/retitleThis repository");
});

it("shows the default of the flow before a choice, and marks the chosen skill in the list", () => {
  picker({}, { value: "retitle" });
  expect(
    screen.getByRole("button", { name: "Skill to run: /retitle" }),
  ).toBeVisible();

  openList();

  expect(screen.getByRole("option", { checked: true })).toHaveTextContent(
    "/retitle",
  );
});

it.each([
  ["project", "This repository"],
  ["personal", "Your skills"],
] as const)(
  "says which of two skills of one name the default of a %s flow runs",
  (flowLevel, from) => {
    picker(
      {
        skills: [MY_RETITLE],
        outranked: [RETITLE],
        folders: { project: [], personal: [] },
      },
      { value: "retitle", flowLevel },
    );

    expect(
      screen.getByRole("button", { name: `Skill to run: /retitle, ${from}` }),
    ).toBeVisible();
  },
);

it("does not pick on the repeats of an Enter still held from the button", () => {
  const { onChoose } = picker();
  const search = openList();

  fireEvent.keyDown(search, { key: "Enter", repeat: true });

  expect(onChoose).not.toHaveBeenCalled();
});

it("closes on Escape without choosing", () => {
  const { onChoose } = picker();

  fireEvent.keyDown(openList(), { key: "Escape" });

  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  expect(onChoose).not.toHaveBeenCalled();
});

it.each([
  [{ skills: [], loading: true }, "Loading skills…"],
  [{ skills: [], failed: true }, "The skills could not be loaded."],
  [{ skills: [] }, "No skill to choose from."],
])("says why the list %o is empty", (offered, text) => {
  picker(offered);
  openList();

  expect(screen.getByText(text)).toBeVisible();
});

it("says so when no skill has the name typed", () => {
  picker();

  fireEvent.change(openList(), { target: { value: "zzz" } });

  expect(screen.getByText("No skill matches.")).toBeVisible();
});

it("shows 200 skills at most and says how many more there are", () => {
  picker({
    skills: Array.from({ length: 203 }, (_, at) => ({
      name: `skill-${at}`,
      description: null,
      level: "project",
    })),
  });
  openList();

  expect(screen.getAllByRole("option")).toHaveLength(200);
  expect(screen.getByText("3 more skills. Type to find them.")).toBeVisible();
});
