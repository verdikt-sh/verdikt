import {
  SEND_RULES_COLUMNS,
  type SendRulesTable,
} from "@repo/db/sqlite/tables/send-rules.table";
import {
  SENDING_STATE_COLUMNS,
  type SendingStateTable,
} from "@repo/db/sqlite/tables/sending-state.table";
import {
  STORAGE_MEASURE_COLUMNS,
  type StorageMeasureTable,
} from "@repo/db/sqlite/tables/storage-measure.table";
import {
  STORAGE_MOVE_PROOF_COLUMNS,
  type StorageMoveProofTable,
} from "@repo/db/sqlite/tables/storage-move-proof.table";
import {
  STORAGE_MOVE_COLUMNS,
  type StorageMoveTable,
} from "@repo/db/sqlite/tables/storage-move.table";
import {
  STORAGE_PENDING_REMOVAL_COLUMNS,
  type StoragePendingRemovalTable,
} from "@repo/db/sqlite/tables/storage-pending-removal.table";
import type { DatabaseColumns } from "@repo/db/table-columns/table-columns";

export interface DeviceStorageTables {
  send_rules: SendRulesTable;
  sending_state: SendingStateTable;
  storage_measure: StorageMeasureTable;
  storage_move: StorageMoveTable;
  storage_move_proof: StorageMoveProofTable;
  storage_pending_removal: StoragePendingRemovalTable;
}

export const DEVICE_STORAGE_COLUMNS = {
  send_rules: SEND_RULES_COLUMNS,
  sending_state: SENDING_STATE_COLUMNS,
  storage_measure: STORAGE_MEASURE_COLUMNS,
  storage_move: STORAGE_MOVE_COLUMNS,
  storage_move_proof: STORAGE_MOVE_PROOF_COLUMNS,
  storage_pending_removal: STORAGE_PENDING_REMOVAL_COLUMNS,
} as const satisfies DatabaseColumns<DeviceStorageTables>;
