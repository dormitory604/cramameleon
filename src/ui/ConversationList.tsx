import { useRef, useState } from 'react';
import { IconChevronRight, IconClose, IconFolder, IconPin, IconPlus, IconSearch } from './Icons.tsx';

type Conversation = { id: string; title: string; updatedAt: number; running: boolean; count: number };
type Folder = { id: string; name: string };
type Layout = {
  folders: Folder[];
  membership: Record<string, string>;
  pinned: string[];
  order: string[];
  sort: 'recent' | 'oldest' | 'manual';
};

const initial: Layout = { folders: [], membership: {}, pinned: [], order: [], sort: 'recent' };

function readLayout(key: string): Layout {
  try {
    const data = JSON.parse(localStorage.getItem(key) || 'null');
    if (Array.isArray(data?.folders) && data.folders.every((f: Folder) => typeof f?.name === 'string' && typeof f.id === 'string')
      && Array.isArray(data.order) && Array.isArray(data.pinned) && data.membership && typeof data.membership === 'object'
      && ['recent', 'oldest', 'manual'].includes(data.sort)) return data;
  } catch { /* 存储受限时仍可使用本次会话。 */ }
  return initial;
}

export function ConversationList({ userId, items, current, locked, disabled, onOpen, onDelete, relativeTime }: {
  userId: string;
  items: Conversation[];
  current: string;
  locked: boolean;
  disabled: boolean;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  relativeTime: (time: number) => string;
}) {
  const key = 'cramameleon.conversations.v1.' + userId;
  const [layout, setLayout] = useState(() => userId ? readLayout(key) : initial);
  const [temporary, setTemporary] = useState(false);
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [actions, setActions] = useState('');
  const [editing, setEditing] = useState<Folder | null>(null);
  const [target, setTarget] = useState('');
  const dragging = useRef('');
  const { folders, pinned, membership, sort } = layout;
  const filter = query.trim().toLowerCase();
  const manual = sort === 'manual' && !filter;

  function save(change: Partial<Layout>) {
    const next = { ...layout, ...change };
    setLayout(next);
    try { localStorage.setItem(key, JSON.stringify(next)); setTemporary(false); }
    catch { setTemporary(true); }
  }

  // 手动顺序独立于消息时间。首次切换时沿用当前顺序，后续新对话排在组首。
  const rank = new Map(layout.order.map((id, index) => [id, index]));
  const sorted = [...items];
  if (sort === 'oldest') sorted.sort((a, b) => a.updatedAt - b.updatedAt);
  if (sort === 'manual') sorted.sort((a, b) => (rank.get(a.id) ?? -1) - (rank.get(b.id) ?? -1));
  const byFolder = new Map(folders.map(folder => [folder.id, folder.name]));
  const groups = new Map<string, Conversation[]>([['pinned', []], ...folders.map(f => [f.id, []] as [string, Conversation[]]), ['', []]]);
  const pins = new Set(pinned);
  for (const item of sorted) {
    const folder = membership[item.id];
    if (filter && !item.title.toLowerCase().includes(filter) && !byFolder.get(folder)?.toLowerCase().includes(filter)) continue;
    const group = pins.has(item.id) ? 'pinned' : folder || '';
    (groups.get(group) ?? groups.get('')!).push(item);
  }

  function reorder(id: string, destination: string) {
    const order = sorted.map(item => item.id);
    const from = order.indexOf(id), to = order.indexOf(destination);
    if (!manual || from < 0 || to < 0 || from === to) return;
    order.splice(from, 1);
    order.splice(to, 0, id);
    save({ order });
  }

  function assign(id: string, folder: string) {
    if (!id) return;
    save({ membership: { ...membership, [id]: folder } });
    setCollapsed(collapsed.filter(value => value !== folder));
    setActions('');
  }

  function removeFolder(id: string) {
    save({ folders: folders.filter(f => f.id !== id),
      membership: Object.fromEntries(Object.entries(membership).filter(([, folder]) => folder !== id)) });
    setCollapsed(collapsed.filter(value => value !== ''));
    setEditing(null);
  }

  function removeItem(id: string) {
    const next = { ...membership };
    delete next[id];
    save({ membership: next, pinned: pinned.filter(value => value !== id), order: layout.order.filter(value => value !== id) });
    onDelete(id);
  }

  const invalid = !editing?.name.trim() || folders.some(f => f.id !== editing.id && f.name.toLowerCase() === editing.name.trim().toLowerCase());
  return <>
    <label className="conversation-search"><IconSearch size={18}/>
      <input className="search" type="search" placeholder="搜索对话" value={query} disabled={!userId} onChange={event => { setQuery(event.target.value); setActions(''); }} aria-label="搜索对话"/>
    </label>
    <div className="list-toolbar">
      <button type="button" aria-label="新建文件夹" disabled={disabled} onClick={() => { setEditing({ id: '', name: '' }); setQuery(''); setActions(''); }}>
        <IconPlus size={15}/>文件夹
      </button>
      <select aria-label="对话排序" disabled={disabled} value={sort} onChange={event => {
        const value = event.target.value as Layout['sort'];
        save({ sort: value, order: value === 'manual' && !layout.order.length ? sorted.map(item => item.id) : layout.order });
      }}>
        <option value="recent">最近更新</option><option value="oldest">最早更新</option><option value="manual">手动排序</option>
      </select>
    </div>
    {temporary && <div role="status" className="list-empty">无法保存分类，本次更改仅在当前页面有效。</div>}
    {editing && <form className="folder-editor" onKeyDown={event => {
      if (event.key === 'Escape') { event.stopPropagation(); setEditing(null); }
    }} onSubmit={event => {
      event.preventDefault();
      if (invalid) return;
      const name = editing.name.trim();
      save({ folders: editing.id ? folders.map(f => f.id === editing.id ? { ...f, name } : f) : [...folders, { id: crypto.randomUUID(), name }] });
      setEditing(null);
    }}>
      <input key={editing.id} autoFocus aria-label="文件夹名称" placeholder="文件夹名称" maxLength={32} value={editing.name} onChange={event => setEditing({ ...editing, name: event.target.value })}/>
      {invalid && editing.name.trim() && <span>已有同名文件夹</span>}
      <div>{editing.id && <button type="button" title="保留对话并移至未分类" onClick={() => removeFolder(editing.id)}>删除文件夹</button>}
        <button type="button" onClick={() => setEditing(null)}>取消</button><button disabled={invalid} type="submit">{editing.id ? '保存' : '创建'}</button>
      </div>
    </form>}
    <nav className="conversation-list" aria-label="对话分组">
      {userId && ![...groups.values()].some(group => group.length) && <div className="list-empty">{filter ? '没有匹配的对话' : '还没有对话'}</div>}
      {[...groups].map(([group, rows]) => {
        const folder = byFolder.get(group);
        const top = group === 'pinned';
        if (!rows.length && (filter || top || (!folder && !folders.length))) return null;
        const expanded = !!filter || !collapsed.includes(group);
        const label = top ? '置顶' : folder || (folders.length ? '未分类' : '对话');
        return <section className="conversation-group" key={group} aria-label={label}>
          <div className={'folder-heading' + (target === 'folder:' + group ? ' drop-target' : '')}
            onDragOver={event => {
              if (top || !dragging.current) return;
              event.preventDefault(); setTarget('folder:' + group);
            }} onDrop={event => {
              if (top || !dragging.current) return;
              event.preventDefault(); assign(dragging.current, group); dragging.current = ''; setTarget('');
            }}>
            <button type="button" aria-expanded={expanded} disabled={!!filter} onClick={() =>
              setCollapsed(expanded ? [...collapsed, group] : collapsed.filter(id => id !== group))}>
              <IconChevronRight size={13}/>{top ? <IconPin/> : folder && <IconFolder/>}<span>{label}</span><small>{rows.length}</small>
            </button>
            {folder && <button type="button" disabled={disabled} aria-label={`管理文件夹 ${folder}`} title="重命名或删除文件夹" onClick={() => setEditing({ id: group, name: folder })}>•••</button>}
          </div>
          {expanded && !rows.length && folder && <div className="folder-empty">拖入对话或通过「•••」移入</div>}
          {expanded && rows.map((item, index) => {
            const switchLocked = locked && item.id !== current;
            const id = item.id;
            const open = actions === id;
            return <div className="conversation-entry" key={id} onKeyDown={event => {
              if (event.key === 'Escape' && open) { event.stopPropagation(); setActions(''); event.currentTarget.querySelector<HTMLButtonElement>('.conversation-more')?.focus(); }
            }}>
              <div className={`conversation-item ${id === current ? 'active' : ''}${target === id ? ' drop-target' : ''}`}
                draggable={!disabled && (manual || !!folders.length)}
                onDragStart={event => { dragging.current = id; event.dataTransfer.setData('text/plain', id); event.dataTransfer.effectAllowed = 'move'; }}
                onDragEnd={() => { dragging.current = ''; setTarget(''); }}
                onDragOver={event => {
                  if (!manual || !rows.some(row => row.id === dragging.current)) return;
                  event.preventDefault(); setTarget(id);
                }}
                onDrop={event => {
                  if (!manual || !rows.some(row => row.id === dragging.current)) return;
                  event.preventDefault(); reorder(dragging.current, id); setTarget(''); dragging.current = '';
                }}>
                <button type="button" className="conversation-main" disabled={disabled || switchLocked}
                  title={switchLocked ? `${item.title}（当前正在生成或导入，完成后可切换）` : item.title} onClick={() => onOpen(id)}>
                  <span className="conversation-title">{item.running && <span className="running-dot"/>}<span>{item.title}</span></span>
                  <span className="conversation-meta">{relativeTime(item.updatedAt)} · {item.count} 条{top && byFolder.has(membership[id]) && <span>{byFolder.get(membership[id])}</span>}</span>
                </button>
                <button className="conversation-more" type="button" aria-label={`管理对话 ${item.title}`} aria-expanded={open} disabled={disabled} onClick={() => setActions(open ? '' : id)}>•••</button>
                <button type="button" className="conversation-delete" disabled={disabled} onClick={() => removeItem(id)} aria-label={`删除对话 ${item.title}`} title="删除"><IconClose size={14}/></button>
              </div>
              {open && <div className="conversation-actions">
                <button type="button" onClick={() => {
                  save({ pinned: top ? pinned.filter(value => value !== id) : [...pinned, id] });
                  setCollapsed(collapsed.filter(value => value !== (top ? membership[id] || '' : 'pinned')));
                  setActions('');
                }}><IconPin size={14}/>{top ? '取消置顶' : '置顶'}</button>
                {manual && <>
                  <button type="button" disabled={!index} onClick={() => reorder(id, rows[index - 1].id)}>上移</button>
                  <button type="button" disabled={index === rows.length - 1} onClick={() => reorder(id, rows[index + 1].id)}>下移</button>
                </>}
                <select aria-label="移至文件夹" value={membership[id] || ''} onChange={event => assign(id, event.target.value)}>
                  <option value="">未分类</option>{folders.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
              </div>}
            </div>;
          })}
        </section>;
      })}
    </nav>
  </>;
}
