import type { Label } from "@repo/sdk/label";
import { describe, expect, it } from "vitest";

import {
  firstToSet,
  labelOptions,
  openingOrder,
} from "~/features/labels/lib/label-options";
import type { TakenKey } from "~/lib/new-task-labels";

const ACME: Label = { key: "client", value: "acme" };
const NOVA: Label = { key: "client", value: "nova" };
const URGENT: Label = { key: "urgent", value: null };

const USED = [
  { label: ACME, tasks: 14 },
  { label: NOVA, tasks: 3 },
  { label: URGENT, tasks: 1 },
];

function offered(
  typed: string,
  {
    chosen = [],
    used = USED,
    taken = [],
  }: { chosen?: Label[]; used?: typeof USED; taken?: TakenKey[] } = {},
) {
  const { options, left, refusal } = labelOptions({
    typed,
    used,
    chosen,
    taken,
    order: openingOrder(chosen, used),
  });
  return { options, left, refusal };
}

describe("labelOptions", () => {
  it("finds a label by its key, its value, or both", () => {
    expect(offered("ac").options[0]?.label).toEqual(ACME);
    expect(offered("client=n").options[0]?.label).toEqual(NOVA);
    expect(offered("urg").options[0]?.label).toEqual(URGENT);
  });

  it("creates on the fly the value nobody used yet", () => {
    expect(offered("client=zeta").options).toMatchObject([
      { isNew: true, label: { key: "client", value: "zeta" } },
    ]);
  });

  it("reads a space as the equals sign once the key is known", () => {
    expect(offered("client zeta").options.at(-1)).toMatchObject({
      isNew: true,
      label: { key: "client", value: "zeta" },
    });
  });

  it("says what a value replaces on the task", () => {
    expect(offered("nova", { chosen: [ACME] }).options[0]?.note).toBe(
      "replaces acme",
    );
  });

  it("lists what the task has last once something is typed, so ↵ adds", () => {
    const { options } = offered("client=", { chosen: [ACME] });

    expect(options.map(({ label }) => label.value)).toEqual(["nova", "acme"]);
  });

  it("opens on what the task lacks, then on what would replace, then on what it has", () => {
    const { options } = offered("", { chosen: [ACME] });

    expect(options.map(({ label }) => label)).toEqual([URGENT, NOVA, ACME]);
  });

  it("never puts ↵ on a replacement nobody typed", () => {
    const { options } = offered("", { chosen: [ACME, URGENT] });

    expect(options[0]).toMatchObject({ label: NOVA, replaces: true });
    expect(firstToSet(options, "")).not.toBe(options[0]?.id);
    expect(firstToSet(options, "nov")).toBe(options[0]?.id);
  });

  it.each(["client:nova", "client: nova", "client : nova", "client = nova"])(
    "reads %s as a name and its value",
    (typed) => {
      expect(offered(typed).options[0]?.label).toEqual(NOVA);
    },
  );

  it("creates a value typed after a colon", () => {
    expect(offered("client: zeta").options).toMatchObject([
      { isNew: true, label: { key: "client", value: "zeta" } },
    ]);
  });

  it("finds a key of several words however it is typed", () => {
    const used = [{ label: { key: "cost-center", value: "42" }, tasks: 2 }];

    expect(offered("cost center=42", { used }).options).toMatchObject([
      { isNew: false, label: { key: "cost-center", value: "42" } },
    ]);
    expect(offered("cost center: 42", { used }).options).toHaveLength(1);
  });

  it("finds a value whatever its accents and its case, and keeps its spelling", () => {
    const used = [{ label: { key: "client", value: "Crédit" }, tasks: 2 }];

    expect(offered("credit", { used }).options[0]?.label.value).toBe("Crédit");
    expect(offered("client=CRÉDIT", { used }).options).toMatchObject([
      { isNew: false, label: { value: "Crédit" } },
    ]);
  });

  it("says why nothing can be created from what is typed", () => {
    expect(offered("9 lives")).toMatchObject({
      options: [],
      refusal: "A key starts with a letter.",
    });
    expect(offered("budget=").refusal).toBe(
      "Type a value, or keep only the name.",
    );
  });

  it("shows fifty at most and says how many it leaves out", () => {
    const used = Array.from({ length: 63 }, (_, index) => ({
      label: { key: "ticket", value: String(index) },
      tasks: 1,
    }));

    expect(offered("", { used }).options).toHaveLength(50);
    expect(offered("", { used }).left).toBe(13);
  });

  it("offers no key the flow already sets, and says why", () => {
    expect(
      offered("", { taken: [{ key: "client", field: null }] }).options,
    ).toHaveLength(1);
    expect(
      offered("client=orbit", { taken: [{ key: "client", field: "Client" }] })
        .refusal,
    ).toBe("The flow already sets client. Change it in the Client field.");
  });
});
