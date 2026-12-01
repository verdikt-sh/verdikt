import type { ProcessRow } from "@repo/core/libs/process/process-tree";
import type { ProcessDetails } from "@repo/core/modules/process/adapters/process/process.port";

type Native = (...args: unknown[]) => number;

interface Bindings {
  sysctl: Native;
  procPidInfo: Native;
  errno: () => number;
}

const SYSTEM_LIBRARY = "/usr/lib/libSystem.B.dylib";
const CTL_KERN = 1;
const KERN_PROC = 14;
const KERN_PROC_ALL = 0;
const KERN_PROCARGS2 = 49;
const ENOMEM = 12;

const KINFO_SIZE = 648;
const KINFO_START_SECONDS = 0;
const KINFO_STATUS = 36;
const KINFO_PID = 40;
const KINFO_PPID = 560;
const KINFO_PGID = 564;
const STATUS_ZOMBIE = 5;

const PROC_PIDVNODEPATHINFO = 9;
const VNODE_PATH_INFO_SIZE = 2352;
const CWD_PATH_OFFSET = 152;
const MAX_PATH = 1024;

const INITIAL_ROWS = 2048;
const ARGS_BUFFER_BYTES = 1024 * 1024;
const NUL = 0;
const INT_BYTES = 4;
const COMMAND_MAX_CHARS = 200;

export class SysctlProcessTableClient {
  private bindings: Bindings | null = null;
  private table = Buffer.allocUnsafeSlow(KINFO_SIZE * INITIAL_ROWS);
  private readonly length = Buffer.alloc(8);
  private readonly args = Buffer.allocUnsafeSlow(ARGS_BUFFER_BYTES);
  private readonly vnodeInfo = Buffer.allocUnsafeSlow(VNODE_PATH_INFO_SIZE);

  public async load(): Promise<void> {
    const koffi = await import("koffi");
    const library = koffi.load(SYSTEM_LIBRARY);
    this.bindings = {
      sysctl: library.func(
        "int sysctl(void *name, unsigned int namelen, void *oldp, void *oldlenp, void *newp, size_t newlen)",
      ),
      procPidInfo: library.func(
        "int proc_pidinfo(int pid, int flavor, uint64_t arg, void *buffer, int buffersize)",
      ),
      errno: () => koffi.errno(),
    };
    this.selfTest();
  }

  public read(): ProcessRow[] {
    const { sysctl, errno } = this.require();
    const mib = Buffer.from(
      new Int32Array([CTL_KERN, KERN_PROC, KERN_PROC_ALL]).buffer,
    );
    for (;;) {
      this.length.writeBigUInt64LE(BigInt(this.table.length));
      if (sysctl(mib, 3, this.table, this.length, null, 0) === 0) {
        return this.parseTable(Number(this.length.readBigUInt64LE()));
      }
      const code = errno();
      if (code !== ENOMEM) {
        throw new Error(`sysctl failed with errno ${code}`);
      }
      this.table = Buffer.allocUnsafeSlow(this.table.length * 2);
    }
  }

  public inspect(pid: number, markerName: string): ProcessDetails {
    const { command, marker } = this.readArguments(pid, markerName);
    return { command, marker, cwd: this.readCwd(pid) };
  }

  private selfTest(): void {
    const rows = this.read();
    const self = rows.find((row) => row.pid === process.pid);
    if (self?.ppid !== process.ppid) {
      throw new Error("sysctl self-test failed: own pid or parent not found");
    }
    const startedAt = self.startedAtSeconds * 1000;
    const earliest = performance.timeOrigin - 60_000;
    if (startedAt < earliest || startedAt > Date.now()) {
      throw new Error("sysctl self-test failed: own start time is wrong");
    }
  }

  private parseTable(byteLength: number): ProcessRow[] {
    if (byteLength % KINFO_SIZE !== 0) {
      throw new Error(`sysctl returned ${byteLength} bytes, not whole rows`);
    }
    const rows: ProcessRow[] = [];
    for (let at = 0; at < byteLength; at += KINFO_SIZE) {
      rows.push({
        pid: this.table.readInt32LE(at + KINFO_PID),
        ppid: this.table.readInt32LE(at + KINFO_PPID),
        pgid: this.table.readInt32LE(at + KINFO_PGID),
        startedAtSeconds: this.table.readUInt32LE(at + KINFO_START_SECONDS),
        isZombie: this.table[at + KINFO_STATUS] === STATUS_ZOMBIE,
      });
    }
    return rows;
  }

  private readArguments(
    pid: number,
    markerName: string,
  ): { command: string | null; marker: string | null } {
    const { sysctl } = this.require();
    const mib = Buffer.from(
      new Int32Array([CTL_KERN, KERN_PROCARGS2, pid]).buffer,
    );
    this.length.writeBigUInt64LE(BigInt(this.args.length));
    if (sysctl(mib, 3, this.args, this.length, null, 0) !== 0) {
      return { command: null, marker: null };
    }
    return readProcArgs(
      this.args.subarray(0, Number(this.length.readBigUInt64LE())),
      markerName,
    );
  }

  private readCwd(pid: number): string | null {
    const { procPidInfo } = this.require();
    const size = procPidInfo(
      pid,
      PROC_PIDVNODEPATHINFO,
      0,
      this.vnodeInfo,
      VNODE_PATH_INFO_SIZE,
    );
    if (size !== VNODE_PATH_INFO_SIZE) {
      return null;
    }
    const raw = this.vnodeInfo.subarray(
      CWD_PATH_OFFSET,
      CWD_PATH_OFFSET + MAX_PATH,
    );
    const end = raw.indexOf(NUL);
    const path = raw.toString("utf8", 0, end === -1 ? MAX_PATH : end);
    return path === "" ? null : path;
  }

  private require(): Bindings {
    if (this.bindings === null) {
      throw new Error("the sysctl process table is not loaded");
    }
    return this.bindings;
  }
}

function readProcArgs(
  raw: Buffer,
  markerName: string,
): { command: string | null; marker: string | null } {
  if (raw.length < INT_BYTES) {
    return { command: null, marker: null };
  }
  const argc = raw.readInt32LE(0);
  let at = raw.indexOf(NUL, INT_BYTES);
  if (at === -1) {
    return { command: null, marker: null };
  }
  while (at < raw.length && raw[at] === NUL) {
    at += 1;
  }
  const args: string[] = [];
  while (args.length < argc && at < raw.length) {
    const end = raw.indexOf(NUL, at);
    if (end === -1) {
      break;
    }
    args.push(raw.toString("utf8", at, end));
    at = end + 1;
  }
  const environment: string[] = [];
  while (at < raw.length) {
    const end = raw.indexOf(NUL, at);
    if (end === -1 || end === at) {
      break;
    }
    environment.push(raw.toString("utf8", at, end));
    at = end + 1;
  }
  const prefix = `${markerName}=`;
  const entry = environment.find((value) => value.startsWith(prefix));
  return {
    command: args.join(" ").slice(0, COMMAND_MAX_CHARS),
    marker: entry === undefined ? null : entry.slice(prefix.length),
  };
}
