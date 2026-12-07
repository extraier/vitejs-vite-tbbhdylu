import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CoupleChecklist } from './CoupleChecklist';

const newTaskForm = {
  categoryTop: '',
  categorySub: '',
  categoryKey: '',
  customTitle: '',
  venue: '',
  dueDate: '',
  dueTime: '',
  estimatedCost: '',
  assignedVendor: null,
  assignedContactId: '',
  assignedHelperMode: 'pick',
  assignedHelperId: '',
  assignedHelperName: '',
};

function renderEmpty() {
  render(
    <CoupleChecklist
      tasks={[]}
      vendors={[]}
      activeCategory={null}
      activeVenue={null}
      editingTaskId={null}
      onClearEditingTask={() => {}}
      onSelectCategory={() => {}}
      onToggleTask={() => {}}
      onDeleteTask={() => {}}
      onUpdateTaskCost={() => {}}
      onUpdateTask={() => {}}
      newTaskForm={newTaskForm}
      onNewTaskFormChange={() => {}}
      onAddTask={(event) => event.preventDefault()}
      onClearActiveCategory={() => {}}
      onGoDiscover={() => {}}
      onGoJobBoard={() => {}}
      onOpenChat={() => {}}
      onSelectVendor={() => {}}
      vendorContacts={[]}
      helpers={[]}
      currentUser={{ uid: 'owner-1' }}
      user={{ uid: 'owner-1' }}
      currentEvent={{ id: 'event-1' }}
      ownerNames={{ boyName: '志明', girlName: '春嬌' }}
      assignableVendors={[]}
    />,
  );
}

describe('CoupleChecklist empty composer', () => {
  it('keeps the add-task form closed until 新增任務 is pressed', () => {
    renderEmpty();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByText('目前沒有籌備任務，立即新增！')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '新增任務' }));
    expect(screen.getByText('請選擇主類別...')).toBeTruthy();
  });
});
