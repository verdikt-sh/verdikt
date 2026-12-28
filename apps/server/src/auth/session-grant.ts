import { SESSION_LIFETIME_SECONDS } from "~/auth/auth.constants";
import type { SessionDevice } from "~/auth/session-device";

export interface SessionGrantProps {
  id: string;
  token: string;
  at: Date;
  device: SessionDevice;
}

export class SessionGrant {
  public constructor(private readonly props: SessionGrantProps) {}

  public get id(): string {
    return this.props.id;
  }

  public get at(): Date {
    return this.props.at;
  }

  public get device(): SessionDevice {
    return this.props.device;
  }

  public get token(): string {
    return this.props.token;
  }

  public get expiresAt(): Date {
    return new Date(this.props.at.getTime() + SESSION_LIFETIME_SECONDS * 1000);
  }
}
