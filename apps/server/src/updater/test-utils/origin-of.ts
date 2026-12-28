import type { Server } from "node:http";

export function originOf(server: Server): string {
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("the server listens on no port");
  }
  return `http://127.0.0.1:${String(address.port)}`;
}
