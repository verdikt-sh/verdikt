import { HolderDomainService } from "@repo/core/modules/server/domain/services/holder/holder.domain-service";
import { describe, expect, it } from "vitest";

const ORG = "org-northwind";

describe("HolderDomainService", () => {
  const holders = new HolderDomainService();

  describe("otherHolder", () => {
    it("finds no other Holder in an organisation nobody holds", () => {
      expect(
        holders.otherHolder({ memberId: "sam", openBy: null, recorded: [] }),
      ).toBeNull();
    });

    it("finds the member of the open session when another member signs in", () => {
      expect(
        holders.otherHolder({ memberId: "sam", openBy: "alex", recorded: [] }),
      ).toBe("alex");
    });

    it("finds the Holder the rows not leaving name when nobody has a session", () => {
      expect(
        holders.otherHolder({
          memberId: "sam",
          openBy: null,
          recorded: ["alex"],
        }),
      ).toBe("alex");
    });

    it("finds no other Holder when the member is the one of the open session", () => {
      expect(
        holders.otherHolder({
          memberId: "alex",
          openBy: "alex",
          recorded: ["alex"],
        }),
      ).toBeNull();
    });

    it("finds no other Holder when the member is a Holder of the rows alongside another Holder", () => {
      expect(
        holders.otherHolder({
          memberId: "sam",
          openBy: "alex",
          recorded: ["sam"],
        }),
      ).toBeNull();
    });

    it("names the member of the open session first when the rows name another Holder", () => {
      expect(
        holders.otherHolder({
          memberId: "sam",
          openBy: "alex",
          recorded: ["kim"],
        }),
      ).toBe("alex");
    });
  });

  describe("described", () => {
    const signingIn = { organisation: "Northwind" };

    it("names the Holder as the member directory knows them", () => {
      expect(
        holders.described({
          orgId: ORG,
          holder: "alex",
          known: { name: "Alex Martin", email: "alex@northwind.dev" },
          open: null,
          signingIn,
        }),
      ).toEqual({
        orgId: ORG,
        organisation: "Northwind",
        name: "Alex Martin",
        email: "alex@northwind.dev",
      });
    });

    it("takes the organisation's name and the email from the open session of the Holder", () => {
      expect(
        holders.described({
          orgId: ORG,
          holder: "alex",
          known: null,
          open: {
            memberId: "alex",
            organisation: "Northwind Labs",
            email: "alex@northwind.dev",
          },
          signingIn,
        }),
      ).toEqual({
        orgId: ORG,
        organisation: "Northwind Labs",
        name: null,
        email: "alex@northwind.dev",
      });
    });

    it("never lends the email of an open session to another Holder", () => {
      expect(
        holders.described({
          orgId: ORG,
          holder: "kim",
          known: { name: "Kim Lee", email: null },
          open: {
            memberId: "alex",
            organisation: "Northwind",
            email: "alex@northwind.dev",
          },
          signingIn,
        }),
      ).toEqual({
        orgId: ORG,
        organisation: "Northwind",
        name: "Kim Lee",
        email: null,
      });
    });
  });
});
