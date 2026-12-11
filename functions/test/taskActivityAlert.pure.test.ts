import { describe, expect, it } from 'vitest';
import { commentAlert, coupleRecipients, statusChangeAlert } from '../src/taskActivityAlert.pure';

const task = { title: '場地佈置', assignedVendorUid: 'V', assignedVendorName: '花店', assignedHelperUid: 'H' };

describe('statusChangeAlert', () => {
  it('alerts when the assigned vendor changes status', () => {
    const a = statusChangeAlert(
      { ...task, status: 'pending' },
      { ...task, status: 'blocked', statusUpdatedByUid: 'V', statusUpdatedByRole: 'vendor', statusNote: '等緊場地回覆' },
    );
    expect(a?.actorUid).toBe('V');
    expect(a?.text).toBe('花店將「場地佈置」由「待接」更新為「需要新人協助」：等緊場地回覆');
  });
  it('ignores owner changes, unchanged status and an actor who is not assigned', () => {
    expect(statusChangeAlert({ ...task, status: 'a' }, { ...task, status: 'b', statusUpdatedByUid: 'O', statusUpdatedByRole: 'owner' })).toBeNull();
    expect(statusChangeAlert({ ...task, status: 'done' }, { ...task, status: 'done', statusUpdatedByUid: 'V', statusUpdatedByRole: 'vendor' })).toBeNull();
    expect(statusChangeAlert({ ...task, status: 'a' }, { ...task, status: 'b', statusUpdatedByUid: 'X', statusUpdatedByRole: 'vendor' })).toBeNull();
  });
  it('alerts for the assigned helper too', () => {
    expect(statusChangeAlert({ ...task, status: 'todo' }, { ...task, status: 'done', statusUpdatedByUid: 'H', statusUpdatedByRole: 'helper' })?.role).toBe('helper');
  });
});

describe('commentAlert', () => {
  it('alerts on an assigned vendor comment, not an owner or stranger', () => {
    expect(commentAlert(task, { authorUid: 'V', authorRole: 'vendor', text: '已確認\n交貨時間' })?.text)
      .toBe('花店喺「場地佈置」留言：已確認 交貨時間');
    expect(commentAlert(task, { authorUid: 'O', authorRole: 'owner', text: 'hi' })).toBeNull();
    expect(commentAlert(task, { authorUid: 'X', authorRole: 'vendor', text: 'hi' })).toBeNull();
  });
});

describe('coupleRecipients', () => {
  it('is owner + co-owners, deduped, minus the actor', () => {
    expect(coupleRecipients('O', ['C1', 'O', '', 'C1', 'V'], 'V')).toEqual(['O', 'C1']);
  });
});
