import { Tabs, TabsContent, TabsList, TabsTrigger } from '@librechat/client';
import { useLocalize } from '~/hooks';
import { AgentsTab, CategoriesTab } from './agents';

export default function AdminCenterAgents() {
  const localize = useLocalize();

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-semibold text-text-primary">
          {localize('com_ui_admin_agents')}
        </h2>
        <p className="mt-1 text-sm text-text-secondary">
          {localize('com_ui_admin_agents_description')}
        </p>
      </div>

      <Tabs defaultValue="agents">
        <TabsList className="gap-1 border-b border-border-light bg-transparent p-0 pb-px">
          <TabsTrigger
            value="agents"
            className="rounded-t-md border-b-2 border-transparent px-4 py-2 text-sm font-medium text-text-secondary transition-colors hover:text-text-primary data-[state=active]:border-gc-navy data-[state=active]:bg-transparent data-[state=active]:text-text-primary data-[state=active]:shadow-none"
          >
            {localize('com_ui_admin_agents_tab_agents')}
          </TabsTrigger>
          <TabsTrigger
            value="categories"
            className="rounded-t-md border-b-2 border-transparent px-4 py-2 text-sm font-medium text-text-secondary transition-colors hover:text-text-primary data-[state=active]:border-gc-navy data-[state=active]:bg-transparent data-[state=active]:text-text-primary data-[state=active]:shadow-none"
          >
            {localize('com_ui_admin_agents_tab_categories')}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="agents" className="p-0">
          <AgentsTab />
        </TabsContent>
        <TabsContent value="categories" className="p-0">
          <CategoriesTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
