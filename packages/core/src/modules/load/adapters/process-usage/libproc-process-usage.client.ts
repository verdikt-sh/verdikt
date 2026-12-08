import type { ProcessUsage } from "@repo/core/modules/load/adapters/process-usage/process-usage.port";

type Native = (...args: unknown[]) => number;

interface Bindings {
  procPidRusage: Native;
  procPidInfo: Native;
}

const SYSTEM_LIBRARY = "/usr/lib/libSystem.B.dylib";
const RUSAGE_INFO_V4 = 4;
const RUSAGE_INFO_SIZE = 512;
const RUSAGE_USER_TIME = 16;
const RUSAGE_SYSTEM_TIME = 24;
const RUSAGE_PHYS_FOOTPRINT = 72;

const PROC_PIDVNODEPATHINFO = 9;
const VNODE_PATH_INFO_SIZE = 2352;
const CWD_PATH_OFFSET = 152;
const MAX_PATH = 1024;
const NUL = 0;

export class LibprocProcessUsageClient {
  private bindings: Bindings | null = null;
  private ticksToNs = 1;
  private readonly rusage = Buffer.alloc(RUSAGE_INFO_SIZE);
  private readonly vnodeInfo = Buffer.alloc(VNODE_PATH_INFO_SIZE);

  public async load(): Promise<void> {
    const koffi = await import("koffi");
    const library = koffi.load(SYSTEM_LIBRARY);
    const timebase = Buffer.alloc(8);
    const machTimebaseInfo: Native = library.func(
      "int mach_timebase_info(void *info)",
    );
    if (machTimebaseInfo(timebase) !== 0 || timebase.readUInt32LE(4) === 0) {
      throw new Error("mach_timebase_info gave no timebase");
    }
    this.ticksToNs = timebase.readUInt32LE(0) / timebase.readUInt32LE(4);
    this.bindings = {
      procPidRusage: library.func(
        "int proc_pid_rusage(int pid, int flavor, void *buffer)",
      ),
      procPidInfo: library.func(
        "int proc_pidinfo(int pid, int flavor, uint64_t arg, void *buffer, int buffersize)",
      ),
    };
  }

  public read(pids: readonly number[]): ProcessUsage[] {
    return pids.flatMap((pid) => {
      const usage = this.readOne(pid);
      return usage === null ? [] : [usage];
    });
  }

  public cwd(pid: number): string | null {
    const size = this.require().procPidInfo(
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

  public container(): null {
    return null;
  }

  private readOne(pid: number): ProcessUsage | null {
    if (this.require().procPidRusage(pid, RUSAGE_INFO_V4, this.rusage) !== 0) {
      return null;
    }
    const ticks =
      this.rusage.readBigUInt64LE(RUSAGE_USER_TIME) +
      this.rusage.readBigUInt64LE(RUSAGE_SYSTEM_TIME);
    return {
      pid,
      cpuNs: Math.round(Number(ticks) * this.ticksToNs),
      memoryBytes: Number(this.rusage.readBigUInt64LE(RUSAGE_PHYS_FOOTPRINT)),
    };
  }

  private require(): Bindings {
    if (this.bindings === null) {
      throw new Error("libproc is not loaded");
    }
    return this.bindings;
  }
}
