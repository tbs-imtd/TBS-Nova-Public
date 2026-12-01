import { createHash } from 'node:crypto';
import { artifactsPrompt } from '~/prompts/artifacts';

export const DEPLOYMENT_SKILL_SOURCE = 'nova_deployment_skill_v1';
export const M365_TOOL_DESCRIPTION_SOURCE = 'nova_m365_tool_description_v1';

export type TrustedStaticSpan = {
  source:
    | 'nova_artifact_instructions_v1'
    | typeof DEPLOYMENT_SKILL_SOURCE
    | typeof M365_TOOL_DESCRIPTION_SOURCE;
  start: number;
  end: number;
};

/**
 * SHA-256 of each bundled `skill/<name>/SKILL.md` with LF line endings. The guardrail service
 * holds the same list in `static_sources.json` and re-verifies every span. Custom skills,
 * edited deployment skills and `$ARGUMENTS`-substituted bodies do not match, so they are not
 * labelled as approved; the safety model always inspects approved text too.
 */
export const DEPLOYMENT_SKILL_DIGESTS: ReadonlySet<string> = new Set([
  'd8749fd69360400e3425ab8bc35651f76a93bb69aad98044f98a30059569946d',
  'b3cc37775f0ca3ad0496884d8246afb7e644d075c3064a55f04f22b185795f54',
  '68b9f2858b5b8c6646eec625d709205e008ce1090c88a36c989b930963d66b64',
  '257cbe35dfed8d1f363a24d4450218cbd31e68baa065e26a1af17b2f66c9210c',
  '97ad8aa2882fd84bc992f8555e437ea9f3871ff4792dc300940003f3d9d7cdfe',
  '226ba737911e617e1373a0f508521e34255b0717686c94308a9c5154154987ec',
  '88b75c9d9277d0e325051a9d8bee2ef8192287b3bafede40c9df1a7d3ed74d81',
  'a9ab7507ce0efc3d675452452973d52e939e1ccead7c96f4df6f828711dfa311',
  '549894addd61590b15b80c0c052856d5cb3ccc9fdc6668b8932af7eea1e2a825',
  '15f06848dd3fe317b127a9478fb63b3cc174adec7bd639e1479a5c4f7d9155c9',
  '04afe187f94c4e68927653e1a3b961fddaae176b3cac60c13313f81e884f73f5',
]);

export function deploymentSkillDigest(content: string): string {
  return createHash('sha256').update(content.replace(/\r\n/g, '\n')).digest('hex');
}

/**
 * SHA-256 of each tool description registered by the first-party `nova-m365-mcp` classified
 * server (`services/guardrails/tests/m365_tool_descriptions.json` records the source commit).
 * The guardrail service holds the same list and accepts these spans only in provider input.
 * A changed, appended or third-party description does not match and keeps full inspection.
 */
