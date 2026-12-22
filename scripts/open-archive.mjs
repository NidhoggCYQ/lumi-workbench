import { expect } from '@playwright/test';

// Enter the existing conversation experience with the original test project.
export async function openArchive(page) {
  await expect(page.locator('.statusbar')).toContainText('业务服务已连接', { timeout: 25000 });
  const selector = page.getByRole('combobox', { name: '当前制作项目' });
  await expect(selector).toBeEnabled();
  await selector.selectOption('m0-synthetic-project');
  await expect(selector).toHaveValue('m0-synthetic-project');
  await expect(page.locator('.fish-template')).toHaveCount(0);
  await page.getByRole('button', { name: '会话与旧版', exact: true }).click();
  await expect(page.getByRole('tab', { name: '对话' })).toBeVisible();
}
