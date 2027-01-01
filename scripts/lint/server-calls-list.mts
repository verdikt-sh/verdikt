export type ServerCalls = {
  modules: Readonly<Record<string, string>>;
  waits: Readonly<Record<string, string>>;
  connections: Readonly<Record<string, string>>;
};

const MODULES = "packages/core/src/modules";

export const SERVER_CALLS: ServerCalls = {
  modules: {
    "conversation-download":
      "brings back a conversation of the member that this machine no longer holds, when asked for it",
    "conversation-upload": "sends the conversations, in the background",
    cost: "sends what the member's agents cost and brings back what the organisation may see, in the background",
    "device-storage":
      "reads in the background what an organisation requires its members to send, and lets an admin change it, which only the server knows",
    friction: "sends the frictions, in the background",
    insights:
      "shows what the server counts over every member, which no machine holds",
    load: "sends the load, in the background",
    server:
      "owns the calls, and what only the server does: signing in, members, devices, access links",
    "server-update":
      "tells an admin how the server updates itself and has it do so, which only the server knows, beside a screen that already shows",
    "skill-use": "sends the uses of skills, in the background",
    "storage-move":
      "moves what an archived task keeps to its server and brings it back when asked for it, both in the background or after their command has answered",
    sync: "carries every synced write and brings back those of others",
  },
  waits: {
    "ArchivedConversationService.download > ConversationDownloadService.download":
      "a conversation of an archived item this machine no longer holds, brought back when its page is opened (ADR-0289)",
    "ArchivedConversationService.download > StorageMoveService.bringSessionBack":
      "a conversation that moved to the server, brought back when its page is opened (ADR-0357)",
    "ArchivedConversationService.onServer > ConversationDownloadService.availabilityOf":
      "which conversations this machine no longer holds the server still has, asked beside an archived page that already shows (ADR-0291)",
    "ArchivedDocumentService.serverList > SyncService.documentsOf":
      "the documents of an archived task this machine kept no copy of, listed from the server the archive sent them to",
    "ArchivedDocumentService.serverBytes > SyncService.readDocument":
      "a document of an archived task, read from the server when this machine kept no copy",
    "CleanerService.membersOf > ServerService.namesToHide":
      "a problem report must hide the members' names, so it asks the server for them when this machine holds none",
    "RestoreRunService.putBackDocuments > SyncService.putBackDocuments":
      "a restore puts back the documents only the server still has (ADR-0102), after its command has answered (ADR-0091)",
    "MovedDocumentsService.bringBack > StorageMoveService.bringDocumentsBack":
      "a restore brings back the documents that moved to the server (ADR-0357), after its command has answered (ADR-0091)",
    "RestoreRunService.resume > SessionService.bringConversationBack":
      "a restore resumes a conversation only the server still has (ADR-0292), after its command has answered (ADR-0091)",
    "ServerMemberDocumentSourceService.fetch > ServerService.readDocument":
      "the document of another member, read from the server when this machine holds no copy (ADR-0111)",
  },
  connections: {
    [`${MODULES}/load/adapters/container/docker-engine-container.adapter.ts`]:
      "reads Docker through its socket on this machine",
    [`${MODULES}/mcp-server/adapters/mcp-authorization/sdk-mcp-authorization.adapter.ts`]:
      "signs in to the MCP servers of a flow",
    [`${MODULES}/mcp-server/adapters/mcp-gateway/node-http-mcp-gateway.adapter.ts`]:
      "serves a flow step on this machine and relays it to its MCP servers",
    [`${MODULES}/mcp-server/adapters/mcp-redirect/node-http-mcp-redirect.adapter.ts`]:
      "receives on this machine the end of a sign-in to an MCP server",
    [`${MODULES}/mcp-server/mcp-server.module.ts`]:
      "hands fetch to the adapter that signs in to MCP servers",
    [`${MODULES}/process/adapters/watchdog/node-watchdog.adapter.ts`]:
      "talks to the watchdog process through a pipe",
    [`${MODULES}/release/adapters/release/github-release.adapter.ts`]:
      "asks GitHub for the latest release",
    [`${MODULES}/server/adapters/server-api/server-http.client.ts`]:
      "the calls of the server module",
    [`${MODULES}/server/adapters/server-api/ws-poke.client.ts`]:
      "the socket the server pokes the sync through",
    [`${MODULES}/session/adapters/hook-receiver/node-http-hook-receiver.adapter.ts`]:
      "receives on this machine what the agents report",
    "packages/host/src/transport/command-socket.ts":
      "serves the verdikt command of this machine's user through a socket file",
  },
};
