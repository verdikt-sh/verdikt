import { McpCatalogDomainService } from "@repo/core/modules/mcp-server/domain/services/mcp-catalog/mcp-catalog.domain-service";
import { describe, expect, it } from "vitest";

const catalog = new McpCatalogDomainService();

describe("McpCatalogDomainService", () => {
  it("lets the later declarations win a name and keeps every problem", () => {
    const merged = catalog.merged([
      {
        servers: [
          {
            kind: "remote",
            name: "linear",
            origin: "organisation",
            url: "https://a",
          },
          {
            kind: "remote",
            name: "sentry",
            origin: "organisation",
            url: "https://s",
          },
        ],
        problem: "mcp.yaml: The YAML is not valid.",
      },
      {
        servers: [
          {
            kind: "remote",
            name: "linear",
            origin: "project",
            url: "https://b",
          },
        ],
        problem: null,
      },
    ]);

    expect(merged).toStrictEqual({
      servers: [
        { kind: "remote", name: "linear", origin: "project", url: "https://b" },
        {
          kind: "remote",
          name: "sentry",
          origin: "organisation",
          url: "https://s",
        },
      ],
      problem: "mcp.yaml: The YAML is not valid.",
    });
  });
});
