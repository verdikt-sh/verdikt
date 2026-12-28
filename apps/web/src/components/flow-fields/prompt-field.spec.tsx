import type { Skill, SkillFolders } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  createEvent,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";

import { AGENTS } from "~/__tests__/agents";
import { PromptField } from "~/components/flow-fields/prompt-field";
import { agentsQuery } from "~/lib/agent-queries";
import type { MenuFlow } from "~/lib/skill-tokens";

const SKILLS: Skill[] = [
  { name: "code-review", description: "Review a branch.", level: "project" },
  {
    name: "create-plan",
    description: "Write a phased plan.",
    level: "project",
  },
  { name: "tdd", description: null, level: "project" },
];

const DROP_TITLE = "Drop to insert its path";

const CLAUDE_FOLDERS: SkillFolders = {
  project: [".claude/skills"],
  personal: ["~/.claude/skills"],
};

const ON_DISK: Record<string, string> = {
  "notes.md": "/Users/me/notes.md",
  "plan.md": "/Users/me/plan.md",
};

function pathOfFile(file: File): string | null {
  return ON_DISK[file.name] ?? null;
}

function Field({
  skills,
  flows,
  onListOpen,
  onNoPath,
  folders,
}: {
  folders: SkillFolders;
  skills: readonly Skill[];
  flows: readonly MenuFlow[];
  onListOpen: () => void;
  onNoPath: () => void;
}) {
  const [value, setValue] = useState("");
  return (
    <PromptField
      value={value}
      onChange={setValue}
      skills={skills}
      flows={flows}
      calling={{ sign: "/", folders }}
      onListOpen={onListOpen}
      pathOfFile={pathOfFile}
      onNoPath={onNoPath}
      aria-label="Prompt"
      placeholder="Describe the task."
    />
  );
}

function open(
  skills: readonly Skill[] = SKILLS,
  {
    flows = [],
    folders = CLAUDE_FOLDERS,
  }: { flows?: readonly MenuFlow[]; folders?: SkillFolders } = {},
) {
  const onListOpen = vi.fn<() => void>();
  const onNoPath = vi.fn<() => void>();
  const queryClient = new QueryClient();
  queryClient.setQueryData(agentsQuery().queryKey, { agents: AGENTS });
  render(
    <QueryClientProvider client={queryClient}>
      <Field
        skills={skills}
        flows={flows}
        folders={folders}
        onListOpen={onListOpen}
        onNoPath={onNoPath}
      />
    </QueryClientProvider>,
  );
  const prompt = screen.getByRole<HTMLTextAreaElement>("textbox", {
    name: "Prompt",
  });
  act(() => {
    prompt.focus();
  });
  return { prompt, onListOpen, onNoPath };
}

function leaveFor(prompt: HTMLElement, to: Element): void {
  const leave = createEvent.dragLeave(prompt);
  Object.defineProperty(leave, "relatedTarget", { value: to });
  fireEvent(prompt, leave);
}

function dragged(types: string[], fileNames: string[] = []) {
  return {
    dataTransfer: {
      types,
      files: fileNames.map((name) => new File(["x"], name)),
      dropEffect: "none",
    },
  };
}

function type(prompt: HTMLTextAreaElement, value: string): void {
  fireEvent.change(prompt, { target: { value } });
}

function placeCaret(prompt: HTMLTextAreaElement, at: number): void {
  prompt.setSelectionRange(at, at);
  fireEvent.select(prompt);
}

function press(prompt: HTMLElement, init: KeyboardEventInit): boolean {
  return fireEvent.keyDown(prompt, init);
}

function names(): string[] {
  return screen
    .getAllByRole("option")
    .map((option) => option.querySelector(".font-mono")?.textContent ?? "");
}

function highlighted(): string | null {
  const option = screen
    .getAllByRole("option")
    .find((candidate) => candidate.getAttribute("aria-selected") === "true");
  return option?.querySelector(".font-mono")?.textContent ?? null;
}

