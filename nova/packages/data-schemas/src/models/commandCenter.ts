import type { Model } from 'mongoose';
import type {
  ICommandCenterAction,
  ICommandCenterCredential,
  ICommandCenterJob,
  ICommandCenterPreference,
  ICommandCenterSchedulerLease,
  ICommandCenterSnapshot,
} from '~/types/commandCenter';
import {
  commandCenterActionSchema,
  commandCenterCredentialSchema,
  commandCenterJobSchema,
  commandCenterPreferenceSchema,
  commandCenterSchedulerLeaseSchema,
  commandCenterSnapshotSchema,
} from '~/schema/commandCenter';

export function createCommandCenterModels(mongoose: typeof import('mongoose')): {
  CommandCenterCredential: Model<ICommandCenterCredential>;
  CommandCenterPreference: Model<ICommandCenterPreference>;
  CommandCenterSnapshot: Model<ICommandCenterSnapshot>;
  CommandCenterAction: Model<ICommandCenterAction>;
  CommandCenterJob: Model<ICommandCenterJob>;
  CommandCenterSchedulerLease: Model<ICommandCenterSchedulerLease>;
} {
  return {
    CommandCenterCredential:
      mongoose.models.CommandCenterCredential ||
      mongoose.model<ICommandCenterCredential>(
        'CommandCenterCredential',
        commandCenterCredentialSchema,
      ),
    CommandCenterPreference:
      mongoose.models.CommandCenterPreference ||
      mongoose.model<ICommandCenterPreference>(
        'CommandCenterPreference',
        commandCenterPreferenceSchema,
      ),
    CommandCenterSnapshot:
      mongoose.models.CommandCenterSnapshot ||
      mongoose.model<ICommandCenterSnapshot>('CommandCenterSnapshot', commandCenterSnapshotSchema),
    CommandCenterAction:
      mongoose.models.CommandCenterAction ||
      mongoose.model<ICommandCenterAction>('CommandCenterAction', commandCenterActionSchema),
    CommandCenterJob:
      mongoose.models.CommandCenterJob ||
      mongoose.model<ICommandCenterJob>('CommandCenterJob', commandCenterJobSchema),
    CommandCenterSchedulerLease:
      mongoose.models.CommandCenterSchedulerLease ||
      mongoose.model<ICommandCenterSchedulerLease>(
        'CommandCenterSchedulerLease',
        commandCenterSchedulerLeaseSchema,
      ),
  };
}
