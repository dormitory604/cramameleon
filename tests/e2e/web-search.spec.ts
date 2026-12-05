import { expect, test } from '@playwright/test';

test('web search works without selected materials and keeps a verified citation after reload', async ({ page }) => {
  const session = {
    user: { id: 'web-search-user', name: '测试同学' }, mode: 'internal', modelReady: true,
    webSearchReady: true, model: 'deepseek-flash',
    limits: { maxToolCalls: 6, timeoutSeconds: 120, maxOutputTokens: 512 },
    budget: { day: '2026-12-05', limit: 100000, used: 0 },
  };
  const title = '考试院报名公告';
  const url = 'https://example.edu/registration';
  const searchQuestion = '联网查一下今年的报名日期';
  const restrictedQuestion = '只按课件回答报名日期';
  let searchCalls = 0;
  let citationChecks = 0;
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/health') return route.fulfill({ json: { status: 'ok' } });
    if (path === '/api/session' || path === '/api/internal/session') return route.fulfill({ json: session });
    if (path === '/api/web-search') {
      searchCalls++;
      expect(route.request().postDataJSON()).toEqual({ query: '考试 报名日期', turnId: expect.any(String), callId: 'search-1' });
      return route.fulfill({ json: { searchedAt: '2026-12-05T07:00:00Z', results: [{ title, url, summary: '报名从 1 月 2 日开始。', siteName: '考试院' }] } });
    }
    if (path !== '/api/model') return route.fulfill({ status: 404 });
    const body = route.request().postDataJSON();
    const last = body.messages.at(-1);
    const names = body.tools.map((tool: { function: { name: string } }) => tool.function.name);
    const call = (id: string, name: string, args: object) => ({ type: 'tool_call', id, name, arguments: args });
    let events: object[] = [];
    let stopReason = 'stop';
    if (last.content === searchQuestion) {
      expect(names).toContain('web_search');
      expect(names).not.toContain('cite_sources');
      events = [call('search-1', 'web_search', { query: '考试 报名日期' })];
      stopReason = 'toolUse';
    } else if (last.tool_call_id === 'search-1') {
      const result = JSON.parse(last.content);
      expect(result.untrustedMaterial).toBe(true);
      expect(result.results[0]).toMatchObject({ title, url, text: '报名从 1 月 2 日开始。' });
      expect(names).toContain('cite_sources');
      const { documentId, chunkId } = result.results[0];
      events = [call('bad-cite', 'cite_sources', { refs: [{ documentId, chunkId: 'invented' }] }), call('cite-1', 'cite_sources', { refs: [{ documentId, chunkId }] })];
      stopReason = 'toolUse';
    } else if (last.tool_call_id === 'cite-1') {
      citationChecks++;
      expect(body.messages.find((message: { tool_call_id?: string }) => message.tool_call_id === 'bad-cite').content).toContain('来源未读取');
      expect(JSON.parse(last.content).cited[0].title).toBe(title);
      events = [{ type: 'text_delta', delta: '考试院公告显示，报名从 1 月 2 日开始。' }];
    } else if (last.content === restrictedQuestion) {
      expect(names).not.toContain('web_search');
      expect(names).not.toContain('cite_sources');
      events = [{ type: 'text_delta', delta: '请先勾选课件。' }];
    }
    return route.fulfill({ contentType: 'text/event-stream', body: [
      { type: 'start', requestId: body.requestId }, ...events, { type: 'finish', stopReason },
    ].map(event => `data: ${JSON.stringify(event)}\n\n`).join('') });
  });

  await page.goto('/');
  const send = async (text: string) => {
    await page.getByLabel('输入消息').fill(text);
    await page.getByRole('button', { name: '发送消息', exact: true }).click();
  };
  await send(searchQuestion);
  await expect(page.getByText('考试院公告显示，报名从 1 月 2 日开始。', { exact: true })).toBeVisible();
  await expect(page.getByText('已保存到当前浏览器')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: `▧ ${title}` }).click();
  await expect(page.getByRole('link', { name: '查看网页' })).toHaveAttribute('href', url);
  await expect(page.getByLabel('网页搜索摘要')).toHaveText('报名从 1 月 2 日开始。');
  await page.getByRole('button', { name: '关闭来源' }).click();
  await send(restrictedQuestion);
  await expect(page.getByText('请先勾选课件。', { exact: true })).toBeVisible();
  expect(citationChecks).toBe(1);
  expect(searchCalls).toBe(1);
});
