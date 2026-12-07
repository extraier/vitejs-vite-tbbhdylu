import {
  Armchair,
  CalendarDays,
  Image as ImageIcon,
  ListChecks,
  QrCode,
  Users,
  Wallet,
} from 'lucide-react';

// Visible labels stay at two characters so the whole row fits on
// one line inside the helper card at a 390px phone width:
//   390 viewport − 32px page padding (px-4) = 358px
//   eight tabs × two 16px-wide glyphs = 256px, icons stacked above
// The accessible name stays the full label. Tab ids and click
// behaviour are unchanged.
export const HELPER_TAB_MIN_HEIGHT_PX = 44;

export function helperTabsForPerms(perms = {}) {
  const tabs = [];
  if (perms.canViewChecklist) {
    tabs.push({ id: 'tasks', label: '任務', shortLabel: '任務', Icon: ListChecks });
    tabs.push({ id: 'bigday', label: '大日', shortLabel: '大日', Icon: CalendarDays });
  }
  if (perms.canViewGuestList) {
    tabs.push({ id: 'guests', label: '賓客', shortLabel: '賓客', Icon: Users });
  }
  if (perms.canScan) {
    tabs.push({ id: 'scan', label: '接待處掃描', shortLabel: '掃描', Icon: QrCode });
  }
  if (perms.canViewBudget) {
    tabs.push({ id: 'budget', label: '預算總覽', shortLabel: '預算', Icon: Wallet });
  }
  if (perms.canUploadPhotos) {
    tabs.push({ id: 'photos', label: '上傳相片', shortLabel: '上傳', Icon: ImageIcon });
  }
  if (perms.canViewPhotos) {
    tabs.push({ id: 'photos', label: '睇相', shortLabel: '睇相', Icon: ImageIcon });
  }
  tabs.push({ id: '__seating_edit__', label: '座位表', shortLabel: '座位', Icon: Armchair });
  return tabs;
}

export function HelperTabBar({ tabs, activeId, onSelect }) {
  return (
    <div
      role="tablist"
      aria-label="助手控制台"
      data-testid="helper-tabs"
      className="flex flex-nowrap items-stretch"
    >
      {tabs.map((tab) => {
        const Icon = tab.Icon;
        const active = activeId === tab.id;
        return (
          <button
            key={`${tab.id}:${tab.label}`}
            type="button"
            role="tab"
            aria-selected={active}
            aria-label={tab.label}
            title={tab.label}
            style={{ minHeight: HELPER_TAB_MIN_HEIGHT_PX }}
            onClick={() => onSelect(tab)}
            className={`flex flex-1 flex-col items-center justify-center gap-0.5 px-0.5 py-1 text-xs font-bold leading-tight whitespace-nowrap border-b-2 transition-colors ${
              active
                ? 'text-amber-700 border-amber-500 bg-amber-50/50'
                : 'text-slate-500 border-transparent hover:text-slate-700'
            }`}
          >
            <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="whitespace-nowrap">{tab.shortLabel}</span>
          </button>
        );
      })}
    </div>
  );
}
