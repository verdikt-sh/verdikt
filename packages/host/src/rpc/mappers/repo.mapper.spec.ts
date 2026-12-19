import { OpenAgentFileCommand } from "@repo/core/modules/repo/commands/open-agent-file/open-agent-file.command";
import type { OpenAgentFileResponseDto } from "@repo/core/modules/repo/commands/open-agent-file/open-agent-file.response.dto";
import { ListAgentFilesQuery } from "@repo/core/modules/repo/queries/list-agent-files/list-agent-files.query";
import type { ListAgentFilesResponseDto } from "@repo/core/modules/repo/queries/list-agent-files/list-agent-files.response.dto";
import {
  toAgentFileOpened,
  toAgentFiles,
  toListAgentFilesQuery,
  toOpenAgentFileCommand,
} from "@repo/host/rpc/mappers/repo.mapper";
import type { AgentFileOpened, AgentFiles } from "@repo/sdk/repo";
import { expect, expectTypeOf, it } from "vitest";

const REPO_ID = "0190a3c2-7b1e-7c00-8000-000000000001";

it("asks for the agent files of a repo by its id, and answers each with its path and lines", () => {
  expectTypeOf<AgentFiles>().toEqualTypeOf<ListAgentFilesResponseDto>();
  expect(toListAgentFilesQuery({ repoId: REPO_ID })).toEqual(
    new ListAgentFilesQuery({ repoId: REPO_ID }),
  );
  expect(toAgentFiles({ files: [{ path: "AGENTS.md", lines: 42 }] })).toEqual({
    files: [{ path: "AGENTS.md", lines: 42 }],
  });
});

it("opens an agent file of a repo by its path, and answers the editor that opened it", () => {
  expectTypeOf<AgentFileOpened>().toEqualTypeOf<OpenAgentFileResponseDto>();
  expect(
    toOpenAgentFileCommand({ repoId: REPO_ID, path: "CLAUDE.md" }),
  ).toEqual(new OpenAgentFileCommand({ repoId: REPO_ID, path: "CLAUDE.md" }));
  expect(toAgentFileOpened({ name: "Zed", shown: "Zed CLAUDE.md" })).toEqual({
    name: "Zed",
    shown: "Zed CLAUDE.md",
  });
});
