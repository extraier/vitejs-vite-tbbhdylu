import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { HelperTabBar, helperTabsForPerms } from './HelperTabBar';

const SETS = [
  {
    id: 'review',
    perms: {
      canViewChecklist: true,
      canViewGuestList: true,
      canScan: true,
      canViewPhotos: true,
    },
  },
  {
    id: 'all',
    perms: {
      canViewChecklist: true,
      canViewGuestList: true,
      canScan: true,
      canViewBudget: true,
      canUploadPhotos: true,
      canViewPhotos: true,
    },
  },
];

function Preview() {
  const [active, setActive] = useState('tasks');
  return (
    <div className="max-w-5xl mx-auto py-6 px-4">
      {SETS.map((set) => (
        <div
          key={set.id}
          data-preview={set.id}
          className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden mb-4"
        >
          <HelperTabBar
            tabs={helperTabsForPerms(set.perms)}
            activeId={active}
            onSelect={(tab) => {
              if (tab.id !== '__seating_edit__') setActive(tab.id);
            }}
          />
        </div>
      ))}
    </div>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Preview />
  </StrictMode>,
);
