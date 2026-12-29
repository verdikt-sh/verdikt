import type { PtyProcessToHost } from "@repo/core/modules/pty/adapters/pty-runtime/pty-process.schema";
import type {
  PtyExitFrame,
  SpawnedPty,
  TerminalPort,
} from "@repo/core/modules/pty/adapters/pty-runtime/pty-runtime.port";
import type { PtyScreen } from "@repo/core/modules/pty/adapters/pty-screen/pty-screen.port";
import type { Pty } from "@repo/core/modules/pty/adapters/pty/pty.port";
import type { GuardedPty } from "@repo/core/modules/pty/services/pty-runner/pty-guarded.service";
import type { PtyLastScreen } from "@repo/core/modules/pty/services/pty-runner/pty-last-screen.service";
import type { PtySnapshot } from "@repo/core/modules/pty/services/pty-runner/pty-snapshot.service";
import type { PtyTypist } from "@repo/core/modules/pty/services/pty-runner/pty-typing.service";

export interface PageOutput {
  terminalId: string;
  onPortClosed: () => void;
  onReleased: () => void;
  refused: number;
  port: TerminalPort | null;
  pty: Pty;
  guarded: GuardedPty;
  typist: PtyTypist;
  screen: PtyScreen;
  exit: PtyExitFrame | null;
  portOpen: boolean;
  disposed: boolean;
  released: boolean;
  unparsed: number;
  tail: string;
  snapshot: PtySnapshot;
  last: PtyLastScreen | null;
  frozen: boolean;
  wasStopped: boolean;
}

export interface ServedPty {
  spawned: SpawnedPty;
  attach(terminalPort: TerminalPort, attachId: string): void;
}

export interface ServedChannel {
  running: Map<string, ServedPty>;
  reply: (message: PtyProcessToHost) => void;
}
