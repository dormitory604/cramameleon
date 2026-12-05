import { memo, useEffect, useId, useMemo, useRef } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import MarkdownIt from 'markdown-it';
import { footnote } from '@mdit/plugin-footnote';
import { katex } from '@mdit/plugin-katex';
import { tasklist } from '@mdit/plugin-tasklist';

const markdown = MarkdownIt({ html: false, linkify: true })
  .use(katex, { delimiters: 'all', throwOnError: false, logger: () => 'ignore' as const, trust: false })
  .use(footnote)
  .use(tasklist, { containerClass: 'contains-task-list' });

// 历史里的题板记录是本机附注；模型偶尔会把它原样抄进回答（JSON 转义后公式也会坏掉），展示时去掉。
export function stripQuizRecords(text: string): string {
  return text
    .replace(/(?:〔系统附注[^〕]*〕\s*)?题目记录[：:]\s*\{[\s\S]*?\}\s*用户作答[：:][^\n]*/g, '')
    .replace(/(?:〔系统附注[^〕]*〕\s*)?题目记录[：:]\s*\{[^\n]*/g, '')
    .replace(/〔系统附注[^〕]*〕/g, '')
    .trimEnd();
}

markdown.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
  if (env?.inline) return '';
  tokens[index].attrSet('target', '_blank');
  tokens[index].attrSet('rel', 'noopener noreferrer');
  return renderer.renderToken(tokens, index, options);
};
markdown.renderer.rules.link_close = (tokens, index, options, env, renderer) =>
  env?.inline ? '' : renderer.renderToken(tokens, index, options);
const renderFootnoteRef = markdown.renderer.rules.footnote_ref!;
markdown.renderer.rules.footnote_ref = (tokens, index, options, env, renderer) =>
  env?.inline ? '' : renderFootnoteRef(tokens, index, options, env, renderer);
markdown.renderer.rules.table_open = (tokens, index, options, _env, renderer) =>
  '<div class="md-table">' + renderer.renderToken(tokens, index, options);
markdown.renderer.rules.table_close = (tokens, index, options, _env, renderer) =>
  renderer.renderToken(tokens, index, options) + '</div>';

const defaultFence = markdown.renderer.rules.fence;
const defaultCodeBlock = markdown.renderer.rules.code_block;
function wrapCodeBlock(rendered: string, inline?: boolean) {
  if (inline) return rendered;
  return `<div class="md-code-block">${rendered}<button type="button" class="md-code-copy" aria-label="复制代码" title="复制代码">复制</button></div>`;
}
markdown.renderer.rules.fence = (tokens, index, options, env, renderer) =>
  wrapCodeBlock(defaultFence ? defaultFence(tokens, index, options, env, renderer) : renderer.renderToken(tokens, index, options), Boolean(env?.inline));
markdown.renderer.rules.code_block = (tokens, index, options, env, renderer) =>
  wrapCodeBlock(defaultCodeBlock ? defaultCodeBlock(tokens, index, options, env, renderer) : renderer.renderToken(tokens, index, options), Boolean(env?.inline));

export const Markdown = memo(function Markdown({ text, inline = false, streaming = false, className = '' }: { text: string; inline?: boolean; streaming?: boolean; className?: string }) {
  const docId = useId();
  const timers = useRef<Map<HTMLElement, ReturnType<typeof setTimeout>>>(new Map());
  useEffect(() => () => {
    for (const timer of timers.current.values()) clearTimeout(timer);
    timers.current.clear();
  }, []);
  // Quiz markup lives inside headings, paragraphs and buttons. Render only phrasing content there.
  const markup = useMemo(() => ({
    __html: inline ? markdown.renderInline(text, { inline }) : markdown.render(text, { docId }),
  }), [text, inline, docId]);
  function handleClick(event: ReactMouseEvent<HTMLElement>) {
    if (inline) return;
    const button = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>('.md-code-copy');
    if (!button) return;
    const code = button.closest('.md-code-block')?.querySelector('pre code')?.textContent;
    if (code === null || code === undefined) return;
    void navigator.clipboard.writeText(code).then(() => {
      const existing = timers.current.get(button);
      if (existing) clearTimeout(existing);
      button.textContent = '已复制';
      button.setAttribute('aria-label', '已复制代码');
      button.classList.add('copied');
      const timer = setTimeout(() => {
        timers.current.delete(button);
        if (!button.isConnected) return;
        button.textContent = '复制';
        button.setAttribute('aria-label', '复制代码');
        button.classList.remove('copied');
      }, 1800);
      timers.current.set(button, timer);
    }).catch(() => { /* 剪贴板不可用时静默降级 */ });
  }
  const Tag = inline ? 'span' : 'div';
  return <Tag
    className={`markdown ${inline ? 'inline' : ''} ${streaming ? 'streaming' : ''} ${className}`}
    onClick={inline ? undefined : handleClick}
    dangerouslySetInnerHTML={markup}
  />;
});
