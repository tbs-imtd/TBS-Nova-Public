type ToolCallRecord = {
  name?: unknown;
  args?: unknown;
  arguments?: unknown;
  function?: unknown;
};

type SafeParseResult<T> = { success: true; data: T } | { success: false };

type SafeParser<T> = {
  safeParse: (value: unknown) => SafeParseResult<T>;
};

interface StructuredToolPayloadOptions<TInput, TResult> {
  payload: unknown;
  toolName: string;
  schema: SafeParser<TInput>;
  select: (input: TInput) => TResult;
}

function parseToolInput<TInput, TResult>(
  value: unknown,
  schema: SafeParser<TInput>,
  select: (input: TInput) => TResult,
): TResult | null {
  let parsed = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch {
      return null;
    }
  }

  const result = schema.safeParse(parsed);
  return result.success ? select(result.data) : null;
}

function getToolCallResult<TInput, TResult>(
  value: ToolCallRecord,
  options: Omit<StructuredToolPayloadOptions<TInput, TResult>, 'payload'>,
): TResult | null {
  if (value.name === options.toolName) {
    return parseToolInput(value.args ?? value.arguments, options.schema, options.select);
  }
  if (value.function == null || typeof value.function !== 'object') {
    return null;
  }

  const functionCall = value.function as ToolCallRecord;
  if (functionCall.name !== options.toolName) {
    return null;
  }
  return parseToolInput(
    functionCall.arguments ?? functionCall.args,
    options.schema,
    options.select,
  );
}

export function extractStructuredToolPayload<TInput, TResult>({
  payload,
  ...options
}: StructuredToolPayloadOptions<TInput, TResult>): TResult | null {
  if (payload == null || typeof payload !== 'object') {
    return null;
  }

  const pending: unknown[] = [payload];
  const visited = new Set<object>();

  while (pending.length > 0) {
    const current = pending.pop();
    if (current == null || typeof current !== 'object' || visited.has(current)) {
      continue;
    }
    visited.add(current);

    if (!Array.isArray(current)) {
      const result = getToolCallResult(current as ToolCallRecord, options);
      if (result != null) {
        return result;
      }
    }

    const values = Array.isArray(current) ? current : Object.values(current);
    for (const value of values) {
      if (value != null && typeof value === 'object') {
        pending.push(value);
      }
    }
  }

  return null;
}
