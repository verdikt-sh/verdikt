import type { FakeServerScriptInput } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import { CONNECTED_ORGANISATION_ID } from "@repo/core/test-utils/server-testing";

export const COLLEAGUE_ID = "0193f5a0-7c1e-7a00-8000-00000000d001";

export const EMAIL = "alex@northwind.dev";

export const OTHER_EMAIL = "sam@northwind.dev";

export interface DeliveryScriptInput {
  answers?: FakeServerScriptInput["answers"] | undefined;
  features?: readonly string[] | undefined;
  sending?: FakeServerScriptInput["sending"];
}

export function answering({
  answers = "ok",
  features = [],
  sending,
}: DeliveryScriptInput): string {
  return JSON.stringify({
    answers,
    organisation: "Northwind",
    organisationId: CONNECTED_ORGANISATION_ID,
    release: "0.1.0",
    protocol: 1,
    appFloor: { protocol: 1, release: "0.1.0" },
    features,
    sending,
    accounts: [EMAIL, OTHER_EMAIL].map((email) => ({
      email,
      password: "pw",
      role: "member",
    })),
    members: [
      {
        id: COLLEAGUE_ID,
        name: "Grace",
        email: "grace@northwind.dev",
        role: "member",
        deviceCount: 1,
      },
    ],
  });
}
