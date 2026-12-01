import { Types } from 'mongoose';
import type { TAdminEmailAudience, TAdminEmailRecipientCountQuery } from 'librechat-data-provider';
import type { IUser, IAdminEmailAudience } from '@librechat/data-schemas';
import type { FilterQuery } from 'mongoose';

/** Only users with a usable address can receive an Admin email. */
const HAS_EMAIL_FILTER: FilterQuery<IUser> = { email: { $type: 'string', $ne: '' } };

/** Matches nothing; used when a stored audience is missing the field its type requires. */
const NO_MATCH_FILTER: FilterQuery<IUser> = { _id: { $in: [] } };

/** `Plus` is the schema default, so older user documents without `accountType` are Plus users. */
const DEFAULT_ACCOUNT_TYPE = 'Plus';

/** Normalizes a validated audience to its stored shape, keeping only the fields its type uses. */
export function toStoredAdminEmailAudience(
  audience: TAdminEmailAudience | TAdminEmailRecipientCountQuery,
): IAdminEmailAudience {
  switch (audience.type) {
    case 'users':
      return { type: 'users', userIds: audience.userIds.map((id) => new Types.ObjectId(id)) };
    case 'role':
      return { type: 'role', role: audience.role };
    case 'accountType':
      return { type: 'accountType', accountType: audience.accountType };
    default:
      return { type: 'all' };
  }
}

function buildAudienceFilter(audience: IAdminEmailAudience): FilterQuery<IUser> | null {
  switch (audience.type) {
    case 'users':
      return audience.userIds?.length ? { _id: { $in: audience.userIds } } : NO_MATCH_FILTER;
    case 'role':
      return audience.role ? { role: audience.role } : NO_MATCH_FILTER;
    case 'accountType':
      if (!audience.accountType) {
        return NO_MATCH_FILTER;
      }
      if (audience.accountType !== DEFAULT_ACCOUNT_TYPE) {
        return { accountType: audience.accountType };
      }
      return {
        $or: [
          { accountType: DEFAULT_ACCOUNT_TYPE },
          { accountType: { $exists: false } },
          { accountType: null },
        ],
      };
    default:
      return null;
  }
}

/**
 * Builds the single User filter shared by recipient counts, send creation and the background
 * runner, so every stage resolves exactly the same recipients.
 */
export function buildAdminEmailRecipientFilter(audience: IAdminEmailAudience): FilterQuery<IUser> {
  const audienceFilter = buildAudienceFilter(audience);
  return audienceFilter ? { $and: [audienceFilter, HAS_EMAIL_FILTER] } : HAS_EMAIL_FILTER;
}