it("opens the Skills list under a / that starts the prompt, the first row highlighted", () => {
  const { prompt, onListOpen } = open();

  type(prompt, "/");

  const list = screen.getByRole("listbox", { name: "Skills" });
  expect(list).toHaveTextContent(
    "This repository .claude/skills/↵ or Tab to insert",
  );
  expect(names()).toEqual(["/code-review", "/create-plan", "/tdd"]);
  expect(highlighted()).toBe("/code-review");
  expect(screen.getByText("Write a phased plan.")).toBeInTheDocument();
  expect(onListOpen).toHaveBeenCalledOnce();
});

it("names every folder the skills of the agent come from, and none when it is not known", () => {
  const { prompt } = open(SKILLS, {
    folders: { project: [".agents/skills", ".codex/skills"], personal: [] },
  });

  type(prompt, "/");

  expect(screen.getByRole("listbox", { name: "Skills" })).toHaveTextContent(
    "This repository .agents/skills/, .codex/skills/↵ or Tab to insert",
  );
  expect(screen.queryByText(/~/u)).not.toBeInTheDocument();
});

const FLOWS: MenuFlow[] = [
  {
    name: "ship",
    description: "Plan, build, review.",
    stepCount: 3,
    launchable: true,
    local: null,
    deletedLocally: false,
  },
  {
    name: "pair",
    description: null,
    stepCount: 1,
    launchable: true,
    local: { files: 1, only: true, outdated: false, branch: "feat/ship" },
    deletedLocally: false,
  },
  {
    name: "broken",
    description: null,
    stepCount: 2,
    launchable: false,
    local: null,
    deletedLocally: false,
  },
];

it("lists the launchable flows under Flows before the Skills, with their step count", () => {
  const { prompt } = open(SKILLS, { flows: FLOWS });

  type(prompt, "/");

  const list = screen.getByRole("listbox", { name: "Flows and skills" });
  expect(list).toHaveTextContent(/^Flows.*This repository/u);
  expect(names()).toEqual([
    "/ship",
    "/pair",
    "/code-review",
    "/create-plan",
    "/tdd",
  ]);
  expect(
    screen.getByText("Plan, build, review. · 3 steps"),
  ).toBeInTheDocument();
  expect(screen.getByText("1 step")).toBeInTheDocument();
});

it("marks a flow only this computer has as new in the menu", () => {
  const { prompt } = open(SKILLS, { flows: FLOWS });

  type(prompt, "/pa");

  expect(screen.getByRole("option", { name: /^\/pair/u })).toHaveTextContent(
    "/pairNew1 step",
  );
});

const OF_BOTH_LEVELS: Skill[] = [
  { name: "say-word", description: "Say a word.", level: "project" },
  { name: "second-word", description: "Add a fruit.", level: "project" },
  { name: "ask", description: null, level: "personal" },
  { name: "secure-endpoint", description: null, level: "personal" },
];

it("lists the skills of the repository first, then the user's own, each under where they are kept", () => {
  const { prompt } = open(OF_BOTH_LEVELS);

  type(prompt, "Use /");

  const [repository, own] = screen.getAllByRole("group");
  expect(repository).toHaveAccessibleName("This repository .claude/skills/");
  expect(own).toHaveAccessibleName("Your skills ~/.claude/skills/");
  expect(names()).toEqual([
    "/say-word",
    "/second-word",
    "/ask",
    "/secure-endpoint",
  ]);
  expect(screen.getAllByText("to insert", { exact: false })).toHaveLength(1);
});

it("keeps the skills of the repository first while a name is typed, and goes from one group to the next with the arrows", () => {
  const { prompt } = open([
    { name: "my-second", description: null, level: "project" },
    { name: "secure", description: null, level: "personal" },
  ]);

  type(prompt, "Use /sec");

  expect(names()).toEqual(["/my-second", "/secure"]);
  press(prompt, { key: "ArrowDown" });
  expect(highlighted()).toBe("/secure");
  press(prompt, { key: "Enter" });
  expect(prompt).toHaveValue("Use /secure ");
});

