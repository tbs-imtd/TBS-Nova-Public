export interface TransactionData {
  user: string;
  conversationId: string;
  tokenType: string;
  model?: string;
  endpoint?: string;
  provider?: string;
  agent_id?: string;
  context?: string;
  valueKey?: string;
  rate?: number;
  rawAmount?: number;
  tokenValue?: number;
  finopsTokenValue?: number;
  inputTokens?: number;
  writeTokens?: number;
  readTokens?: number;
  textPromptTokens?: number;
  imagePromptTokens?: number;
  completionTokens?: number;
  messageId?: string;
  inputTokenCount?: number;
  rateDetail?: Record<string, number>;
  tenantId?: string;
}
