export const LOAD_SHARING_REPOSITORY = Symbol("LOAD_SHARING_REPOSITORY");

export interface DeviceLoadSharing {
  deviceId: string;
  memberId: string;
  shares: boolean;
}

export interface LoadSharingRepositoryPort {
  save(sharing: DeviceLoadSharing & { updatedAt: Date }): Promise<void>;
  all(): Promise<DeviceLoadSharing[]>;
}
