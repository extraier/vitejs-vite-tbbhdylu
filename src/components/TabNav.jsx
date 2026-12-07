import { Camera, Crown } from 'lucide-react';
import { tabsForRole } from '../lib/tabs';

export function TabNav({ userRole, currentView, isPremium, helperPerms, onNavigate }) {
  // Note: isAdmin is intentionally NOT a TabNav input. Admin tabs are
  // surfaced in the role-switcher pill row (RoleSimulator.jsx), not here.
  const tabs = tabsForRole(userRole, helperPerms, false);
  return (
    <div className="flex flex-wrap lg:flex-nowrap lg:overflow-x-auto gap-x-1" role="tablist" aria-label="婚禮專案">
      {tabs.map(([view, label]) => {
        // Owner uses rose palette, reception/helper uses indigo, vendor uses emerald
        const color = userRole === 'owner' ? 'rose' : userRole === 'vendor' ? 'emerald' : 'indigo';
        const isPhotoTab = view === 'photo-drop';
        const icon = isPhotoTab ? <Camera className="w-4 h-4" /> : null;
        // Strip the leading emoji (first char if non-ASCII) so we can render
        // the icon separately for photo-drop. Other tabs just show the label.
        const displayLabel = icon ? label.replace(/^.{2}/, '').trim() : label;
        return (
          <NavTab key={view} current={currentView} view={view} onClick={onNavigate} color={color}>
            <span className="flex items-center gap-1">
              {icon}
              {displayLabel}
              {view === 'photo-drop' && isPremium && userRole === 'owner' && (
                <Crown className="w-3 h-3 text-amber-500" />
              )}
            </span>
          </NavTab>
        );
      })}
    </div>
  );
}

function NavTab({ current, view, onClick, color, children }) {
  const active = current === view;
  const palette = {
    rose: { border: 'border-rose-500', text: 'text-rose-600' },
    indigo: { border: 'border-indigo-500', text: 'text-indigo-600' },
    emerald: { border: 'border-emerald-500', text: 'text-emerald-600' },
  }[color];
  return (
    <button
      onClick={() => onClick(view)}
      role="tab"
      aria-selected={active}
      className={`px-2.5 sm:px-4 py-2 sm:py-3 text-sm font-bold border-b-[3px] whitespace-nowrap flex items-center gap-1 ${
        active
          ? `${palette.border} ${palette.text}`
          : 'border-transparent text-slate-500 hover:text-slate-800'
      }`}
    >
      {children}
    </button>
  );
}
