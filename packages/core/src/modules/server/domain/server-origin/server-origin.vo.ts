import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import { ServerAddressInvalidException } from "@repo/core/modules/server/domain/server/server.exceptions";

export interface ServerOriginProps {
  origin: string;
  host: string;
}

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//iu;

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

export class ServerOriginVO extends ValueObject<ServerOriginProps> {
  public get origin(): string {
    return this.props.origin;
  }

  public get host(): string {
    return this.props.host;
  }

  public static parse(address: string): ServerOriginVO {
    const typed = address.trim();
    if (typed === "") {
      throw new ServerAddressInvalidException("No server address was given");
    }
    const url = URL.parse(SCHEME.test(typed) ? typed : `https://${typed}`);
    if (url === null || url.hostname === "") {
      throw new ServerAddressInvalidException(
        "The server address is not a URL",
      );
    }
    const secure = url.protocol === "https:";
    const local = url.protocol === "http:" && LOCAL_HOSTNAMES.has(url.hostname);
    if (!secure && !local) {
      throw new ServerAddressInvalidException(
        "A server is reached over https, or over http on this device only",
      );
    }
    return new ServerOriginVO({ origin: url.origin, host: url.host });
  }

  protected validate(_props: ServerOriginProps): void {}
}
