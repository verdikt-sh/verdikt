import type { AgentModel, Preferences } from "@repo/sdk";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { CLAUDE } from "~/__tests__/agents";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { PreferenceMenus } from "~/components/agent-menus/preference-menus";
import { TooltipProvider } from "~/components/ui/tooltip";

vi.mock("~/lib/host", () => ({ hostPlatform: "darwin" }));

const PREFERENCES: Preferences = {
  theme: "system",
  lightTheme: "light",
  darkTheme: "dark",
  firstLaunch: "done",
  lastRepo: null,
  model: "opus",
  effort: "high",
  permissionMode: "own",
  fastMode: false,
  agent: null,
  defaultAgent: null,
  agentChoices: {},
  notifyReplyFinished: true,
  notifyNeedsYou: true,
  notifyFlows: true,
  notifyComments: true,
  notifyStorage: true,
  notificationSound: true,
  reportWriter: "agent",
  reportPostsWithGh: true,
  reportAttachesActions: true,
  shortcuts: {},
  currentOrganisation: null,
};

const OPUS: AgentModel = {
  value: "opus",
  displayName: "Opus",
  description: "For complex tasks",
  effortLevels: ["low", "medium", "high", "xhigh", "max"],
  supportsFastMode: true,
  isDefault: false,
  disabled: false,
  version: null,
  older: false,
  resolvedModel: null,
};

const HAIKU: AgentModel = {
  value: "haiku",
  displayName: "Haiku",
  description: null,
  effortLevels: [],
  supportsFastMode: false,
  isDefault: false,
  disabled: false,
  version: null,
  older: false,
  resolvedModel: null,
};

const MODELS: AgentModel[] = [OPUS, HAIKU];

const onEffort = vi.fn();

function showMenus(
  models: readonly AgentModel[] | undefined,
  kept: Partial<Preferences> = {},
): ReturnType<typeof vi.fn> {
  return showLaunching({ models, kept, effort: null });
}

function showLaunching({
  models,
  kept,
  effort,
}: {
  models: readonly AgentModel[] | undefined;
  kept: Partial<Preferences>;
  effort: Preferences["effort"] | null;
}): ReturnType<typeof vi.fn> {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  const onChoose = vi.fn();
  render(
    <TooltipProvider>
      <PreferenceMenus
        agent={CLAUDE}
        preferences={{ ...PREFERENCES, ...kept }}
        effort={effort}
        onEffort={onEffort}
        models={models}
        placeholder="Loading…"
        extras={[]}
        modelExtras={[]}
        onChoose={onChoose}
      />
    </TooltipProvider>,
  );
  return onChoose;
}

function openModelMenu(name: string): void {
  fireEvent.pointerDown(screen.getByRole("button", { name }), {
    button: 0,
    ctrlKey: false,
  });
}

function offered(): string[] {
  return screen
    .getAllByRole("menuitemradio")
    .map((item) => item.textContent ?? "");
}

it("offers the models the host listed, named the way it names them, and keeps the one picked", async () => {
  const onChoose = showMenus(MODELS);
  openModelMenu("Model: Opus");

  await screen.findByRole("menu");
  expect(offered()).toEqual(["OpusFor complex tasks", "Haiku"]);
  fireEvent.click(screen.getByRole("menuitemradio", { name: "Haiku" }));

  expect(onChoose).toHaveBeenCalledWith({ name: "model", value: "haiku" });
});

it("shows a kept model the host does not list by its own id, checked, beside the others", async () => {
  showMenus(MODELS, { model: "opus[1m]" });
  openModelMenu("Model: opus[1m]");

  await screen.findByRole("menu");
  expect(offered()).toEqual(["OpusFor complex tasks", "Haiku", "opus[1m]"]);
  expect(screen.getByRole("menuitemradio", { name: "opus[1m]" })).toBeChecked();
});

const OLDER: AgentModel = {
  ...HAIKU,
  value: "claude-opus-4-8",
  displayName: "Opus 4.8",
  version: "4.8",
  older: true,
};

it("shows the version of a model beside its name, and the older models under More models", async () => {
  const onChoose = showMenus([{ ...OPUS, version: "5.5" }, OLDER]);
  openModelMenu("Model: Opus");

  await screen.findByRole("menu");
  expect(offered()).toEqual(["Opus 5.5For complex tasks"]);
  fireEvent.click(screen.getByRole("menuitem", { name: "More models" }));
  fireEvent.click(
    await screen.findByRole("menuitemradio", { name: "Opus 4.8" }),
  );

  expect(onChoose).toHaveBeenCalledWith({
    name: "model",
    value: "claude-opus-4-8",
  });
});

