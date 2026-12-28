import type { HostPlatform } from "@repo/core/modules/config/config.config";

type GetSocketOption = (
  fd: number,
  level: number,
  name: number,
  value: Buffer,
  length: Buffer,
) => number;

interface PeerOption {
  readonly library: string;
  readonly level: number;
  readonly name: number;
  readonly bytes: number;
}

const INT_BYTES = 4;
const UCRED_BYTES = 12;

const PEER_OPTIONS: Record<HostPlatform, PeerOption> = {
  darwin: {
    library: "/usr/lib/libSystem.B.dylib",
    level: 0,
    name: 2,
    bytes: INT_BYTES,
  },
  linux: { library: "libc.so.6", level: 1, name: 17, bytes: UCRED_BYTES },
};

export class SocketPeerClient {
  private readonly option: PeerOption;
  private loading: Promise<GetSocketOption> | null = null;

  public constructor(platform: HostPlatform) {
    this.option = PEER_OPTIONS[platform];
  }

  public async read(fd: number): Promise<number | null> {
    this.loading ??= this.load();
    const getSocketOption = await this.loading;
    const { level, name, bytes } = this.option;
    const value = Buffer.alloc(bytes);
    const length = Buffer.alloc(INT_BYTES);
    length.writeUInt32LE(bytes);
    if (getSocketOption(fd, level, name, value, length) !== 0) {
      return null;
    }
    const pid = value.readInt32LE(0);
    return pid > 0 ? pid : null;
  }

  private async load(): Promise<GetSocketOption> {
    const koffi = await import("koffi");
    return koffi
      .load(this.option.library)
      .func(
        "int getsockopt(int fd, int level, int name, void *value, void *length)",
      );
  }
}
