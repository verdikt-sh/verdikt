import { ServerRoomService } from "@repo/core/modules/conversation-upload/services/server-room/server-room.service";
import { describe, expect, it } from "vitest";

const LOGGING = { child: () => ({ warn: () => {} }) };

function room(isTaken: boolean): ServerRoomService {
  return new ServerRoomService(
    { takes: () => Promise.resolve(isTaken) } as never,
    LOGGING as never,
  );
}

describe("the room a server has left", () => {
  it("stops one kind of one organization until its server is checked again", async () => {
    const server = room(true);

    server.ranOut("acme", "side");

    await expect(server.takes("acme", "side")).resolves.toBe(false);
    await expect(server.takes("acme", "conversations")).resolves.toBe(true);
    await expect(server.takes("other", "side")).resolves.toBe(true);

    server.checked("acme");

    await expect(server.takes("acme", "side")).resolves.toBe(true);
  });

  it("follows what the organization refuses", async () => {
    await expect(room(false).takes("acme", "side")).resolves.toBe(false);
  });
});
