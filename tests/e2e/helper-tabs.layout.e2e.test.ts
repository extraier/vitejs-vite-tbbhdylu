import { expect, test } from '@playwright/test';

// Layout lock for the helper tab row at a 390×844 phone.
// Serves the dev-only preview (not production). Run with the Vite
// dev server already listening:
//   npx vite --host 127.0.0.1 --port 5173
//   npx playwright test tests/e2e/helper-tabs.layout.e2e.test.ts

const PREVIEW = 'http://127.0.0.1:5173/helper-tabs-preview.html';

test('helper tabs stay on one line and at least 44px tall at 390×844', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(PREVIEW);
  await expect(page.getByRole('tab', { name: '接待處掃描' }).first()).toBeVisible();

  const rows = page.locator('[data-testid="helper-tabs"]');
  await expect(rows).toHaveCount(2);

  const measurements = await rows.evaluateAll((lists) =>
    lists.map((list) => {
      const tabs = [...list.querySelectorAll('[role="tab"]')];
      const listRect = list.getBoundingClientRect();
      const tops = tabs.map((tab) => tab.getBoundingClientRect().top);
      return {
        count: tabs.length,
        scrollWidth: list.scrollWidth,
        clientWidth: list.clientWidth,
        sameRow: tops.every((top) => Math.abs(top - tops[0]) < 1),
        tabs: tabs.map((tab) => {
          const rect = tab.getBoundingClientRect();
          const label = tab.querySelector('span');
          return {
            name: tab.getAttribute('aria-label'),
            height: rect.height,
            right: rect.right,
            listRight: listRect.right,
            labelHeight: label ? label.getBoundingClientRect().height : 0,
            labelScroll: label ? label.scrollHeight : 0,
          };
        }),
      };
    }),
  );

  expect(measurements[0].count).toBe(6);
  expect(measurements[1].count).toBe(8);
  for (const row of measurements) {
    expect(row.sameRow).toBe(true);
    expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1);
    for (const tab of row.tabs) {
      expect(tab.height).toBeGreaterThanOrEqual(44);
      expect(tab.right).toBeLessThanOrEqual(tab.listRight + 1);
      expect(tab.labelHeight).toBeGreaterThan(0);
      expect(tab.labelHeight).toBeLessThan(24);
      expect(tab.labelScroll).toBeLessThanOrEqual(Math.ceil(tab.labelHeight) + 1);
    }
  }
});
