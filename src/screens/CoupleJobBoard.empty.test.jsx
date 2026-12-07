import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CoupleJobBoard } from './CoupleJobBoard';

const form = { serviceNeeded: '場地佈置', budget: '', details: '' };

describe('CoupleJobBoard history empty state', () => {
  it('shows a card instead of a blank area under the history heading', () => {
    render(
      <CoupleJobBoard
        jobRequests={[]}
        newJobForm={form}
        onNewJobFormChange={() => {}}
        onSubmitJob={(event) => event.preventDefault()}
        onShowProposals={() => {}}
      />,
    );
    expect(screen.getByText('我發佈過嘅求救記錄')).toBeTruthy();
    expect(screen.getByText('未有發佈記錄')).toBeTruthy();
    expect(screen.getByText(/你未發佈過求救/)).toBeTruthy();
  });
});
