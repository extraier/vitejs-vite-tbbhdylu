import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { EventDateEditor } from './EventDateEditor';

describe('EventDateEditor', () => {
  it('starts empty when the event has no date and saves only what the user picks', async () => {
    const onSave = vi.fn(() => Promise.resolve());
    render(<EventDateEditor date="" onSave={onSave} />);
    expect(screen.getByLabelText('年').value).toBe('');
    expect(screen.queryByDisplayValue('mm/dd/yyyy')).toBeNull();
    fireEvent.change(screen.getByLabelText('年'), { target: { value: '2027' } });
    fireEvent.change(screen.getByLabelText('月'), { target: { value: '06' } });
    fireEvent.change(screen.getByLabelText('日'), { target: { value: '15' } });
    fireEvent.click(screen.getByRole('button', { name: '儲存日期' }));
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith('2027-06-15');
    });
  });
});
