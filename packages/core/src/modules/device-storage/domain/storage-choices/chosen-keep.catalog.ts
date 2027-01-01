import { deviceStorageChoicesSchema } from "@repo/core/modules/preference/domain/preference/device-storage-choices.catalog";

export const chosenKeepSchema =
  deviceStorageChoicesSchema.shape.defaults.shape.keep;
