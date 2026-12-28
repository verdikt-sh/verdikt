import { suite } from "../../kit/cases.js";
import { repositoryImplementsPort as rule } from "./repository-implements-port.js";

const folder = "packages/core/src/modules/orchestration/database/session";
const portAlias =
  "@repo/core/modules/orchestration/database/session/session.repository.port";

suite(rule, {
  accepts: [
    {
      title: "A server repository implements the port of its database folder",
      file: "apps/server/src/accounts/database/member.repository.ts",
      source: `import type { MemberRepositoryPort } from "~/accounts/database/member.repository.port";
export class MemberRepository implements MemberRepositoryPort {}`,
    },
    {
      title: "A class the repository file keeps to itself is no repository",
      file: `${folder}/session.repository.ts`,
      source: `import { SessionRepositoryPort } from "./session.repository.port";
class LockedSession {}
export class SqlSessionRepository implements SessionRepositoryPort {}`,
    },
    {
      title:
        "The Prisma session store implements the port from the session folder",
      file: `${folder}/session.repository.ts`,
      source: `import { SessionRepositoryPort } from "${portAlias}";
export class PrismaSessionRepository implements SessionRepositoryPort {}`,
    },
    {
      title: "The in-memory session store used in tests implements the port",
      file: `${folder}/session.in-memory.repository.ts`,
      source: `import { SessionRepositoryPort } from "${portAlias}";
export class MemorySessionRepository implements SessionRepositoryPort {}`,
    },
    {
      title: "The session store reaches its port with a dot-slash import",
      file: `${folder}/session.repository.ts`,
      source: `import { SessionRepositoryPort } from "./session.repository.port";
export class SqlSessionRepository implements SessionRepositoryPort {}`,
    },
    {
      title: "The session store renames its port at import",
      file: `${folder}/session.repository.ts`,
      source: `import { SessionRepositoryPort as SessionStore } from "./session.repository.port";
export class SqlSessionRepository implements SessionStore {}`,
    },
    {
      title: "The session store implements its port through a namespace",
      file: `${folder}/session.repository.ts`,
      source: `import * as sessionPort from "./session.repository.port";
export class SqlSessionRepository implements sessionPort.SessionRepositoryPort {}`,
    },
    {
      title: "A session store linted from a Windows drive implements its port",
      file: "C:\\verdikt\\packages\\core\\src\\modules\\orchestration\\database\\session\\session.repository.ts",
      source: `import { SessionRepositoryPort } from "./session.repository.port";
export class SqlSessionRepository implements SessionRepositoryPort {}`,
    },
    {
      title: "An abstract session store base implements nothing",
      file: `${folder}/session.repository.ts`,
      source: `export abstract class BaseSessionRepository {
  protected opened = 0;
}`,
    },
    {
      title: "The session port file declares the contract",
      file: `${folder}/session.repository.port.ts`,
      source: `export interface SessionRepositoryPort {
  save(): Promise<void>;
}`,
    },
  ],
  rejects: [
    {
      title: "A repository exported apart from its class forgets its port",
      file: `${folder}/session.repository.ts`,
      source: "class SqlSessionRepository {}\nexport { SqlSessionRepository };",
      problems: [{ says: /SessionRepositoryPort/ }],
    },
    {
      title: "A server repository forgets its port",
      file: "apps/server/src/accounts/database/member.repository.ts",
      source: "export class MemberRepository {}",
      problems: [{ says: /MemberRepositoryPort/ }],
    },
    {
      title: "The database session store forgets its port",
      file: `${folder}/session.repository.ts`,
      source: "export class SqlSessionRepository {}",
      problems: [
        { says: /SessionRepositoryPort[\s\S]*\.\/session\.repository\.port/ },
      ],
    },
    {
      title: "The in-memory session store forgets its port",
      file: `${folder}/session.in-memory.repository.ts`,
      source: "export class InMemorySessionRepository {}",
      problems: [
        { says: /InMemorySessionRepository[\s\S]*SessionRepositoryPort/ },
      ],
    },
    {
      title: "The in-memory session store implements a port of its own",
      file: `${folder}/session.in-memory.repository.ts`,
      source: `import { SessionInMemoryRepositoryPort } from "./session.in-memory.repository.port";
export class InMemorySessionRepository implements SessionInMemoryRepositoryPort {}`,
      problems: [{ says: /SessionRepositoryPort/ }],
    },
    {
      title:
        "The session store implements a different export renamed as its port",
      file: `${folder}/session.repository.ts`,
      source: `import { SessionReaderPort as SessionRepositoryPort } from "./session.repository.port";
export class SqlSessionRepository implements SessionRepositoryPort {}`,
      problems: 1,
    },
    {
      title: "The session store takes its port from a legacy folder",
      file: `${folder}/session.repository.ts`,
      source: `import { SessionRepositoryPort } from "@repo/core/modules/orchestration/database/archive/session.repository.port";
export class SqlSessionRepository implements SessionRepositoryPort {}`,
      problems: 1,
    },
    {
      title: "The session store reaches its port one folder up",
      file: `${folder}/session.repository.ts`,
      source: `import { SessionRepositoryPort } from "../session.repository.port";
export class SqlSessionRepository implements SessionRepositoryPort {}`,
      problems: 1,
    },
    {
      title: "The session store borrows a port file from another module",
      file: `${folder}/session.repository.ts`,
      source: `import { SessionRepositoryPort } from "@repo/core/modules/agents/ports/session-store.port";
export class SqlSessionRepository implements SessionRepositoryPort {}`,
      problems: [{ says: /session\.repository\.port\.ts/ }],
    },
    {
      title: "One of two session stores forgets its port",
      file: `${folder}/session.repository.ts`,
      source: `import { SessionRepositoryPort } from "./session.repository.port";
export class SqlSessionRepository implements SessionRepositoryPort {}
export class DraftSessionRepository {}`,
      problems: [{ says: /DraftSessionRepository/ }],
    },
  ],
});
