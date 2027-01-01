import { RulePatternDomainService } from "@repo/core/modules/device-storage/domain/services/rule-pattern/rule-pattern.domain-service";
import { DocumentSendingService } from "@repo/core/modules/device-storage/services/document-sending/document-sending.service";
import { describe, expect, it } from "vitest";

const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";
const PATHS = ["plan.md", "notes/draft.private.md"];

interface Held {
  answer: { sends: boolean; rule: "required" | "choice" | "never" };
  never: readonly string[] | null;
}

function sending({ answer, never }: Held): DocumentSendingService {
  return new DocumentSendingService(
    {
      answer: () =>
        Promise.resolve({ ...answer, decidedBy: "rule", isFull: false }),
    },
    { neverSentTo: () => Promise.resolve(never) },
    new RulePatternDomainService(),
  );
}

const CHOICE = { sends: true, rule: "choice" } as const;
const REQUIRED = { sends: true, rule: "required" } as const;
const REFUSED = { sends: false, rule: "never" } as const;

describe("DocumentSendingService", () => {
  it.each([
    { name: "no rule", answer: CHOICE, never: [], sent: PATHS, which: "all" },
    {
      name: "a rule of the member",
      answer: CHOICE,
      never: ["*.private.md"],
      sent: ["plan.md"],
      which: "some",
    },
    {
      name: "choices it cannot read",
      answer: CHOICE,
      never: null,
      sent: [],
      which: "none",
    },
    {
      name: "an organisation that requires them",
      answer: REQUIRED,
      never: ["*.private.md"],
      sent: PATHS,
      which: "all",
    },
    {
      name: "an organisation that refuses them",
      answer: REFUSED,
      never: [],
      sent: [],
      which: "none",
    },
  ])("sends $which with $name", async ({ answer, never, sent, which }) => {
    const service = sending({ answer, never });

    await expect(service.sent({ orgId: ORG, paths: PATHS })).resolves.toEqual(
      new Set(sent),
    );
    await expect(service.which(ORG)).resolves.toBe(which);
  });
});
