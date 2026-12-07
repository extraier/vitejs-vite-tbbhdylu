import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { HelperTabBar, helperTabsForPerms, HELPER_TAB_MIN_HEIGHT_PX } from './HelperTabBar';

const REVIEW_PERMS = {
  canViewChecklist: true,
  canViewGuestList: true,
  canScan: true,
  canViewPhotos: true,
};

const ALL_PERMS = {
  ...REVIEW_PERMS,
  canViewBudget: true,
  canUploadPhotos: true,
};

function renderTabs(perms, onSelect = () => {}) {
  const tabs = helperTabsForPerms(perms);
  render(<HelperTabBar tabs={tabs} activeId="tasks" onSelect={onSelect} />);
  return tabs;
}

describe('helper tabs at phone width', () => {
  it('shows the review tab set on one line with full accessible names', () => {
    renderTabs(REVIEW_PERMS);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.getAttribute('aria-label'))).toEqual([
      '任務',
      '大日',
      '賓客',
      '接待處掃描',
      '睇相',
      '座位表',
    ]);
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      '任務',
      '大日',
      '賓客',
      '掃描',
      '睇相',
      '座位',
    ]);
  });

  it('keeps every tab at least 44px tall and on a single non-wrapping row', () => {
    renderTabs(ALL_PERMS);
    const list = screen.getByRole('tablist', { name: '助手控制台' });
    expect(list.className.split(/\s+/)).toContain('flex-nowrap');
    expect(list.className.split(/\s+/)).not.toContain('flex-wrap');
    const tabs = screen.getAllByRole('tab');
    expect(tabs.length).toBeGreaterThanOrEqual(6);
    for (const tab of tabs) {
      expect(tab.style.minHeight).toBe(`${HELPER_TAB_MIN_HEIGHT_PX}px`);
      expect(Number.parseInt(tab.style.minHeight, 10)).toBeGreaterThanOrEqual(44);
      expect(tab.className.split(/\s+/)).toContain('whitespace-nowrap');
      expect(tab.querySelector('span').className.split(/\s+/)).toContain('whitespace-nowrap');
    }
  });

  it('fits eight two-character labels inside a 390px phone card', () => {
    const tabs = helperTabsForPerms(ALL_PERMS);
    expect(tabs).toHaveLength(8);
    for (const tab of tabs) {
      expect([...tab.shortLabel].length).toBeLessThanOrEqual(2);
    }
    const innerWidth = 390 - 32;
    const glyphPx = 16;
    const textWidth = tabs.reduce((sum, tab) => sum + [...tab.shortLabel].length * glyphPx, 0);
    expect(textWidth).toBeLessThanOrEqual(innerWidth);
  });

  it('keeps seating as its own action and the other tabs as selection', () => {
    const onSelect = vi.fn();
    renderTabs(REVIEW_PERMS, onSelect);
    fireEvent.click(screen.getByRole('tab', { name: '賓客' }));
    fireEvent.click(screen.getByRole('tab', { name: '座位表' }));
    expect(onSelect).toHaveBeenNthCalledWith(1, expect.objectContaining({ id: 'guests' }));
    expect(onSelect).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ id: '__seating_edit__', label: '座位表' }),
    );
  });
});
