import { openConversationMenu } from './helpers/conversationMenu.ts';
import { expect, test, type Page } from '@playwright/test';

async function chooseSort(page: Page, name: string) {
  await page.getByLabel('对话排序').click();
  await page.getByRole('menuitemradio', { name, exact: true }).click();
}

async function prepare(page: Page) {
  let userId = 'list-test';
  await page.route('**/api/session', route => route.fulfill({ json: {
    user: { id: userId, name: '林' }, mode: 'internal', modelReady: true, model: 'deepseek-flash',
    limits: { maxToolCalls: 6, timeoutSeconds: 120, maxOutputTokens: 512 },
    budget: { day: '2026-12-14', used: 345, limit: 1000 },
  }}));
  await page.route('**/api/health', route => route.fulfill({ json: { status: 'ok' } }));
  await page.goto('/');
  const upload = page.getByLabel('导入本地资料', { exact: true });
  for (const name of ['数字电路', '概率论', '人工智能']) {
    await page.getByRole('button', { name: '新对话', exact: true }).click();
    await upload.setInputFiles({ name: name + '.txt', mimeType: 'text/plain', buffer: Buffer.from(name) });
    await expect(page.locator('.conversation-title').filter({ hasText: name })).toHaveCount(1);
  }
  return () => { userId = 'another-user'; };
}

test('folders, pinned conversations and independent manual order survive reload', async ({page}) => {
  const changeUser = await prepare(page);
  const titles = page.locator('.conversation-title');
  const sort = page.getByLabel('对话排序');
  const manage = (name: string) => page.getByLabel('管理对话 ' + name + '.txt', {exact: true});
  await expect(titles).toHaveText(['人工智能.txt', '概率论.txt', '数字电路.txt']);
  await chooseSort(page, '最早更新');
  await expect(titles.first()).toHaveText('数字电路.txt');
  await chooseSort(page, '手动排序');
  await page.locator('.conversation-item').filter({hasText:'概率论'}).getByLabel('上移').click();
  await expect(titles.first()).toHaveText('概率论.txt');
  await page.locator('.conversation-item').last().dragTo(page.locator('.conversation-item').first());
  await expect(titles.first()).toHaveText('人工智能.txt');
  await page.getByLabel('新建文件夹').click();
  await page.getByLabel('文件夹名称').fill('专业课程');
  await page.getByText('创建', {exact: true}).click();
  await openConversationMenu(page, manage('数字电路'));
  await page.getByRole('button', {name:'移至文件夹', exact:true}).click();
  await page.locator('.conversation-popup').getByText('专业课程', {exact:true}).click();
  const folder = page.locator('section[aria-label="专业课程"]');
  await expect(folder.locator('.conversation-title')).toHaveText('数字电路.txt');
  await openConversationMenu(page, manage('概率论'));
  await page.getByRole('button', {name:'置顶', exact: true}).click();
  await expect(titles.first()).toHaveText('概率论.txt');
  await page.reload();
  await expect(sort).toHaveText('手动排序');
  await expect(titles).toHaveText(['概率论.txt', '数字电路.txt', '人工智能.txt']);
  await page.getByLabel('搜索对话').fill('专业');
  await expect(titles).toHaveText('数字电路.txt');
  await page.getByLabel('搜索对话').clear();
  await openConversationMenu(page, manage('概率论'));
  await page.getByRole('button', {name:'取消置顶', exact: true}).click();
  await page.locator('.conversation-item').filter({hasText:'人工智能'}).dragTo(folder.locator('.folder-heading'));
  await expect(folder.locator('.conversation-title')).toHaveCount(2);
  await page.getByLabel('管理文件夹 专业课程').click();
  await page.getByLabel('文件夹名称').fill('课程');
  await page.getByText('保存', {exact: true}).click();
  await page.getByLabel('管理文件夹 课程').click();
  await page.getByText('删除文件夹', {exact: true}).click();
  await expect(titles).toHaveText(['人工智能.txt', '概率论.txt', '数字电路.txt']);
  await chooseSort(page, '最近更新');
  await chooseSort(page, '手动排序');
  await expect(titles.last()).toHaveText('数字电路.txt');
  changeUser();
  await page.reload();
  await expect(page.locator('.account-trigger')).toContainText('another-user');
  await expect(sort).toHaveText('最近更新');
  await expect(titles).toHaveCount(0);
});


test('touch users can move and pin a conversation without dragging', async ({page}) => {
  await prepare(page);
  await page.setViewportSize({ width: 375, height: 760 });
  await page.getByLabel('打开侧边栏').click();
  await chooseSort(page, '手动排序');
  await page.locator('.conversation-item').filter({hasText:'人工智能'}).getByLabel('下移').click();
  await expect(page.locator('.conversation-title').first()).toHaveText('概率论.txt');
  await openConversationMenu(page, page.getByLabel('管理对话 人工智能.txt'));
  await page.getByRole('button', { name: '置顶', exact: true }).click();
  await expect(page.locator('.conversation-title').first()).toHaveText('人工智能.txt');
  await page.getByLabel('新建文件夹').click();
  await page.getByLabel('文件夹名称').fill('期末复习');
  await page.getByText('创建', {exact: true}).click();
  await openConversationMenu(page, page.getByLabel('管理对话 数字电路.txt'));
  await page.getByRole('button', {name:'移至文件夹', exact:true}).click();
  await page.locator('.conversation-popup').getByText('期末复习', {exact:true}).click();
  const sidebar = page.locator('.sidebar');
  expect(await sidebar.evaluate(el => el.scrollWidth <= el.clientWidth)).toBeTruthy();
});

test('hover actions, rename, search, keyboard and persistence', async ({page}) => {
  await prepare(page);
  const row = page.locator('.conversation-item').first();
  const controls = row.locator('.conversation-tools');
  const menu = page.locator('.conversation-popup');
  await page.mouse.move(600, 400);
  await expect(controls).toHaveCSS('opacity', '0');
  await row.hover();
  await expect(controls).toHaveCSS('opacity', '1');
  await row.locator('.conversation-more').click();
  await expect(menu.getByRole('button')).toHaveCount(4);
  await expect(menu.locator('kbd')).toHaveCount(0);
  await page.keyboard.press('p');
  await page.keyboard.press('r');
  await expect(menu.getByRole('button')).toHaveCount(4);
  await menu.getByRole('button', {name:'重命名', exact:true}).click();
  const input = page.getByLabel('重命名对话');
  await input.fill('   ');
  await expect(menu.getByText('保存')).toBeDisabled();
  await input.fill('机器学习导论');
  await input.press('Enter');
  await expect(page.locator('.topbar-title')).toHaveText('机器学习导论');
  await page.reload();
  await page.getByLabel('搜索对话').fill('机器学习');
  await expect(page.locator('.conversation-title')).toHaveText('机器学习导论');
  await row.hover();
  await row.locator('.conversation-more').click();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await row.hover();
  await row.locator('.row-pin').click();
  await expect(page.locator('section[aria-label="置顶"] .conversation-title')).toHaveText('机器学习导论');
});
