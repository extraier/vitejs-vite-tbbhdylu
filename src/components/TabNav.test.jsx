import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { TabNav } from './TabNav';

describe('TabNav', () => {
  it('renders every couple tab so a phone can wrap them instead of clipping', () => {
    const { container } = render(
      <TabNav userRole="owner" currentView="couple-checklist" isPremium={false} onNavigate={() => {}} />,
    );
    const names = [
      '籌備清單',
      'Big Day',
      '預算管理',
      '商戶指南',
      '徵求報價',
      '嘉賓與座位',
      '電子人情',
      '互動相片牆',
      '婚禮設定',
    ];
    for (const name of names) {
      expect(screen.getByRole('tab', { name: new RegExp(name) })).toBeTruthy();
    }
    expect(screen.getAllByRole('tab')).toHaveLength(9);
    expect(container.firstChild.className).toContain('flex-wrap');
  });
});
