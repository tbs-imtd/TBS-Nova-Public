import AgentBuilderPage from '~/components/Agents/Builder/AgentBuilderPage';

/**
 * Admin Center edit route hosts the shared agent Configure experience so
 * administrators get every builder setting without leaving `/d/admin`.
 */
export default function AdminCenterAgentEdit() {
  return (
    <div className="-m-4 overflow-hidden rounded-xl">
      <AgentBuilderPage variant="admin" />
    </div>
  );
}