it("names no group without a skill in it", () => {
  const { prompt } = open(OF_BOTH_LEVELS);

  type(prompt, "Use /ask");

  expect(screen.getAllByRole("group")).toHaveLength(1);
  expect(screen.getByRole("group")).toHaveAccessibleName(
    "Your skills ~/.claude/skills/",
  );
});

it("inserts the highlighted flow's token with Enter", () => {
  const { prompt } = open(SKILLS, { flows: FLOWS });

  type(prompt, "/sh");
  press(prompt, { key: "Enter" });

  expect(prompt).toHaveValue("/ship ");
});

it("offers no flow under a / that does not start the prompt", () => {
  const { prompt } = open(SKILLS, { flows: FLOWS });

  type(prompt, "then /");

  expect(screen.getByRole("listbox", { name: "Skills" })).toBeInTheDocument();
  expect(names()).toEqual(["/code-review", "/create-plan", "/tdd"]);
});

it("points the prompt at the list and its highlighted row, and at nothing once it closes", () => {
  const { prompt } = open();
  expect(prompt).toHaveAttribute("aria-autocomplete", "list");
  expect(prompt).toHaveAttribute("aria-haspopup", "listbox");
  expect(prompt).not.toHaveAttribute("aria-controls");

  type(prompt, "/");
  press(prompt, { key: "ArrowDown" });

  const list = screen.getByRole("listbox");
  const second = screen.getAllByRole("option")[1];
  expect(prompt).toHaveAttribute("aria-controls", list.id);
  expect(prompt).toHaveAttribute("aria-activedescendant", second?.id);
  expect(prompt).not.toHaveAttribute("aria-expanded");

  press(prompt, { key: "Escape" });
  expect(prompt).not.toHaveAttribute("aria-controls");
  expect(prompt).not.toHaveAttribute("aria-activedescendant");
});

it("filters the rows as the name is typed, and shows no list when none matches", () => {
  const { prompt } = open();

  type(prompt, "/re");
  expect(names()).toEqual(["/code-review", "/create-plan"]);

  type(prompt, "/rev");
  expect(names()).toEqual(["/code-review"]);

  type(prompt, "/deploy");
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
});

it("shows no list without skills", () => {
  const { prompt } = open([]);
  type(prompt, "/");
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
});

it("asks for the list again even while it knows no skill", () => {
  const { prompt, onListOpen } = open([]);

  type(prompt, "Fix it");
  expect(onListOpen).not.toHaveBeenCalled();
  type(prompt, "Fix it with /");

  expect(onListOpen).toHaveBeenCalledOnce();
});

it("shows no list for a / inside a path", () => {
  const { prompt } = open();
  type(prompt, "Read ~/notes/t");
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
});

it("moves the highlight with ↓ and ↑, round the ends, and keeps the keys", () => {
  const { prompt } = open();
  type(prompt, "/");

  expect(press(prompt, { key: "ArrowUp" })).toBe(false);
  expect(highlighted()).toBe("/tdd");
  expect(press(prompt, { key: "ArrowDown" })).toBe(false);
  expect(highlighted()).toBe("/code-review");
  press(prompt, { key: "ArrowDown" });
  expect(highlighted()).toBe("/create-plan");
});

it("inserts the highlighted skill and a space with ↵, the caret after it, and closes the list", () => {
  const { prompt } = open();
  type(prompt, "/cr");
  press(prompt, { key: "ArrowDown" });

  expect(press(prompt, { key: "Enter" })).toBe(false);

  expect(prompt).toHaveValue("/create-plan ");
  expect(prompt.selectionStart).toBe(13);
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
});

it("inserts with Tab too", () => {
  const { prompt } = open();
  type(prompt, "/td");

  expect(press(prompt, { key: "Tab" })).toBe(false);

  expect(prompt).toHaveValue("/tdd ");
});

it("replaces the word under the caret in the middle of the prompt", () => {
  const { prompt } = open();
  type(prompt, "Fix /cr now");
  placeCaret(prompt, 7);

  press(prompt, { key: "Enter" });

  expect(prompt).toHaveValue("Fix /create-plan now");
  expect(prompt.selectionStart).toBe(17);
});