export const M365_TOOL_DESCRIPTION_DIGESTS: ReadonlySet<string> = new Set([
  '036f044dee3bce14f64454f9f0078d932b528bf14513420f2a9cffa7e61ea656',
  '11668aee71ad0ec5d8f3c7921001437ca403f31dd0547b3f7c60ae68a3bd2f6c',
  '1810c68d5e1fed2b71719f181eb87a97e0fef9e7ee1035f39cb087ca147423e5',
  '258160c39cc8c0145229c63a751933989f291eb012d4359b5cb85dd0a906d58f',
  '2bb12158766252c199cfbbb9cfb2cc00906fb9539f4dd0239d5cd32e6696347e',
  '31d9144a7f53cf01142f1d575944e4508f7c347e408161af8ef35d4044c2b96e',
  '330fb4621c0bf7675b7f9434ad327e671828368f0b4b0be4f7a88c44711c3ccb',
  '5355c679dba1368a3c260573d8cba04e62f8d28dd8bd957019f2acc638c88c16',
  '588b984b5bf3d3f18f71b4f8dab3b1f0187188cb7da095025215ee127c517b64',
  '5e8f431d0217ced59b662cb457e37c55af75ee8f8038a78c9dcb4945d0a065af',
  '61d022ec22ef0d9ba552fc74123dc4655c61c56660945d206694cfc724bf245a',
  '74be7780fd91f3412149e678559a67df824ff365782fce11d689f5a63c7b3550',
  '7e69ccffbf5aa2d611462b7d7bc7ddc465d5ff1ad847aa6246c7b8efe73c51c7',
  '80932d63f59d11a9408b1de6d6545a7d7e70ac9b2d85765ed4051b0d8afcb684',
  '871d2556a8113f080fc7da5643ccd53d1416e79552e54b766a45dc4957289622',
  '87ee82d4798314c6673f2fa02dd34709fbbd981f3ffd98cac3a3c575401a6762',
  '91a4c4214592f5453f95c0d88472b4987b5324361878801bbed46b477a6ec6c7',
  '93304c588ddb48725ae0be203c8700867a8ed89322bee95ce92d096285902e45',
  '9bd56ef59d75afc1c06967ea4f1d0fcaed3fa1b5b97bb6c4a3c4b0ef46a60ece',
  '9fb69b980c576c6deaf9cd1eff62916e0714aaf0ae4e05eb39090033d4b52899',
  'a92e48537b779f178a525a9db2f7f361234139fcab5dfa6022b898eb3edddeba',
  'acc3b5ecb4e00ea054e90c79dec7b1077d0ed3525329f1e6014af0a2fdfa0143',
  'b54434304e4c2f4d2d47cebd44eb634ffae118ffdde2042db82b8dd2c4c00d17',
  'b581202fba88042720c75c543f700f8065d393551267fa0dbd30a4d3e490307b',
  'b7b36af57d31c5ddc262aa0763918eb4850b5a59c657d39406d78427621b9c39',
  'b804a3c670234a132c7cc32e299722162fac14e27354866caf0c1a3b0463f443',
  'be130ff4b70c276ae8d3f2de4c80209101e4ca7dd013e279fd30643fcfd7047b',
  'c4683be4d75d44d7701643520feb79f77c4117a9cf9c6fd1662068a14cb142bd',
  'c58cae00532cb1984aa1ae533259ad6335047b4fe04012af6c07fc47947d7534',
  'c87d246982204127bab565d8e1c6e6b70989d34c656ed3335e50a2cc6bc3001f',
  'ca2a7b34390440049d754299df50b12e4ca3e651eeba7c322c7c3dd82a04144e',
  'd0b0c9993944b3c6b86261545ee0b60a47dd0f7a3f6b327eb1f4dbfdd2b71d22',
  'd3947768140fbe0e9dd6ba81d453f37846dfcf12cda42bdd36065bc10fdc885b',
  'd56460ec155cbdc98f72176e35d8164a2c1a3ee0c402a01870d169ceea4f83ed',
  'db4a18a5b4822eb21e5d7dfe4e67fbfd550947297669708c226bad9d17bf0b89',
  'e7cf19a0f3e19f2a64519583e1e7f9137441ad0195001573e9dc48bb3ae6bff5',
  'e84885f8d5ae615082100efc311fbd6b9685519962663cc7abd6de61e0a7ffe0',
  'edcd4d3b639dfad0105e9c51e47bdf6724e73b1d0ab900d62bfc71edb8350bee',
  'f258c690787ed3333103e47152b05d158458bc4c2ab672c3d5b4b83847a7f10a',
  'fd467af734bbfb30c0e479f90b401e0bdf8c5f4668cf896d3cb5aa8d880e4b53',
  'ffb213b73a640f2bff89d5eb5a20f529533915604d4d080c9de43fafe34a70e2',
]);

export function isApprovedM365ToolDescription(content: string): boolean {
  return M365_TOOL_DESCRIPTION_DIGESTS.has(createHash('sha256').update(content).digest('hex'));
}

/**
 * The agents SDK lists programmatic-only tools in system content as
 * `- **name**: description` lines, each followed by its parameters. Only a complete line
 * whose description is an exact approved value qualifies; the name stays inspected.
 */
