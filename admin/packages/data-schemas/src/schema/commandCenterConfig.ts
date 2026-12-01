import { Schema } from 'mongoose';
import type { Types } from 'mongoose';
import type { CommandCenterSettings } from 'librechat-data-provider';

export interface ICommandCenterConfig extends CommandCenterSettings {
  singletonKey: string;
  updatedBy?: Types.ObjectId;
}

/** Instance-wide administration setting, shared by Nova and Admin across all tenants. */
export const commandCenterConfigSchema = new Schema<ICommandCenterConfig>(
  {
    singletonKey: { type: String, required: true, unique: true, default: 'default' },
    enabled: { type: Boolean, required: true, default: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