it("leaves ⇧↵, ⌘↵, a ↵ with another modifier and a ↵ that ends an IME composition to others", () => {
  const { prompt } = open();
  type(prompt, "/");

  expect(press(prompt, { key: "Enter", shiftKey: true })).toBe(true);
  expect(press(prompt, { key: "Enter", metaKey: true })).toBe(true);
  expect(press(prompt, { key: "Enter", isComposing: true })).toBe(true);
  expect(press(prompt, { key: "Enter", ctrlKey: true })).toBe(true);
  expect(press(prompt, { key: "Tab", altKey: true })).toBe(true);

  expect(prompt).toHaveValue("/");
  expect(screen.getByRole("listbox")).toBeInTheDocument();
});

it("closes with Esc, which it keeps, until the prompt changes again", () => {
  const { prompt, onListOpen } = open();
  type(prompt, "/");

  expect(press(prompt, { key: "Escape" })).toBe(false);
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  expect(press(prompt, { key: "Escape" })).toBe(true);

  type(prompt, "/c");
  expect(screen.getByRole("listbox")).toBeInTheDocument();
  expect(onListOpen).toHaveBeenCalledTimes(2);
});

it("leaves the keys alone while the list is closed", () => {
  const { prompt } = open();
  type(prompt, "Fix it");

  expect(press(prompt, { key: "Enter" })).toBe(true);
  expect(press(prompt, { key: "ArrowDown" })).toBe(true);
  expect(press(prompt, { key: "Tab" })).toBe(true);
});

it("highlights a row the mouse moves over, not one that opened under a resting mouse, and inserts it on a click, keeping the focus", () => {
  const { prompt } = open();
  type(prompt, "/");
  const [, , tdd] = screen.getAllByRole("option");
  if (tdd === undefined) {
    throw new Error("expected a third row");
  }

  fireEvent.mouseMove(tdd, { movementX: 0, movementY: 0 });
  expect(highlighted()).toBe("/code-review");
  fireEvent.mouseMove(tdd, { movementX: 2, movementY: 1 });
  expect(highlighted()).toBe("/tdd");
  expect(fireEvent.mouseDown(tdd)).toBe(false);
  fireEvent.click(tdd);

  expect(prompt).toHaveValue("/tdd ");
  expect(prompt).toHaveFocus();
});

const MIRROR = "[data-slot=input-group-mirror]";

function marks(): string[] {
  return screen
    .queryAllByText(/./u, { selector: "[data-skill]" })
    .map((mark) => mark.textContent);
}

it("renders the prompt's text behind it, out of reach of assistive tech, the focus and the pointer", () => {
  const { prompt } = open();
  type(prompt, "Fix it\nwith care\n");

  const layer = screen.getByText(/Fix it/u, { selector: MIRROR });
  expect(layer).toHaveTextContent(/^Fix it\nwith care\n\u200B$/u, {
    normalizeWhitespace: false,
  });
  expect(layer).toHaveAttribute("aria-hidden", "true");
  expect(layer).toHaveClass("pointer-events-none");
  expect(layer).not.toHaveAttribute("tabindex");
});

it("marks only the known skills of the text, those inserted from the list included", () => {
  const { prompt } = open();
  type(prompt, "/tdd then /deploy, x/tdd and ~/notes/tdd ");
  expect(marks()).toEqual(["/tdd"]);
  expect(
    screen.getByText("/tdd", { selector: "[data-skill]" }),
  ).toHaveAttribute("data-skill", "tdd");

  type(prompt, "/tdd then /cr");
  press(prompt, { key: "Enter" });

  expect(marks()).toEqual(["/tdd", "/create-plan"]);
  expect(screen.getByText(/then/u, { selector: MIRROR })).toHaveTextContent(
    /^\/tdd then \/create-plan \u200B$/u,
    { normalizeWhitespace: false },
  );
});

it("hangs the open list on the word under the caret", () => {
  const { prompt } = open();
  type(prompt, "First line\n/cr");

  expect(
    screen.getByText("/cr", { selector: "[data-slot=prompt-field-token]" }),
  ).toBeInTheDocument();

  press(prompt, { key: "Escape" });
  expect(
    screen.queryByText("/cr", { selector: "[data-slot=prompt-field-token]" }),
  ).not.toBeInTheDocument();
});

