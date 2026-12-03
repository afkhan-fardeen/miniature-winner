'use client';

import { Tab, TabList } from '@astryxdesign/core/TabList';

export type TabItem = { value: string; label: string };

export function Tabs({
  tabs,
  value,
  onChange,
}: {
  tabs: TabItem[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <TabList value={value} onChange={onChange} hasDivider>
      {tabs.map((t) => (
        <Tab key={t.value} value={t.value} label={t.label} />
      ))}
    </TabList>
  );
}
