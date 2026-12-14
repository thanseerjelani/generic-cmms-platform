export interface InventoryToolTab {
  id: string;
  label: string;
}

export function InventoryToolTabs({
  tabs,
  activeId,
  onChange,
}: {
  tabs: InventoryToolTab[];
  activeId: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-4 border-b border-border" data-testid="inventory-tool-tabs">
      {tabs.map((tab) => {
        const active = tab.id === activeId;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChange(tab.id)}
            data-testid={`inventory-tab-${tab.id}`}
            className={`-mb-px border-b-2 px-1 pb-2 text-sm font-medium transition-colors ${
              active
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