export function m365ToolDescriptionSpans(content: string): Array<{ start: number; end: number }> {
  const spans: Array<{ start: number; end: number }> = [];
  for (const match of content.matchAll(/^- \*\*[^*\n]+\*\*: ([^\n]+)$/gm)) {
    if (match.index != null && isApprovedM365ToolDescription(match[1])) {
      const end = match.index + match[0].length;
      spans.push({ start: end - match[1].length, end });
    }
  }
  return spans;
}

/** Exact, unmodified bundled skill text only; every SKILL.md starts with frontmatter. */
export function isApprovedDeploymentSkill(content: string): boolean {
  return content.startsWith('---') && DEPLOYMENT_SKILL_DIGESTS.has(deploymentSkillDigest(content));
}

type ArtifactInstructionOwner = { additional_instructions?: string | null };
type InstructionAttestation = {
  container: string;
  start: number;
  end: number;
};

const artifactOwners = new WeakMap<ArtifactInstructionOwner, InstructionAttestation>();
const verifiedInstructions = new WeakSet<VerifiedStaticInstructions>();

export type VerifiedStaticInstructions = Readonly<InstructionAttestation>;

/** Called only where the initializer appends the immutable, source-controlled prompt. */
export function attestArtifactInstructions(agent: ArtifactInstructionOwner, start: number): void {
  const container = agent.additional_instructions;
  if (
    container == null ||
    start < 0 ||
    container.slice(start, start + artifactsPrompt.length) !== artifactsPrompt
  ) {
    return;
  }
  artifactOwners.set(agent, { container, start, end: start + artifactsPrompt.length });
}

/**
 * Called only by trusted run-context composition, which trims the attested container and appends
 * dynamic context after it. The approved span keeps its exact position in the unchanged base text;
 * appended memory/RAG/skill context stays outside it. Any other change revokes provenance.
 */
export function rebaseArtifactInstructions(
  agent: ArtifactInstructionOwner,
  previous: string,
  next: string | undefined,
): void {
  const attestation = artifactOwners.get(agent);
  if (!attestation) {
    return;
  }
  const base = attestation.container.trim();
  const leadingWhitespace = attestation.container.length - attestation.container.trimStart().length;
  const start = attestation.start - leadingWhitespace;
  const end = attestation.end - leadingWhitespace;
  if (
    agent.additional_instructions !== previous ||
    previous.trim() !== base ||
    next == null ||
    !next.startsWith(base) ||
    next.slice(start, end) !== artifactsPrompt
  ) {
    artifactOwners.delete(agent);
    return;
  }
  artifactOwners.set(agent, { container: next, start, end });
}

/** Object identity and unchanged source text, rather than request metadata, establish provenance. */
export function resolveVerifiedStaticInstructions(
  agent: ArtifactInstructionOwner,
  additionalInstructions: string,
): VerifiedStaticInstructions | undefined {
  const attestation = artifactOwners.get(agent);
  if (!attestation || agent.additional_instructions !== attestation.container) {
    return undefined;
  }
  const source = attestation.container.trim();
  if (!additionalInstructions.endsWith(source)) {
    return undefined;
  }
  const leadingWhitespace = attestation.container.length - attestation.container.trimStart().length;
  const offset = additionalInstructions.length - source.length - leadingWhitespace;
  const verified = Object.freeze({
    container: additionalInstructions,
    start: offset + attestation.start,
    end: offset + attestation.end,
  });
  verifiedInstructions.add(verified);
  return verified;
}

/** Only opaque server-created attestations can label an exact span as approved static text. */
export function staticSpansForContent(
  content: string,
  verified?: VerifiedStaticInstructions,
): TrustedStaticSpan[] {
  if (!verified || !verifiedInstructions.has(verified)) {
    return [];
  }
  const containerStart = content.lastIndexOf(verified.container);
  if (containerStart < 0) {
    return [];
  }
  return [
    {
      source: 'nova_artifact_instructions_v1',
      start: containerStart + verified.start,
      end: containerStart + verified.end,
    },
  ];
}
