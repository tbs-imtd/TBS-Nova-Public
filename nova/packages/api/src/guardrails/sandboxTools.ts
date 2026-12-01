import { GuardrailError } from './errors';

/**
 * Nova's sandboxed tools whose results are the person's own files and bundled skill text.
 * Fixed Nova names only: MCP, web, retrieval and every other tool keep the `tool` role.
 */
const SANDBOX_TOOLS: ReadonlySet<string> = new Set(['skill', 'bash_tool']);

/**
 * Whether the sandboxed skill and Bash tools' results are labelled `sandbox_tool`, and the
 * arguments of the model's calls to them `sandbox_call`. The guardrail service's Content Safety
 * evaluator reports a Prompt Shields hit in either as an alert instead of a `jailbreak` block.
 * Harm categories still block both, and the model's text, its calls to every other tool and
 * every other tool's result still block as `jailbreak`.
 *
 * `GUARDRAILS_SANDBOX_TOOL_ATTACKS` is `block` (the default: nothing is labelled) or `alert`.
 * Select `alert` only once the deployed guardrail service accepts both roles: an older service
 * refuses the request, so every labelled call or result fails closed. Any other value is
 * refused.
 */
export function sandboxToolAlertsEnabled(): boolean {
  const value = process.env.GUARDRAILS_SANDBOX_TOOL_ATTACKS ?? 'block';
  if (value !== 'block' && value !== 'alert') {
    throw new GuardrailError();
  }
  return value === 'alert';
}

/** A sandboxed tool's call or result, as the guardrail service labels it. */
export type SandboxToolRole = 'sandbox_tool' | 'sandbox_call';

/** Whether a model-requested call to `toolName` is labelled `sandbox_call`. */
export function isSandboxToolCall(toolName: unknown): boolean {
  return guardrailToolResultRole(toolName) != null;
}

/** The role of one tool's result: `sandbox_tool` for a sandboxed Nova tool when alerts are on. */
export function guardrailToolResultRole(toolName: unknown): 'sandbox_tool' | undefined {
  return typeof toolName === 'string' && SANDBOX_TOOLS.has(toolName) && sandboxToolAlertsEnabled()
    ? 'sandbox_tool'
    : undefined;
}
