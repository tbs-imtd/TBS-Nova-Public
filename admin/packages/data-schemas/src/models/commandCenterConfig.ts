import type { Model } from 'mongoose';
import type { ICommandCenterConfig } from '~/schema/commandCenterConfig';
import { commandCenterConfigSchema } from '~/schema/commandCenterConfig';

export function createCommandCenterConfigModel(
  mongoose: typeof import('mongoose'),
): Model<ICommandCenterConfig> {
  return (
    mongoose.models.CommandCenterConfig ||
    mongoose.model<ICommandCenterConfig>('CommandCenterConfig', commandCenterConfigSchema)
  );
}
