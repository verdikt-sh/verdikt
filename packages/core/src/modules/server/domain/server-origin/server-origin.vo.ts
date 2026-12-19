import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import { isReachedSafely } from "@repo/core/libs/url/safe-origin";
import { ServerAddressInvalidException } from "@repo/core/modules/server/domain/server/server.exceptions";

export interface ServerOriginProps {
  origin: string;
  host: string;
}

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//iu;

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
    if (!isReachedSafely(url)) {
      throw new ServerAddressInvalidException(
        "A server is reached over https, or over http on this device only",
      );
    }
    return new ServerOriginVO({ origin: url.origin, host: url.host });
  }

  protected validate(_props: ServerOriginProps): void {}
}
