import type { Document, Types } from 'mongoose';

export type AgentCategory = {
  /** Unique identifier for the category (e.g., 'general', 'hr', 'finance') */
  value: string;
  /** Display label for the category */
  label: string;
  /** Description of the category */
  description?: string;
  /** Default icon key used when agents inherit the category visual */
  iconKey?: string | null;
  /** Accent color for light mode marketplace UI */
  colorLight?: string;
  /** Accent color for dark mode marketplace UI */
  colorDark?: string;
  /** Display order for sorting categories */
  order: number;
  /** Whether the category is active and should be displayed */
  isActive: boolean;
  /** Whether this is a custom user-created category */
  custom?: boolean;
  tenantId?: string;
};

export type IAgentCategory = AgentCategory &
  Document & {
    _id: Types.ObjectId;
  };
