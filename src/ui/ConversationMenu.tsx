import { useLayoutEffect, useRef, useState } from 'react';
import { IconArrowLeft, IconCheck, IconChevronRight, IconEdit, IconFolder, IconMore, IconPin, IconTrash } from './Icons.tsx';

type Props = {
  title: string;
  pinned: boolean;
  disabled: boolean;
  folders: { id: string; name: string }[];
  folder: string;
  onPin: () => void;
  onRename: (title: string) => void;
  onMove: (id: string) => void;
  onDelete: () => void;
};

export function ConversationMenu({ title, pinned, disabled, folders, folder, onPin, onRename, onMove, onDelete }: Props) {
  const [view, setView] = useState<'main' | 'rename' | 'folders' | null>(null);
  const [draft, setDraft] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const pinLabel = pinned ? '取消置顶' : '置顶';

  function close() {
    popup.current?.hidePopover();
    setView(null);
    trigger.current?.focus({ preventScroll: true });
  }

  // 使用浏览器顶层浮窗，避免被侧栏的滚动区域裁剪。
  useLayoutEffect(() => {
    const menu = popup.current, button = trigger.current;
    if (!view || !menu || !button) return;
    menu.showPopover();
    const rect = button.getBoundingClientRect();
    const left = Math.min(rect.left, window.innerWidth - menu.offsetWidth - 8);
    const top = rect.bottom + menu.offsetHeight + 12 <= window.innerHeight
      ? rect.bottom + 4 : rect.top - menu.offsetHeight - 4;
    menu.style.left = Math.max(8, left) + 'px';
    menu.style.top = Math.max(8, top) + 'px';
    const input = menu.querySelector('input');
    if (input) { input.focus(); input.select(); }
    else menu.querySelector('button')?.focus({ preventScroll: true });
    const dismiss = () => setView(null);
    const outside = (event: Event) => {
      if (!menu.contains(event.target as Node) && !button.contains(event.target as Node)) dismiss();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    const list = button.closest('nav');
    list?.addEventListener('scroll', dismiss);
    const resize = () => { if (!input) dismiss(); };
    window.addEventListener('resize', resize);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      list?.removeEventListener('scroll', dismiss);
      window.removeEventListener('resize', resize);
    };
  }, [view]);

  return <div className="conversation-tools" onKeyDown={event => {
    if (!view || event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (view === 'main') close(); else setView('main');
    }
  }}>
    <button type="button" className="row-pin" disabled={disabled} title={pinLabel} aria-label={`${pinLabel}对话 ${title}`} aria-pressed={pinned} onClick={onPin}><IconPin size={17}/></button>
    <button type="button" ref={trigger} className="conversation-more" disabled={disabled} aria-label={`管理对话 ${title}`} aria-expanded={!!view}
      onClick={() => view ? close() : setView('main')}>
      <IconMore size={18}/><span aria-hidden="true">更多</span>
    </button>
    {view && <div ref={popup} popover="manual" className="conversation-popup" role="group" aria-label="对话操作">
      {view === 'main' && <>
        <button type="button" onClick={() => { close(); onPin(); }}><IconPin/>{pinLabel}</button>
        <button type="button" onClick={() => { setDraft(title); setView('rename'); }}><IconEdit/>重命名</button>
        <button type="button" onClick={() => setView('folders')}><IconFolder/>移至文件夹<IconChevronRight size={15}/></button>
        <button type="button" className="delete-action" onClick={() => { close(); onDelete(); }}><IconTrash/>删除</button>
      </>}
      {view === 'folders' && <>
        <button type="button" onClick={() => setView('main')}><IconArrowLeft/>移至文件夹</button>
        {[{ id: '', name: '未分类' }, ...folders].map(f =>
          <button type="button" key={f.id} onClick={() => { close(); onMove(f.id); }}>
            <IconFolder/><span>{f.name}</span>{folder === f.id && <IconCheck/>}
          </button>)}
        {!folders.length && <small>可在侧栏点击「＋ 文件夹」创建分类</small>}
      </>}
      {view === 'rename' && <form onSubmit={event => {
        event.preventDefault();
        if (draft.trim()) { close(); onRename(draft.trim()); }
      }}>
        <label>重命名对话<input maxLength={80} value={draft} onChange={event => setDraft(event.target.value)}/></label>
        <div><button type="button" onClick={close}>取消</button><button type="submit" disabled={!draft.trim()}>保存</button></div>
      </form>}
    </div>}
  </div>;
}