it("keeps the mark on a known skill typed whole under the caret while the list is open", () => {
  const { prompt } = open();
  type(prompt, "/tdd");

  expect(screen.getByRole("listbox", { name: "Skills" })).toBeInTheDocument();
  expect(
    screen.getByText("/tdd", {
      selector: "[data-slot=prompt-field-token] > [data-skill]",
    }),
  ).toHaveAttribute("data-skill", "tdd");
});

it("closes the list when the prompt loses the focus, and opens it again on focus", () => {
  const { prompt, onListOpen } = open();
  type(prompt, "/");

  act(() => {
    prompt.blur();
  });
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

  act(() => {
    prompt.focus();
  });
  expect(screen.getByRole("listbox")).toBeInTheDocument();
  expect(onListOpen).toHaveBeenCalledTimes(2);
});

it("shows the drop hint while files are dragged over the prompt, and only files", () => {
  const { prompt } = open();

  fireEvent.dragEnter(prompt, dragged(["text/plain"]));
  expect(screen.queryByText(DROP_TITLE)).not.toBeInTheDocument();

  const over = dragged(["Files"]);
  const allowed = fireEvent.dragOver(prompt, over);

  expect(allowed).toBe(false);
  expect(over.dataTransfer.dropEffect).toBe("copy");
  expect(screen.getByText(DROP_TITLE)).toBeInTheDocument();
  expect(
    screen.getByText("The file is not copied: the agent reads it where it is."),
  ).toBeInTheDocument();
});

it("keeps the drop hint while the drag moves within the prompt, and hides it once it leaves", () => {
  const { prompt } = open();
  type(prompt, "/");
  fireEvent.dragEnter(prompt, dragged(["Files"]));

  leaveFor(prompt, screen.getByRole("listbox"));
  expect(screen.getByText(DROP_TITLE)).toBeInTheDocument();

  leaveFor(prompt, document.body);
  expect(screen.queryByText(DROP_TITLE)).not.toBeInTheDocument();
});

it("appends the paths of the dropped files once, gives the focus back and leaves the skills list closed", () => {
  const { prompt, onNoPath } = open();
  type(prompt, "Read");
  act(() => {
    prompt.blur();
  });
  fireEvent.dragEnter(prompt, dragged(["Files"]));

  const allowed = fireEvent.drop(prompt, dragged(["Files"], ["notes.md"]));

  expect(allowed).toBe(false);
  expect(prompt).toHaveValue("Read /Users/me/notes.md ");
  expect(prompt).toHaveFocus();
  expect(prompt.selectionStart).toBe(prompt.value.length);
  expect(screen.queryByText(DROP_TITLE)).not.toBeInTheDocument();
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  expect(onNoPath).not.toHaveBeenCalled();
});

it("tells when no dropped item has a path on disk, and changes nothing", () => {
  const { prompt, onNoPath } = open();
  type(prompt, "Read");
  fireEvent.dragEnter(prompt, dragged(["Files"]));

  fireEvent.drop(prompt, dragged(["Files"], ["image.png"]));

  expect(onNoPath).toHaveBeenCalledOnce();
  expect(prompt).toHaveValue("Read");
  expect(screen.queryByText(DROP_TITLE)).not.toBeInTheDocument();
});

it("inserts the paths it has and tells when some dropped items have none", () => {
  const { prompt, onNoPath } = open();
  type(prompt, "Read");

  fireEvent.drop(
    prompt,
    dragged(["Files"], ["notes.md", "image.png", "plan.md"]),
  );

  expect(prompt).toHaveValue("Read /Users/me/notes.md /Users/me/plan.md ");
  expect(onNoPath).toHaveBeenCalledOnce();
});

it("leaves a drop that holds no file to the prompt", () => {
  const { prompt, onNoPath } = open();

  const allowed = fireEvent.drop(prompt, dragged(["text/plain"]));

  expect(allowed).toBe(true);
  expect(onNoPath).not.toHaveBeenCalled();
});
