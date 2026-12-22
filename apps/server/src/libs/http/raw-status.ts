import { connect } from "node:net";

export interface RawRequestParams {
  port: number;
  head: string[];
  waitMs: number;
}

export function rawStatus({
  port,
  head,
  waitMs,
}: RawRequestParams): Promise<number> {
  return new Promise((resolve, reject) => {
    let answer = "";
    const socket = connect(port, "127.0.0.1", () => {
      socket.write([...head, "", ""].join("\r\n"));
    });
    socket.setTimeout(waitMs, () => {
      socket.destroy(new Error("the server never answered"));
    });
    socket.on("data", (received: Buffer) => {
      answer += received.toString("latin1");
      const found = /^HTTP\/1\.1 (\d{3})/u.exec(answer)?.[1];
      if (found !== undefined) {
        resolve(Number(found));
        socket.destroy();
      }
    });
    socket.on("error", reject);
    socket.on("close", () => {
      reject(new Error("the server closed the socket without answering"));
    });
  });
}
