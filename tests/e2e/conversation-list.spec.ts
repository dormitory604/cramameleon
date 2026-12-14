import { expect, test, type Page } from '@playwright/test';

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
  await sort.selectOption('oldest');
  await expect(titles.first()).toHaveText('数字电路.txt');
  await sort.selectOption('manual');
  await manage('概率论').click();
  await page.getByText('上移', {exact: true}).click();
  await expect(titles.first()).toHaveText('概率论.txt');
  await manage('概率论').click();
  await page.locator('.conversation-item').last().dragTo(page.locator('.conversation-item').first());
  await expect(titles.first()).toHaveText('人工智能.txt');
  await page.getByLabel('新建文件夹').click();
  await page.getByLabel('文件夹名称').fill('专业课程');
  await page.getByText('创建', {exact: true}).click();
  await manage('数字电路').click();
  await page.getByLabel('移至文件夹').selectOption({label: '专业课程'});
  const folder = page.locator('section[aria-label="专业课程"]');
  await expect(folder.locator('.conversation-title')).toHaveText('数字电路.txt');
  await manage('概率论').click();
  await page.getByText('置顶', {exact: true}).click();
  await expect(titles.first()).toHaveText('概率论.txt');
  await page.reload();
  await expect(sort).toHaveValue('manual');
  await expect(titles).toHaveText(['概率论.txt', '数字电路.txt', '人工智能.txt']);
  await page.getByLabel('搜索对话').fill('专业');
  await expect(titles).toHaveText('数字电路.txt');
  await page.getByLabel('搜索对话').clear();
  await manage('概率论').click();
  await page.getByText('取消置顶', {exact: true}).click();
  await page.locator('.conversation-item').filter({hasText:'人工智能'}).dragTo(folder.locator('.folder-heading'));
  await expect(folder.locator('.conversation-title')).toHaveCount(2);
  await page.getByLabel('管理文件夹 专业课程').click();
  await page.getByLabel('文件夹名称').fill('课程');
  await page.getByText('保存', {exact: true}).click();
  await page.getByLabel('管理文件夹 课程').click();
  await page.getByText('删除文件夹', {exact: true}).click();
  await expect(titles).toHaveText(['人工智能.txt', '概率论.txt', '数字电路.txt']);
  await sort.selectOption('recent');
  await sort.selectOption('manual');
  await expect(titles.last()).toHaveText('数字电路.txt');
  changeUser();
  await page.reload();
  await expect(page.locator('.account-trigger')).toContainText('another-user');
  await expect(sort).toHaveValue('recent');
  await expect(titles).toHaveCount(0);
});


test('touch users can move and pin a conversation without dragging', async ({page}) => {
  await prepare(page);
  await page.setViewportSize({ width: 375, height: 760 });
  await page.getByLabel('打开侧边栏').click();
  await page.getByLabel('对话排序').selectOption('manual');
  await page.getByLabel('管理对话 人工智能.txt').click();
  await page.getByText('下移', {exact: true}).click();
  await expect(page.locator('.conversation-title').first()).toHaveText('概率论.txt');
  await page.getByRole('button', { name: '置顶', exact: true }).click();
  await expect(page.locator('.conversation-title').first()).toHaveText('人工智能.txt');
  await page.getByLabel('新建文件夹').click();
  await page.getByLabel('文件夹名称').fill('期末复习');
  await page.getByText('创建', {exact: true}).click();
  await page.getByLabel('管理对话 数字电路.txt').click();
  await page.getByLabel('移至文件夹').selectOption({label: '期末复习'});
  const sidebar = page.locator('.sidebar');
  expect(await sidebar.evaluate(el => el.scrollWidth <= el.clientWidth)).toBeTruthy();
});
