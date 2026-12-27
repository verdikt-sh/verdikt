import type { TestingModule } from "@nestjs/testing";
import { ENV_FILE_PORT } from "@repo/core/modules/flow-secret/adapters/env-file/env-file.port";
import type { InMemoryEnvFileAdapter } from "@repo/core/modules/flow-secret/adapters/env-file/in-memory-env-file.adapter";

export function envFileOf(module: TestingModule): InMemoryEnvFileAdapter {
  return module.get<symbol, InMemoryEnvFileAdapter>(ENV_FILE_PORT, {
    strict: false,
  });
}
