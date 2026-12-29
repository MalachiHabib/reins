type TabListProps = {
  label: string;
  tabs: string[];
  activeIndex: number;
  onSelect: (index: number) => void;
};

export function TabList({ label, tabs, activeIndex, onSelect }: TabListProps) {
  if (tabs.length === 1) {
    return <span className="text-sm text-github-text-secondary">{tabs[0]}</span>;
  }
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap items-center gap-1">
      {tabs.map((tab, index) => (
        <button
          key={index}
          type="button"
          role="tab"
          aria-selected={index === activeIndex}
          onClick={() => onSelect(index)}
          className={`rounded px-2 py-1 text-xs font-medium transition-colors ${
            index === activeIndex
              ? 'bg-github-bg-tertiary text-github-text-primary'
              : 'text-github-text-secondary hover:text-github-text-primary'
          }`}
        >
          {tab}
        </button>
      ))}
    </div>
  );
}
