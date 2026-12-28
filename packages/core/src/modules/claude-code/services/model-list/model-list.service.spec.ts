import type {
  ClaudeModel,
  ListedModel,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.types";
import type { KeptModelList } from "@repo/core/modules/claude-code/adapters/claude-model-list-store/claude-model-list-store.port";
import { ModelListService } from "@repo/core/modules/claude-code/services/model-list/model-list.service";
import { describe, expect, it } from "vitest";

const EVERY_EFFORT = ["low", "medium", "high", "xhigh", "max"] as const;

function listed(value: string, more: Partial<ListedModel> = {}): ListedModel {
  return {
    value,
    displayName: value,
    description: null,
    effortLevels: [],
    supportsFastMode: false,
    disabled: false,
    resolvedModel: null,
    ...more,
  };
}

function kept(
  models: readonly ListedModel[],
  { defaultModel = null, version = "2.1.325" }: KeptOptions = {},
): KeptModelList {
  return {
    readAt: new Date("2026-11-16T18:00:00.000Z"),
    claude: { path: "/opt/homebrew/bin/claude", version },
    listing: { models, defaultModel, own: null },
  };
}

type KeptOptions = { defaultModel?: string | null; version?: string };

function row(
  models: readonly ClaudeModel[],
  value: string,
): ClaudeModel | undefined {
  return models.find((model) => model.value === value);
}

const merged = (list: KeptModelList | null) =>
  new ModelListService().merged(list);

describe("ModelListService.merged", () => {
  it("answers the four aliases alone while Claude Code gave no list", () => {
    const answer = merged(null);

    expect(answer.complete).toBe(false);
    expect(answer.models).toEqual([
      {
        value: "fable",
        displayName: "Fable",
        description: "For the hardest tasks",
        effortLevels: EVERY_EFFORT,
        supportsFastMode: false,
        isDefault: false,
        disabled: false,
        version: null,
        older: false,
        resolvedModel: null,
      },
      {
        value: "opus",
        displayName: "Opus",
        description: "For complex tasks",
        effortLevels: EVERY_EFFORT,
        supportsFastMode: true,
        isDefault: false,
        disabled: false,
        version: null,
        older: false,
        resolvedModel: null,
      },
      {
        value: "sonnet",
        displayName: "Sonnet",
        description: "Fast and capable",
        effortLevels: EVERY_EFFORT,
        supportsFastMode: false,
        isDefault: false,
        disabled: false,
        version: null,
        older: false,
        resolvedModel: null,
      },
      {
        value: "haiku",
        displayName: "Haiku",
        description: "Fastest, for small tasks",
        effortLevels: [],
        supportsFastMode: false,
        isDefault: false,
        disabled: false,
        version: null,
        older: false,
        resolvedModel: null,
      },
    ]);
  });

  it("keeps Verdikt's name for an alias Claude Code lists, with the version it points to, its effort levels and fast mode", () => {
    const { models, complete } = merged(
      kept([
        listed("sonnet", {
          displayName: "Sonnet 5.5",
          description: "Claude's own words",
          effortLevels: ["low", "high"],
          supportsFastMode: true,
          resolvedModel: "claude-sonnet-5-5",
        }),
      ]),
    );

    expect(complete).toBe(true);
    expect(row(models, "sonnet")).toEqual({
      value: "sonnet",
      displayName: "Sonnet",
      description: "Fast and capable",
      effortLevels: ["low", "high"],
      supportsFastMode: true,
      isDefault: false,
      disabled: false,
      version: "5.5",
      older: false,
      resolvedModel: "claude-sonnet-5-5",
    });
  });

  it.each([
    { resolvedModel: "claude-opus-5", displayName: "Opus", version: "5" },
    {
      resolvedModel: "claude-haiku-4-5-20251001",
      displayName: "Haiku",
      version: "4.5",
    },
    { resolvedModel: null, displayName: "Opus 5.5", version: "5.5" },
    { resolvedModel: null, displayName: "Opus", version: null },
  ])(
    "reads the version $version of an alias from $resolvedModel or $displayName",
    ({ resolvedModel, displayName, version }) => {
      const { models } = merged(
        kept([listed("opus", { resolvedModel, displayName })]),
      );

      expect(row(models, "opus")?.version).toBe(version);
    },
  );

  it("bounds the levels of an alias Claude Code does not list by the version of the claude that gave the list", () => {
    const { models } = merged(kept([], { version: "2.1.72" }));

    expect(row(models, "opus")?.effortLevels).toEqual([
      "low",
      "medium",
      "high",
      "max",
    ]);
    expect(row(models, "opus")?.supportsFastMode).toBe(true);
    expect(row(models, "haiku")?.effortLevels).toEqual([]);
  });

  it("puts one row per alias first, then the other models by family and from the newest version down, the 1M form of an alias at its version", () => {
    const { models } = merged(
      kept(
        [
          listed("opus", {
            displayName: "Opus 5.5",
            resolvedModel: "claude-opus-5-5",
          }),
          listed("fable", {
            displayName: "Fable 5.2",
            resolvedModel: "claude-fable-5-2",
          }),
          listed("sonnet", {
            displayName: "Sonnet 5.5",
            resolvedModel: "claude-sonnet-5-5",
          }),
          listed("haiku", {
            displayName: "Haiku 5.5",
            resolvedModel: "claude-haiku-5-5",
          }),
          ...[
            ["claude-fable-5-1", "Fable 5.1"],
            ["claude-haiku-4-5-20251001", "Haiku 4.5"],
            ["claude-sonnet-5", "Sonnet 5"],
            ["claude-opus-5", "Opus 5"],
            ["claude-fable-5", "Fable 5"],
            ["claude-opus-4-8", "Opus 4.8"],
            ["claude-opus-4-7", "Opus 4.7"],
            ["claude-opus-4-10", "Opus 4.10"],
            ["claude-sonnet-4-6", "Sonnet 4.6"],
            ["opus[1m]", "Opus (1M context)"],
          ].map(([value, displayName]) =>
            listed(value!, {
              displayName: displayName!,
              resolvedModel: value!,
            }),
          ),
        ],
        { defaultModel: "claude-opus-5-5" },
      ),
    );

    expect(
      models.map(({ value, displayName, version, older }) => ({
        value,
        displayName,
        version,
        older,
      })),
    ).toEqual([
      { value: "fable", displayName: "Fable", version: "5.2", older: false },
      { value: "opus", displayName: "Opus", version: "5.5", older: false },
      { value: "sonnet", displayName: "Sonnet", version: "5.5", older: false },
      { value: "haiku", displayName: "Haiku", version: "5.5", older: false },
      ...[
        ["claude-fable-5-1", "Fable 5.1", "5.1"],
        ["claude-fable-5", "Fable 5", "5"],
        ["opus[1m]", "Opus (1M context)", "5.5"],
        ["claude-opus-5", "Opus 5", "5"],
        ["claude-opus-4-10", "Opus 4.10", "4.10"],
        ["claude-opus-4-8", "Opus 4.8", "4.8"],
        ["claude-opus-4-7", "Opus 4.7", "4.7"],
        ["claude-sonnet-5", "Sonnet 5", "5"],
        ["claude-sonnet-4-6", "Sonnet 4.6", "4.6"],
        ["claude-haiku-4-5-20251001", "Haiku 4.5", "4.5"],
      ].map(([value, displayName, version]) => ({
        value,
        displayName,
        version,
        older: true,
      })),
    ]);
    expect(
      models.filter((model) => model.isDefault).map((model) => model.value),
    ).toEqual(["opus"]);
  });

  it("leaves out a row that is the model an alias already points to", () => {
    const { models } = merged(
      kept([
        listed("opus", { resolvedModel: "claude-opus-5-5" }),
        listed("claude-opus-5-5", {
          displayName: "Opus 5.5",
          resolvedModel: "claude-opus-5-5",
        }),
        listed("claude-opus-4-8", { displayName: "Opus 4.8" }),
      ]),
    );

    expect(models.map((model) => model.value)).toEqual([
      "fable",
      "opus",
      "sonnet",
      "haiku",
      "claude-opus-4-8",
    ]);
  });

  it("leaves out the model an alias points to, told by its version when Claude Code names no resolved model, and marks the alias as the default", () => {
    const { models } = merged(
      kept(
        [
          listed("opus", { displayName: "Opus 5.5" }),
          listed("claude-opus-5-5", { displayName: "Opus 5.5" }),
          listed("claude-opus-5-5[1m]", { displayName: "Opus 5.5 (1M)" }),
          listed("claude-opus-4-8", { displayName: "Opus 4.8" }),
        ],
        { defaultModel: "claude-opus-5-5" },
      ),
    );

    expect(models.map((model) => model.value)).toEqual([
      "fable",
      "opus",
      "sonnet",
      "haiku",
      "claude-opus-5-5[1m]",
      "claude-opus-4-8",
    ]);
    expect(
      models.filter((model) => model.isDefault).map((model) => model.value),
    ).toEqual(["opus"]);
    expect(row(models, "opus")?.resolvedModel).toBe("claude-opus-5-5");
    const service = new ModelListService();
    const list = { models, complete: true, hooksOff: false };
    expect(service.rowOf("claude-opus-5-5", list)?.value).toBe("opus");
    expect(service.isOffered("claude-opus-5-5", list)).toBe(true);
    expect(
      merged(
        kept([listed("opus", { displayName: "Opus 5.5" })], {
          defaultModel: "claude-opus-5-5[1m]",
        }),
      )
        .models.filter((model) => model.isDefault)
        .map((model) => model.value),
    ).toEqual(["opus"]);
  });

  it("keeps apart a model of the same family when nothing tells which version its alias points to", () => {
    const { models } = merged(
      kept(
        [
          listed("opus", { displayName: "Opus" }),
          listed("claude-opus-5-5", { displayName: "Opus 5.5" }),
        ],
        { defaultModel: "claude-opus-5-5" },
      ),
    );

    expect(
      models.filter((model) => model.isDefault).map((model) => model.value),
    ).toEqual(["claude-opus-5-5"]);
  });

  it("keeps a disabled row and marks it, an alias included", () => {
    const { models } = merged(
      kept([
        listed("haiku", { disabled: true }),
        listed("claude-sonnet-4-6", {
          displayName: "Sonnet 4.6",
          disabled: true,
        }),
      ]),
    );

    expect(row(models, "haiku")?.disabled).toBe(true);
    expect(row(models, "claude-sonnet-4-6")?.disabled).toBe(true);
  });

  it.each([
    { name: "by its value", defaultModel: "sonnet", marked: "sonnet" },
    {
      name: "by its value without [1m]",
      defaultModel: "claude-opus-4-8[1m]",
      marked: "claude-opus-4-8",
    },
    {
      name: "by its own row before the row without [1m]",
      defaultModel: "opus[1m]",
      marked: "opus[1m]",
    },
    {
      name: "by the model its alias points to",
      defaultModel: "claude-opus-5-5",
      marked: "opus",
    },
    {
      name: "by the model its alias points to, without [1m]",
      defaultModel: "claude-opus-5-5[1m]",
      marked: "opus",
    },
  ])("marks the default row $name", ({ defaultModel, marked }) => {
    const { models } = merged(
      kept(
        [
          listed("opus", { resolvedModel: "claude-opus-5-5" }),
          listed("opus[1m]"),
          listed("claude-opus-4-8"),
        ],
        { defaultModel },
      ),
    );

    expect(
      models.filter((model) => model.isDefault).map((model) => model.value),
    ).toEqual([marked]);
  });

  it("marks no row when Claude Code names no default, or one it does not list", () => {
    expect(
      merged(kept([listed("opus")])).models.some((model) => model.isDefault),
    ).toBe(false);
    expect(
      merged(kept([listed("opus")], { defaultModel: "unknown" })).models.some(
        (model) => model.isDefault,
      ),
    ).toBe(false);
  });

  it("tells two rows of the same name apart by their values", () => {
    const { models } = merged(
      kept([
        listed("claude-opus-4-8", { displayName: "Opus", description: "Old" }),
        listed("claude-haiku-4-5", { displayName: "Haiku 4.5" }),
      ]),
    );

    expect(row(models, "opus")?.description).toBe("opus");
    expect(row(models, "claude-opus-4-8")?.description).toBe("claude-opus-4-8");
    expect(row(models, "claude-haiku-4-5")?.description).toBeNull();
  });

  it("hands out rows a caller cannot change for the next answer", () => {
    const service = new ModelListService();
    const first = service.merged(null);
    first.models[0]!.displayName = "Changed";

    expect(service.merged(null).models[0]?.displayName).toBe("Fable");
  });
});

describe("ModelListService.reaches", () => {
  it.each([
    { version: "2.1.37", level: "low", reached: false },
    { version: "2.1.38", level: "high", reached: true },
    { version: "2.1.71", level: "max", reached: false },
    { version: "2.1.111", level: "xhigh", reached: true },
    { version: "2.1.110-beta.2", level: "xhigh", reached: false },
    { version: "3.0.0", level: "xhigh", reached: true },
  ] as const)(
    "says $version reaches $level: $reached",
    ({ version, level, reached }) => {
      expect(new ModelListService().reaches(version, level)).toBe(reached);
    },
  );
});

describe("ModelListService.rowOf and isOffered", () => {
  const list = merged(
    kept([
      listed("opus", { resolvedModel: "claude-opus-5-5" }),
      listed("claude-opus-5-5", { resolvedModel: "claude-opus-5-5" }),
      listed("opus[1m]", { displayName: "Opus (1M context)" }),
      listed("claude-sonnet-4-6", { displayName: "Sonnet 4.6" }),
      listed("claude-haiku-4-5", { displayName: "Haiku 4.5", disabled: true }),
    ]),
  );
  const service = new ModelListService();

  it.each([
    { name: "by its value", model: "sonnet", found: "sonnet" },
    { name: "by its own [1m] row", model: "opus[1m]", found: "opus[1m]" },
    {
      name: "without [1m] when it has no row of its own",
      model: "claude-sonnet-4-6[1m]",
      found: "claude-sonnet-4-6",
    },
    {
      name: "by the model an alias points to",
      model: "claude-opus-5-5",
      found: "opus",
    },
    { name: "nowhere when unknown", model: "claude-opus-4-1", found: null },
  ])("finds the row of a model $name", ({ model, found }) => {
    expect(service.rowOf(model, list)?.value ?? null).toBe(found);
  });

  it.each([
    { model: "opus", offered: true },
    { model: "claude-opus-5-5", offered: true },
    { model: "claude-sonnet-4-6[1m]", offered: true },
    { model: "claude-haiku-4-5", offered: false },
    { model: "claude-haiku-4-5[1m]", offered: false },
    { model: "claude-opus-4-1", offered: false },
  ])("says $model is offered: $offered", ({ model, offered }) => {
    expect(service.isOffered(model, list)).toBe(offered);
  });

  it.each(["opus", "claude-opus-4-1", "claude-haiku-4-5[1m]"])(
    "refuses nothing while Claude Code gave no list, %s included",
    (model) => {
      expect(service.isOffered(model, merged(null))).toBe(true);
    },
  );
});

describe("ModelListService.effortUsed", () => {
  it.each([
    { wanted: "high", levels: EVERY_EFFORT, used: "high" },
    { wanted: "max", levels: ["low", "medium", "high"], used: "high" },
    { wanted: "xhigh", levels: ["low", "high", "max"], used: "high" },
    { wanted: "low", levels: ["medium", "high"], used: "medium" },
    { wanted: "high", levels: [], used: null },
  ] as const)(
    "uses $used for $wanted among $levels",
    ({ wanted, levels, used }) => {
      expect(new ModelListService().effortUsed(wanted, levels)).toBe(used);
    },
  );
});
