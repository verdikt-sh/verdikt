import { z } from "zod";

import { CREDENTIAL_VERSION_HEADER } from "~/auth/auth.constants";
import { type SessionDevice, SessionDevices } from "~/auth/session-device";

const signingInMemberSchema = z.object({ credentialVersion: z.number().int() });

const CAPTURED_VERSION = /^\d+$/;

export interface StampedSession extends SessionDevice {
  credentialVersion: number;
}

export class SessionStamp {
  readonly #devices = new SessionDevices();

  public captured(member: unknown): Headers {
    if (member === null) {
      return new Headers({ [CREDENTIAL_VERSION_HEADER]: "" });
    }
    const parsed = signingInMemberSchema.safeParse(member);
    if (!parsed.success) {
      throw new Error("the member who signs in has no credential version");
    }
    return new Headers({
      [CREDENTIAL_VERSION_HEADER]: String(parsed.data.credentialVersion),
    });
  }

  public of(headers: Headers | null): StampedSession | null {
    const captured = headers?.get(CREDENTIAL_VERSION_HEADER) ?? "";
    if (!CAPTURED_VERSION.test(captured)) {
      return null;
    }
    return {
      ...this.#devices.fromHeaders(headers),
      credentialVersion: Number(captured),
    };
  }
}
