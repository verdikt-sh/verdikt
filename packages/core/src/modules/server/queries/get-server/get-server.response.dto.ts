import type { ServerRole } from "@repo/core/modules/server/domain/server/server.catalog";
import type {
  ServerIncompatibility,
  ServerLink,
} from "@repo/core/modules/server/domain/server/server.types";

export interface ServerConnectionDto {
  orgId: string;
  organisation: { name: string };
  server: { origin: string; host: string };
  account: { email: string; role: ServerRole; name: string | null };
  link: ServerLink;
  incompatibility: ServerIncompatibility | null;
  copiesConversations: boolean | null;
  deletesConversations: boolean | null;
  membersReadInsights: boolean | null;
}

export interface GetServerResponseDto {
  connections: ServerConnectionDto[];
  shown: string | null;
}