it("names a kept older model on the button, and lists it once, under More models", async () => {
  showMenus([OPUS, OLDER], { model: "claude-opus-4-8" });
  openModelMenu("Model: Opus 4.8");

  await screen.findByRole("menu");
  expect(offered()).toEqual(["OpusFor complex tasks"]);
  fireEvent.click(screen.getByRole("menuitem", { name: "More models" }));

  expect(
    await screen.findByRole("menuitemradio", { name: "Opus 4.8" }),
  ).toBeChecked();
});

it("offers no More models while there is no older model", async () => {
  showMenus(MODELS);
  openModelMenu("Model: Opus");

  await screen.findByRole("menu");
  expect(
    screen.queryByRole("menuitem", { name: "More models" }),
  ).not.toBeInTheDocument();
});

it("shows the kept model by its own id while the host's list has not arrived", async () => {
  showMenus(undefined);
  openModelMenu("Model: opus");

  await screen.findByRole("menu");
  expect(offered()).toEqual(["opus"]);
});

const SONNET: AgentModel = {
  value: "claude-sonnet-4-6",
  displayName: "Sonnet 4.6",
  description: null,
  effortLevels: ["low", "medium", "high"],
  supportsFastMode: false,
  isDefault: false,
  disabled: false,
  version: null,
  older: false,
  resolvedModel: null,
};

it("offers only the levels of the chosen model in Effort, with Default on the default effort alone", async () => {
  showMenus([...MODELS, SONNET], { model: "claude-sonnet-4-6" });
  openModelMenu("Effort: High");

  await screen.findByRole("menu");
  expect(offered()).toEqual(["Low", "Medium", "HighDefault"]);
});

it("checks High for a default Max on a model that stops at High, and hands the level picked to this launch without keeping it", async () => {
  const onChoose = showMenus([...MODELS, SONNET], {
    model: "claude-sonnet-4-6",
    effort: "max",
  });
  openModelMenu("Effort: High");

  await screen.findByRole("menu");
  expect(screen.getByRole("menuitemradio", { name: /^High/u })).toBeChecked();
  fireEvent.click(screen.getByRole("menuitemradio", { name: /^Low/u }));

  expect(onEffort).toHaveBeenCalledWith("low");
  expect(onChoose).not.toHaveBeenCalled();
});

it("shows the effort picked for this launch, and leaves Default on the default effort", async () => {
  showLaunching({ models: MODELS, kept: {}, effort: "max" });
  openModelMenu("Effort: Max");

  await screen.findByRole("menu");
  expect(screen.getByRole("menuitemradio", { name: /^Max/u })).toBeChecked();
  expect(offered()).toEqual([
    "Low",
    "Medium",
    "HighDefault",
    "Extra high",
    "Max",
  ]);
});

it("shows no Effort for a model with no levels", () => {
  showMenus(MODELS, { model: "haiku" });

  expect(
    screen.queryByRole("button", { name: /^Effort/u }),
  ).not.toBeInTheDocument();
});

it("offers the five levels while the host's list has not arrived", async () => {
  showMenus(undefined);
  openModelMenu("Effort: High");

  await screen.findByRole("menu");
  expect(offered()).toHaveLength(5);
});

it("shows no fast mode toggle for a model that does not support it", () => {
  showMenus(MODELS, { model: "haiku" });
  expect(
    screen.queryByRole("button", {
      name: "Fast mode, billed in usage credits",
    }),
  ).not.toBeInTheDocument();
});

it("shows no fast mode toggle while the host's list has not arrived", () => {
  showMenus(undefined);

  expect(
    screen.queryByRole("button", {
      name: "Fast mode, billed in usage credits",
    }),
  ).not.toBeInTheDocument();
});

it("puts the fast mode toggle right after Effort, before Permissions", () => {
  showMenus(MODELS);

  expect(
    screen.getAllByRole("button").map((button) => button.ariaLabel ?? ""),
  ).toEqual([
    expect.stringMatching(/^Model:/u),
    expect.stringMatching(/^Effort:/u),
    "Fast mode, billed in usage credits",
    expect.stringMatching(/^Permissions:/u),
  ]);
});

it("shows the fast mode off, and turns it on with a click", () => {
  const onChoose = showMenus(MODELS);
  const toggle = screen.getByRole("button", {
    name: "Fast mode, billed in usage credits",
  });

  expect(toggle).toHaveAttribute("aria-pressed", "false");
  expect(toggle).toHaveTextContent(/^Fast$/u);
  fireEvent.click(toggle);

  expect(onChoose).toHaveBeenCalledWith({ name: "fastMode", value: true });
});

it("keeps the short label Fast when the fast mode is on, and turns it off with a click", () => {
  const onChoose = showMenus(MODELS, { model: "opus[1m]", fastMode: true });
  const toggle = screen.getByRole("button", {
    name: "Fast mode, billed in usage credits",
  });

  expect(toggle).toHaveAttribute("aria-pressed", "true");
  expect(toggle).toHaveTextContent(/^Fast$/u);
  fireEvent.click(toggle);

  expect(onChoose).toHaveBeenCalledWith({ name: "fastMode", value: false });
});
