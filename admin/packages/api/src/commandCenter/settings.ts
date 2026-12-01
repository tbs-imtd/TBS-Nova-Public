import { commandCenterSettingsSchema } from 'librechat-data-provider';
import type { ICommandCenterConfig } from '@librechat/data-schemas';
import type { CommandCenterSettings } from 'librechat-data-provider';
import type { Model, Types } from 'mongoose';

/** Read without a process-local cache so Admin changes apply to every Nova replica. */
export async function getCommandCenterSettings(
  model: Model<ICommandCenterConfig>,
): Promise<CommandCenterSettings> {
  const config = await model.findOne({ singletonKey: 'default' }).select('enabled').lean();
  return { enabled: config == null ? true : config.enabled === true };
}

export async function updateCommandCenterSettings(
  model: Model<ICommandCenterConfig>,
  input: CommandCenterSettings,
  updatedBy: Types.ObjectId,
): Promise<CommandCenterSettings> {
  const settings = commandCenterSettingsSchema.parse(input);
  await model.findOneAndUpdate(
    { singletonKey: 'default' },
    { $set: { ...settings, updatedBy } },
    { upsert: true, runValidators: true },
  );
  return settings;
}
