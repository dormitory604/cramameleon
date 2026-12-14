import type { Locator, Page } from '@playwright/test';

export async function openConversationMenu(page: Page, trigger: Locator) {
  await page.locator('.conversation-item').filter({ has: trigger }).hover();
  await trigger.click();
}
