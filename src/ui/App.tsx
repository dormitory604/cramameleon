import { ConversationList, useConversationPreferences } from './ConversationList.tsx';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { quizBoards } from '../contracts/index.ts';
import type { AgentAction, AppSession, ChatMessage, EntryConfig, Source } from '../contracts/index.ts';
import { MaterialComposer } from './Materials.tsx';
import { SourceViewer } from './SourceViewer.tsx';
import { MessageSources } from './MessageSources.tsx';
import { Markdown, stripQuizRecords } from './Markdown.tsx';
import { ThemeToggle, useTheme } from './Theme.tsx';
import { MessageTools } from './MessageTools.tsx';
import { MessageEditor } from './MessageEditor.tsx';
import { IconSettings, IconLogout, IconArrowLeft, IconArrowDown, IconBook, IconCheck, IconChevronRight, IconClose, IconMenu, IconPlus, IconSend, IconSidebar, IconStop, IconTool } from './Icons.tsx';
import { PiAgentAdapter } from '../agent/PiAgentAdapter.ts';
import { buildLearningHistory } from '../session/learningContext.ts';
import { useLocalRecords } from '../session/useLocalRecords.ts';
import { LEGACY_CONVERSATION_ID } from '../session/appStore.ts';
import { prepareMessageEdit } from '../session/messageEditing.ts';

const LOGO = import.meta.env.BASE_URL + 'logo-192.png';
const SIDEBAR_WIDTH_KEY = 'cramameleon.sidebarWidth';
const SIDEBAR_COLLAPSED_KEY = 'cramameleon.sidebarCollapsed';
const SIDEBAR_DEFAULT = 264;
const SIDEBAR_MIN = 200;
const SIDEBAR_MAX = 420;
const clampSidebarWidth = (width: number) => Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, Math.round(width)));

function readSidebarWidth(): number {
  try {
    const saved = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY));
    return Number.isFinite(saved) && saved >= SIDEBAR_MIN && saved <= SIDEBAR_MAX ? saved : SIDEBAR_DEFAULT;
  } catch { return SIDEBAR_DEFAULT; }
}
function readSidebarCollapsed(): boolean {
  try { return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1'; }
  catch { return false; }
}

// UI consumes business events only; the Agent owns model/tool scheduling.
type Health = { status: string; stats?: { active: number; requests: number; completed: number; cancelled: number } };
const statusText: Record<string, string> = { running: '运行中', completed: '已完成', cancelled: '已停止', failed: '失败', limited: '达到上限', interrupted: '已中断', waiting: '等待你的选择' };
// The Agent ends an output-limit run as failed; the UI labels it as reaching the
// limit (README) without rewriting the stored terminal status.
const displayStatus = (message: ChatMessage) => message.status === 'failed' && message.errorCode === 'MODEL_OUTPUT_LIMIT' ? 'limited' : message.status;
const recoveryErrors: Record<string, string> = {
  NETWORK_ERROR: '网络连接失败，请检查网络或 SSH 转发后重试。',
  MODEL_STREAM_INTERRUPTED: '回答传输中断，已保留收到的内容。请重试。',
  BUDGET_EXCEEDED: '今日模型额度不足，请等待北京时间次日额度恢复后重试。正在进行的请求也会占用额度。',
  TOTAL_BUDGET_EXCEEDED: '全站模型额度已用完，暂时无法继续提问。',
  CONCURRENCY_LIMIT: '当前请求过多或上一请求仍在结束，请稍后重试。',
  MODEL_NOT_CONFIGURED: '模型尚未配置，请联系维护者配置模型，然后点击“重新检查模型状态”；就绪后可重试原问题。',
};

// Select complete turns whose material scope is still available; visible records remain intact.
function scopedMessages(messages: ChatMessage[], conversationId: string, selectedIds: string[], retryUserId?: string): ChatMessage[] {
  const selected = new Set(selectedIds);
  const current = messages.filter(message => (message.conversationId ?? LEGACY_CONVERSATION_ID) === conversationId);
  // Older records have no turn scope. Treat their known citations as one scope,
  // including uncited follow-ups that may paraphrase those same materials.
  const legacyScope = [...new Set(current.filter(message => message.selectedMaterialIds === undefined)
    .flatMap(message => [...message.sources ?? [], ...quizBoards(message).flatMap(({ quiz }) => quiz.sources)].filter(source => !source.web).map(source => source.documentId)))];
  const compatible = (message: ChatMessage) => {
    const scope = message.selectedMaterialIds ?? legacyScope;
    // A turn stays usable while every material it saw is still selected; adding
    // materials keeps it, deselecting or removing one of its materials drops it.
    return scope.every(id => selected.has(id));
  };
  const result: ChatMessage[] = [];
  let user: ChatMessage | undefined;
  for (const message of current) {
    if (message.id === retryUserId) break;
    if (message.role === 'user') { user = message; continue; }
    if (!user) continue;
    if (compatible(user) && compatible(message)) result.push(user, message);
    user = undefined;
  }
  return result;
}

function relativeTime(time?: number) {
  if (!time) return '';
  const diff = Date.now() - time;
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  return `${Math.floor(diff / 86_400_000)} 天前`;
}

function AccountMenu({ session, theme, online, storage, disabled, onLogout }: {
  session: AppSession;
  theme: ReturnType<typeof useTheme>;
  online: boolean;
  storage: string;
  disabled: boolean;
  onLogout: () => void;
}) {
  const [panel, setPanel] = useState<'actions' | 'settings' | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  const { user, budget } = session;
  const id = user.id || user.name || '访客';
  const ratio = budget?.limit > 0 && Number.isFinite(budget.used) && budget.used >= 0
    ? Math.min(1, budget.used / budget.limit) : null;
  const percent = ratio === null ? '—' : ratio > 0 && ratio < .01 ? '<1%' : Math.floor(ratio * 100) + '%';

  useEffect(() => {
    if (!panel) return;
    first.current?.focus({ preventScroll: true });
    function dismiss(event: Event) {
      if (!root.current?.contains(event.target as Node)) setPanel(null);
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [panel]);

  return <div className="sidebar-footer" ref={root} onKeyDown={event => {
    if (panel && event.key === 'Escape') {
      event.stopPropagation();
      event.preventDefault();
      setPanel(null);
      trigger.current?.focus();
    }
  }}>
    <button className="account-trigger" type="button" ref={trigger} aria-expanded={!!panel}
      aria-label={`账户菜单，${id}，全站今日已用 ${percent}`} onClick={() => setPanel(panel ? null : 'actions')}>
      <span className="account-avatar" aria-hidden="true">{Array.from(user.name?.trim() || id)[0].toUpperCase()}</span>
      <strong title={id}>{id}</strong>
      <span className="account-percent" title="全站今日已用额度">{percent}</span>
    </button>
    {panel && <div className="account-popover" role="group" aria-label={panel === 'actions' ? '账户操作' : '设置'}>
      {panel === 'actions' ? <>
        <button className="account-action" type="button" ref={first} onClick={() => setPanel('settings')}><IconSettings size={18}/>设置<IconChevronRight size={15}/></button>
        {session.mode !== 'guest' && <button className="account-action" type="button" disabled={disabled} onClick={() => { setPanel(null); onLogout(); }}><IconLogout size={18}/>退出登录</button>}
      </> : <>
        <button className="account-action" type="button" ref={first} aria-label="返回账户菜单" onClick={() => setPanel('actions')}><IconArrowLeft size={17}/>设置</button>
        <div className="account-setting">外观<ThemeToggle {...theme}/></div>
        <div className="account-setting">全站今日已用<span>{percent}</span></div>
        <div className="account-details">{online ? '服务在线' : '后端待检查'}<br/>{storage}</div>
      </>}
    </div>}
    <span className="sr-only" role="status" aria-label="本机存储状态">{storage}</span>
  </div>;
}

export function App() {
  const theme = useTheme();
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [appSession, setAppSession] = useState<AppSession | null>(null);
  const [entryConfig, setEntryConfig] = useState<EntryConfig | null>(null);
  const authChannel=useRef<BroadcastChannel|null>(null);
  const [accessToken, setAccessToken] = useState('');
  const [importing, setImporting] = useState(false);
  const [health, setHealth] = useState<Health | null>(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [checkingReadiness, setCheckingReadiness] = useState(false);
  const [notice, setNotice] = useState('');
  const active = useRef<{ id: string; conversationId: string; controller: AbortController } | null>(null);
  const accessValid = useRef(false);
  const sessionGeneration = useRef(0);
  // Records stay owned by the session user across an expiry and are
  // replaced only when another user enters or the user exits.
  const { messages, setMessages, states, setStates, materials, setMaterials, conversationId, setConversationId, loaded, storageStatus, storageFailed, readFailed, retryStorage, flush, preserveRecovery } = useLocalRecords(appSession?.user.id, () => {
    // Invalidate before abort: even a late terminal event belongs to the old turn.
    detachActiveTurn();
  });
  const [leaving, setLeaving] = useState(false);
  const [editing, setEditing] = useState<{ id: string; trigger: HTMLElement | null } | null>(null);
  const [exitRisk, setExitRisk] = useState(false);
  const [source, setSource] = useState<Source | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed);
  const [sidebarWidth, setSidebarWidth] = useState(readSidebarWidth);
  const [resizingSidebar, setResizingSidebar] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const chat = useRef<HTMLElement>(null);
  const mobileMenuTrigger = useRef<HTMLButtonElement>(null);
  const resizeCleanup = useRef<(() => void) | null>(null);
  // Follow new output only while the learner is at the bottom; reading history pauses it.
  const following = useRef(true);
  const textarea = useRef<HTMLTextAreaElement>(null);

  const listUser = authenticated ? appSession?.user.id ?? '' : '';
  const preferences = useConversationPreferences(listUser);
  const { titles } = preferences.layout;
  const conversations = useMemo(() => {
    const map = new Map<string, { id: string; title: string; updatedAt: number; running: boolean; count: number; editArchive?: true }>();
    for (const id of Object.keys(states)) {
      map.set(id, { id, title: '', updatedAt: 0, running: false, count: 0 });
    }
    for (const [id, scope] of Object.entries(materials)) {
      if(scope.documents.length) map.set(id, { id, title: scope.documents[0].title, updatedAt: scope.documents[0].importedAt ?? 0, running: false, count: 0 });
    }
    for (const message of messages) {
      const id = message.conversationId ?? LEGACY_CONVERSATION_ID;
      const entry = map.get(id) ?? { id, title: '', updatedAt: 0, running: false, count: 0 };
      if (!entry.title && message.role === 'user') entry.title = message.text.slice(0, 40);
      entry.updatedAt = Math.max(entry.updatedAt, message.createdAt ?? 0);
      entry.running ||= message.status === 'running';
      if (message.editArchive) entry.editArchive = true;
      entry.count += 1;
      map.set(id, entry);
    }
    return [...map.values()].map(item => ({ ...item, title: titles?.[item.id] || (item.title || '新对话') + (item.editArchive ? ' · 编辑前版本' : '') })).sort((a, b) => b.updatedAt - a.updatedAt);
  }, [messages, materials, states, titles]);
  const current = authenticated ? messages.filter(message => (message.conversationId ?? LEGACY_CONVERSATION_ID) === conversationId) : [];
  const currentQuiz = [...current].reverse().find(message => quizBoards(message).length > 0);
  // The quiz stays current for followups until the learner moves on: it is the
  // latest turn, or later turns have not moved the learning state to another phase.
  const lastMessage = current.at(-1);
  const nextQuestionAvailable = !!currentQuiz && quizBoards(currentQuiz).every(board => board.revealed) && ['completed', 'waiting'].includes(currentQuiz.status ?? '')
    && ['completed', 'waiting'].includes(lastMessage?.status ?? '')
    && (lastMessage === currentQuiz || !['learning', 'scope'].includes(states[conversationId]?.phase ?? ''));
  const canRun = authenticated && loaded && appSession?.modelReady && !busy && !importing && !leaving && !editing;
  const currentTitle = (authenticated && conversations.find(item => item.id === conversationId)?.title) || '新对话';
  const sourceDocument = source ? materials[conversationId]?.documents.find(d=>d.id===source.documentId) : undefined;
  useEffect(() => { setEditing(null); }, [appSession?.user.id, conversationId, authenticated]);

  async function refreshHealth() {
    try { const response = await fetch('/api/health'); if (!response.ok) throw new Error(); setHealth(await response.json()); }
    catch { setHealth(null); }
  }
  function detachActiveTurn() {
    const running = active.current;
    active.current = null;
    running?.controller.abort();
    setBusy(false);
    return running;
  }
  function revokeAccess() {
    sessionGeneration.current++;
    accessValid.current = false;
    setAuthenticated(false);
    setNotice(appSession?.mode==='old-site'?'应用会话已失效，请从破壁计划重新进入。本机学习记录会保留。':'应用会话已失效，请通过内部访问口令重新进入。本机学习记录会保留。');
    const running = detachActiveTurn();
    if (running) {
      updateMessage(running.id, message => ({ ...message, status: 'failed', errorCode: 'AUTH_REQUIRED', error: '应用会话已失效，请重新进入后重试。' }));
    }
    setSource(null);
  }
  async function refreshSession(initial = false, recheck = false) {
    if (!initial && !accessValid.current) return;
    const generation = ++sessionGeneration.current;
    const userId = appSession?.user.id;
    try {
      const response = await fetch('/api/session');
      const data = response.ok ? await response.json() as AppSession : null;
      if (generation !== sessionGeneration.current) return;
      if(response.status===401&&initial&&!userId){setAuthenticated(false);return;}
      if(response.status===403&&initial&&!userId){setAuthenticated(false);setNotice('当前账号暂不可进入，请重新通过破壁计划授权或联系项目维护者。');return;}
      if (response.status === 401 || response.status===403 || data && userId && data.user.id !== userId) { revokeAccess(); return; }
      if (!data) throw new Error();
      setAppSession(data);
      if(data.mode==='internal')setEntryConfig({mode:'internal'});
      if (recheck) setNotice(data.modelReady ? '模型已就绪，可点击重试继续原问题。' : '模型仍未配置，请联系维护者配置后再次检查。');
      if (initial) { accessValid.current = true; setAuthenticated(true); }
    } catch {
      if (generation !== sessionGeneration.current) return;
      setNotice('无法连接后端，请稍后重试。');
    }
  }
  async function recheckReadiness() {
    if (checkingReadiness || busy) return;
    setCheckingReadiness(true);
    setNotice('');
    try { await refreshSession(false, true); }
    finally { setCheckingReadiness(false); }
  }
  useEffect(() => {
    void refreshHealth();
    const entryError=new URLSearchParams(location.search).get('entryError');
    if(entryError){setNotice(entryError==='ENTRY_NOT_ALLOWED'?'当前账号暂不可进入，请重新通过破壁计划授权或联系项目维护者。':entryError==='OLD_SITE_UNAVAILABLE'?'暂时无法连接破壁计划，请稍后重新进入。':'本次进入授权未完成，请从破壁计划重新进入。');history.replaceState(null,'',location.pathname);}
    void refreshSession(true);
    return () => { sessionGeneration.current++; active.current?.controller.abort(); };
  }, []);
  useEffect(()=>{
    if(authenticated!==false||entryConfig?.mode==='internal')return;
    const controller=new AbortController();
    void fetch('/api/auth/config',{signal:controller.signal}).then(async r=>{if(!r.ok)throw new Error();const entry:EntryConfig=await r.json();if(!['internal','old-site'].includes(entry.mode))throw new Error();setEntryConfig(entry);}).catch(()=>{if(!controller.signal.aborted)setNotice('暂时无法确认进入方式，请刷新页面重试。');});
    return()=>controller.abort();
  },[authenticated]);
  useEffect(()=>{
    if(appSession?.mode!=='old-site'||!authenticated)return;
    const userId=appSession.user.id;const channel=new BroadcastChannel('cramameleon-auth');authChannel.current=channel;
    channel.onmessage=event=>{if(event.data?.type==='signed-out'||event.data?.type==='identity'&&event.data.userId!==userId){preserveRecovery();revokeAccess();setAppSession(null);setInput('');setImporting(false);setNotice('账号已在其他页面切换或退出，请刷新后继续。');}};
    channel.postMessage({type:'identity',userId});return()=>{channel.close();authChannel.current=null;};
  },[appSession?.user.id,authenticated]);
  useEffect(() => {
    // A user change or exit resets transient UI; a same-user expiry keeps it.
    detachActiveTurn();
    setImporting(false); setInput(''); setSource(null); setExitRisk(false);
  }, [appSession?.user.id]);
  useEffect(() => {
    try { localStorage.setItem(SIDEBAR_WIDTH_KEY, String(sidebarWidth)); } catch { /* 仅本次生效 */ }
  }, [sidebarWidth]);
  useEffect(() => {
    try { localStorage.setItem(SIDEBAR_COLLAPSED_KEY, sidebarCollapsed ? '1' : '0'); } catch { /* 仅本次生效 */ }
  }, [sidebarCollapsed]);
  useEffect(() => () => { resizeCleanup.current?.(); }, []);
  useEffect(() => {
    if (!sidebarOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setSidebarOpen(false);
      requestAnimationFrame(() => mobileMenuTrigger.current?.focus());
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sidebarOpen]);
  useEffect(() => { following.current = true; setShowScrollBottom(false); }, [conversationId]);
  useLayoutEffect(() => {
    const el = chat.current;
    if (el && following.current) {
      el.scrollTop = el.scrollHeight;
      setShowScrollBottom(false);
    }
  }, [messages, conversationId]);
  useEffect(() => {
    const el = textarea.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [input, conversationId, authenticated]);

  async function authorize() {
    if (authBusy) return;
    const generation = ++sessionGeneration.current;
    setAuthBusy(true); setNotice('');
    try {
      const response = await fetch('/api/internal/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accessToken }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || '授权失败');
      if (generation !== sessionGeneration.current) return;
      try { await flush(); }
      catch {
        if (generation !== sessionGeneration.current) return;
        if (appSession && appSession.user.id !== data.user.id) {
          setNotice('授权已成功，但原用户的记录未保存，暂时无法切换用户。请用原用户口令重新进入并保留此页面，待本机存储恢复后再切换。');
          return;
        }
      }
      if (generation !== sessionGeneration.current) return;
      accessValid.current = true;
      setAppSession(data); setAccessToken('');
      setAuthenticated(true);
    } catch (error) { setNotice(error instanceof Error ? error.message : '授权失败，请重试。'); }
    finally { setAuthBusy(false); }
  }
  async function logout(exitAnyway = false) {
    if (leaving || busy || importing) return;
    setLeaving(true); setNotice('');
    try {
      if (exitAnyway) preserveRecovery();
      else {
        try { await flush(); }
        catch { setExitRisk(true); return; }
      }
      const response = await fetch('/api/logout', { method: 'POST',headers:{'X-Cram-User':appSession?.user.id??''} });
      if (!response.ok && response.status !== 401) throw new Error('退出失败');
      sessionGeneration.current++; accessValid.current = false;
      setAuthenticated(false); setAppSession(null); setSource(null); setExitRisk(false);
      authChannel.current?.postMessage({type:'signed-out'});
    } catch { setNotice('退出失败，请稍后重试。'); }
    finally { setLeaving(false); }
  }
  function updateMessage(id: string, change: (message: ChatMessage) => ChatMessage) {
    setMessages(previous => previous.map(message => message.id === id ? change(message) : message));
  }
  async function run(text: string, retryMessage?: ChatMessage, action?: AgentAction, editMessage?: ChatMessage) {
    if (!text.trim() || !accessValid.current || !authenticated || importing || leaving || active.current || !loaded || !appSession?.modelReady || editing && !editMessage) return;
    let edit: ReturnType<typeof prepareMessageEdit> | undefined;
    if (editMessage) {
      try { edit = prepareMessageEdit(messages, conversationId, editMessage.id, text); }
      catch (error) { setNotice(error instanceof Error ? error.message : '消息无法编辑'); return; }
    }
    sessionGeneration.current++;
    const id = crypto.randomUUID();
    const controller = new AbortController();
    const now = Date.now();
    const userMessageId = edit?.message.id ?? retryMessage?.replyTo ?? crypto.randomUUID();
    const documents = (materials[conversationId]?.documents ?? []).filter(d => materials[conversationId]?.selectedIds.includes(d.id));
    const selectedMaterialIds = documents.map(d => d.id);
    // Filter by material scope, then project quiz records within the history budget.
    const history = buildLearningHistory(scopedMessages(edit?.prefix ?? messages, conversationId, selectedMaterialIds, retryMessage ? userMessageId : undefined), conversationId);
    const initialState = edit ? edit.message.learningStateBefore ?? { preferences: '', progress: '' } : states[conversationId] ?? { preferences: '', progress: '' };
    let modelNotConfigured = false;
    following.current = true;
    setShowScrollBottom(false);
    active.current = { id, conversationId, controller }; setBusy(true); if (!edit) setInput(''); setNotice(''); setEditing(null);
    if (edit) {
      const { archiveId } = edit;
      setStates(previous => ({ ...previous, [archiveId]: previous[conversationId] ?? { preferences: '', progress: '' }, [conversationId]: initialState }));
      setMaterials(previous => ({ ...previous, [archiveId]: previous[conversationId] ?? { documents: [], selectedIds: [] } }));
      setSource(null);
    }
    setMessages(previous => [...(edit
      ? [...previous.filter(m => (m.conversationId ?? LEGACY_CONVERSATION_ID) !== conversationId), ...edit.archived, ...edit.prefix]
      : previous.filter(m => m.id !== retryMessage?.id).map(m => m.id === userMessageId ? { ...m, selectedMaterialIds } : m)),
      ...(!retryMessage ? [{ ...(edit?.message ?? { id: userMessageId, role: 'user' as const, conversationId, createdAt: now }), text: text.trim(), selectedMaterialIds, learningStateBefore: initialState }] : []),
      { id, replyTo: userMessageId, role: 'assistant', text: '', status: 'running', logs: [], modelRequests: 0, toolCalls: 0, conversationId, createdAt: now + 1, selectedMaterialIds }]);
    try {
      for await (const event of new PiAgentAdapter(appSession).run({ sessionId: conversationId, turnId: id, action: retryMessage ? { type: 'retry', text, userMessageId } : action ?? { type: 'send', text }, history, documents, state: initialState, signal: controller.signal })) {
        if (active.current?.id !== id || event.turnId !== id || event.sessionId !== conversationId) continue;
        if (controller.signal.aborted && event.type !== 'done') continue;
        if (event.type === 'state_update') { setStates(previous => ({ ...previous, [conversationId]: event.state })); continue; }
        if (event.type === 'error' && ['AUTH_REQUIRED','SESSION_CHANGED','ENTRY_NOT_ALLOWED'].includes(event.code)) { revokeAccess(); continue; }
        if (event.type === 'error' && event.code === 'MODEL_NOT_CONFIGURED') {
          modelNotConfigured = true;
          setAppSession(previous => previous ? { ...previous, modelReady: false } : previous);
        }
        updateMessage(id, message => {
          switch (event.type) {
            case 'text_delta': return { ...message, text: message.text + event.delta };
            case 'text_reset': return { ...message, text: event.text };
            case 'tool_status': return { ...message, logs: [...message.logs ?? [], event.message], modelRequests: (message.modelRequests ?? 0) + Number(event.category === 'model' && event.status === 'started'), toolCalls: (message.toolCalls ?? 0) + Number(event.category === 'tool' && event.status === 'started') };
            case 'quiz_ready': return { ...message, quizzes: [...quizBoards(message), { quiz: event.quiz }] };
            case 'sources_ready': return { ...message, sources: event.sources };
            case 'error': return { ...message, error: recoveryErrors[event.code] ?? event.message, errorCode: event.code };
            case 'done': return { ...message, status: event.status };
            default: return message;
          }
        });
      }
    } catch (error) {
      if (active.current?.id === id) updateMessage(id, message => ({ ...message, status: controller.signal.aborted ? 'cancelled' : 'failed', error: controller.signal.aborted ? undefined : error instanceof Error ? error.message : '运行失败' }));
    } finally {
      if (active.current?.id === id) {
        active.current = null; setBusy(false);
        void refreshHealth();
        if (!modelNotConfigured) void refreshSession();
      }
    }
  }
  function revealQuiz(messageId: string, quizId: string, selectedOption?: string) {
    updateMessage(messageId, message => ({ ...message, quizzes: quizBoards(message).map(board =>
      board.quiz.id === quizId && !board.revealed ? { ...board, selectedOption, revealed: true } : board) }));
  }
  function startSidebarResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || sidebarCollapsed) return;
    event.preventDefault();
    resizeCleanup.current?.();
    const startX = event.clientX;
    const startWidth = sidebarWidth;
    const handle = event.currentTarget;
    try { handle.setPointerCapture(event.pointerId); } catch { /* 忽略不支持的指针捕获 */ }
    setResizingSidebar(true);
    const onMove = (move: PointerEvent) => {
      setSidebarWidth(clampSidebarWidth(startWidth + (move.clientX - startX)));
    };
    const finish = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      resizeCleanup.current = null;
      setResizingSidebar(false);
    };
    resizeCleanup.current = finish;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  }
  function scrollToBottom() {
    following.current = true;
    setShowScrollBottom(false);
    chat.current?.scrollTo({ top: chat.current.scrollHeight, behavior: 'smooth' });
  }
  function moveQuiz(messageId: string, offset: number, quizEl?: Element | null) {
    updateMessage(messageId, message => {
      const boards = quizBoards(message);
      const index = Math.min(boards.length - 1, Math.max(0, message.activeQuizIndex ?? 0));
      if (offset > 0 && !boards[index]?.revealed) return message;
      return { ...message, activeQuizIndex: Math.max(0, Math.min(boards.length - 1, index + offset)) };
    });
    if (!quizEl) return;
    requestAnimationFrame(() => {
      const container = chat.current;
      if (!container || !quizEl.isConnected) return;
      const box = quizEl.getBoundingClientRect();
      const area = container.getBoundingClientRect();
      if (box.top < area.top + 8) {
        quizEl.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }
    });
  }
  function nextQuestion() {
    if (nextQuestionAvailable) void run('请出下一题。', undefined, { type: 'next_question' });
  }
  function stop() {
    const running = detachActiveTurn();
    if (!running) return;
    updateMessage(running.id, message => ({ ...message, status: 'cancelled' }));
  }
  function retry(message: ChatMessage) {
    const index = current.findIndex(item => item.id === message.id);
    const prompt = message.replyTo ? current.find(item => item.id === message.replyTo) : current[index - 1];
    if (prompt?.role === 'user') void run(prompt.text, { ...message, replyTo: prompt.id });
  }
  function cancelEdit() {
    const trigger = editing?.trigger;
    setEditing(null);
    requestAnimationFrame(() => { if (trigger?.isConnected) trigger.focus(); });
  }
  function newConversation() {
    if (busy || importing || leaving || !loaded) return;
    setConversationId(crypto.randomUUID()); setInput(''); setNotice(''); setSource(null); setSidebarOpen(false);
    setTimeout(() => textarea.current?.focus(), 0);
  }
  function openConversation(id: string) {
    if (busy || importing || leaving || !loaded) return;
    setConversationId(id); setNotice(''); setSource(null); setSidebarOpen(false);
  }
  function deleteConversation(id: string) {
    if (leaving || !loaded) return;
    if (active.current?.conversationId === id) detachActiveTurn();
    if (id === conversationId) setImporting(false);
    setMessages(previous => previous.filter(message => (message.conversationId ?? LEGACY_CONVERSATION_ID) !== id));
    setStates(previous => { const next = { ...previous }; delete next[id]; return next; });
    setMaterials(previous => { const next = { ...previous }; delete next[id]; return next; });
    setSource(null);
    if (id === conversationId) setConversationId(crypto.randomUUID());
  }

  if(authenticated===false&&entryConfig?.mode!=='internal')return <div className="auth-screen"><div className="auth-theme-toggle"><ThemeToggle {...theme}/></div><section className="auth-card"><img src={LOGO} alt="" className="brand-mark"/><h1>Cramameleon</h1><p>使用破壁计划账号进入学习空间</p>{entryConfig?.oldSiteAccessMode==='beta'&&<p role="status">当前为内测模式，仅开放给获邀账号。</p>}{notice&&<div role="alert" className="notice"><span className="notice-text">{notice}</span><button type="button" className="notice-dismiss" aria-label="关闭提示" title="关闭提示" onClick={() => setNotice('')}><IconClose size={14}/></button></div>}{entryConfig?.mode==='old-site'?<a className="primary-button entry-link" href={entryConfig.oldSiteEntryUrl}>从破壁计划进入</a>:<p role="status">正在确认进入方式…</p>}<small>学习记录保存在当前浏览器，按账号隔离。</small></section></div>;
  return <div
    className={`app${sidebarOpen ? ' sidebar-open' : ''}${sidebarCollapsed ? ' sidebar-collapsed' : ''}${resizingSidebar ? ' sidebar-resizing' : ''}`}
    style={{ '--sidebar-w': `${sidebarWidth}px` } as CSSProperties}
  >
    <aside className="sidebar" aria-label="会话列表">
      <div className="sidebar-header">
        <div className="brand"><img className="brand-mark" src={LOGO} alt=""/><span>Cramameleon</span></div>
        <button type="button" className="icon-button mobile-only" onClick={() => { setSidebarOpen(false); requestAnimationFrame(() => mobileMenuTrigger.current?.focus()); }} aria-label="关闭侧边栏" title="关闭侧边栏"><IconClose size={18}/></button>
      </div>
      <button type="button" className="new-chat" onClick={newConversation} disabled={!authenticated || busy || importing || leaving || !loaded}><IconPlus size={16}/><span>新对话</span></button>
      <ConversationList key={`list:${listUser}`} userId={listUser} preferences={preferences}
        items={authenticated ? conversations : []} current={conversationId} locked={busy || importing}
        disabled={!authenticated || leaving || !loaded} onOpen={openConversation} onDelete={deleteConversation} relativeTime={relativeTime}/>
      {authenticated && appSession && <AccountMenu key={appSession.user.id} session={appSession} theme={theme}
        online={health?.status === 'ok'} storage={storageFailed ? '本机记录需要处理' : storageStatus}
        disabled={busy || importing || leaving} onLogout={() => { setSidebarOpen(false); void logout(); }}/>}
      <div
        className="sidebar-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="调整侧边栏宽度"
        aria-valuenow={sidebarWidth}
        aria-valuemin={SIDEBAR_MIN}
        aria-valuemax={SIDEBAR_MAX}
        tabIndex={sidebarCollapsed ? -1 : 0}
        title="拖动调整宽度，双击恢复默认"
        onPointerDown={startSidebarResize}
        onDoubleClick={() => setSidebarWidth(SIDEBAR_DEFAULT)}
        onKeyDown={event => {
          if (event.key === 'ArrowLeft') { event.preventDefault(); setSidebarWidth(w => clampSidebarWidth(w - 16)); }
          else if (event.key === 'ArrowRight') { event.preventDefault(); setSidebarWidth(w => clampSidebarWidth(w + 16)); }
          else if (event.key === 'Home' || event.key === '0') { event.preventDefault(); setSidebarWidth(SIDEBAR_DEFAULT); }
        }}
      />
    </aside>
    <div className="sidebar-scrim" onClick={() => setSidebarOpen(false)}/>

    <main className="main">
      <header className="topbar">
        <button ref={mobileMenuTrigger} type="button" className="icon-button mobile-only" onClick={() => setSidebarOpen(true)} aria-label="打开侧边栏" title="打开侧边栏"><IconMenu size={18}/></button>
        <button
          type="button"
          className="icon-button desktop-only"
          onClick={() => setSidebarCollapsed(collapsed => !collapsed)}
          aria-label={sidebarCollapsed ? '展开侧边栏' : '收起侧边栏'}
          aria-expanded={!sidebarCollapsed}
          title={sidebarCollapsed ? '展开侧边栏' : '收起侧边栏'}
        >
          <IconSidebar size={17}/>
        </button>
        <div className="topbar-title"><strong title={currentTitle}>{currentTitle}</strong></div>
        <ThemeToggle {...theme}/>
      </header>

      {authenticated && (states[conversationId]?.course || states[conversationId]?.chapter || states[conversationId]?.progress) && <div className="learning-progress" aria-label="学习位置"><div className="learning-progress-inner">{(states[conversationId]?.course || states[conversationId]?.chapter) && <strong className="learning-progress-head"><IconBook size={14}/>{[states[conversationId]?.course, states[conversationId]?.chapter].filter(Boolean).join(' · ')}</strong>}{states[conversationId]?.progress && <span>{states[conversationId]?.progress}</span>}</div></div>}
      <div className="chat-stage">
        <section
          ref={chat}
          className="chat"
          aria-label="聊天记录"
          aria-live="polite"
          onScroll={event => {
            const el = event.currentTarget;
            const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
            following.current = distance < 48;
            const away = distance > 120;
            setShowScrollBottom(previous => previous === away ? previous : away);
          }}
        >
          <div className={`chat-inner${!current.length ? ' is-empty' : ''}`}>
            {!current.length && <div className="empty">
              <div className="empty-icon"><img src={LOGO} alt=""/></div>
              <h2>今天想学点什么？</h2>
              <p>提问、理解概念、系统复习或者做题，都可以直接说。</p>
            </div>}
            {current.map((message, index) => {
              const boards = quizBoards(message);
              const activeQuizIndex = Math.min(boards.length - 1, Math.max(0, message.activeQuizIndex ?? 0));
              const sources = [...new Map([...(message.sources ?? []), ...boards.flatMap(({ quiz }) => quiz.sources)].map(item => [JSON.stringify([item.documentId, item.chunkId]), item])).values()];
              return message.role === 'user'
              ? <article key={message.id} className="msg user"><div className={`user-message${editing?.id === message.id ? ' editing' : ''}`}>
                {editing?.id === message.id
                  ? <MessageEditor text={message.text} disabled={busy || importing || leaving || !loaded || !appSession?.modelReady} onCancel={cancelEdit} onSend={text => void run(text, undefined, undefined, message)}/>
                  : <div className="bubble">{message.text}</div>}
                <MessageTools text={message.text} createdAt={message.createdAt} editDisabled={!canRun} onEdit={() => setEditing({ id: message.id, trigger: document.activeElement instanceof HTMLElement ? document.activeElement : null })} onCopyError={() => setNotice('浏览器未允许复制，请手动选择文字。')}/>
              </div></article>
              : <article key={message.id} className="msg assistant">
                <div className="msg-head"><img className="brand-mark small" src={LOGO} alt=""/>{message.status && message.status !== 'completed' && <span className={`run-status ${displayStatus(message)}`}>{statusText[displayStatus(message)!]}</span>}</div>
                {!!message.logs?.length && <details className="tool-block">
                  <summary><span className="tool-icon"><IconTool size={13}/></span><span>工具调用</span><span className="tool-count">{message.modelRequests ?? 0} 次模型请求 · {message.toolCalls ?? 0} 次工具调用</span><span className="tool-chevron"><IconChevronRight size={13}/></span></summary>
                  <ol>{message.logs.map((log, logIndex) => <li key={logIndex}>{log}</li>)}</ol>
                </details>}
                {message.text ? <Markdown className="msg-text" text={message.role === 'assistant' ? stripQuizRecords(message.text) : message.text} streaming={message.status === 'running'}/> : message.status === 'running' && <div className="thinking"><span/><span/><span/></div>}
                {message.error && <div role="alert" className="error-card">{message.error}</div>}
                {boards.slice(activeQuizIndex, activeQuizIndex + 1).map(({ quiz, selectedOption, revealed }) => {
                  const hasPrev = activeQuizIndex > 0;
                  const hasNext = Boolean(revealed && activeQuizIndex < boards.length - 1);
                  return <div key={quiz.id} className="quiz">
                    <div className="quiz-top"><span>第 {activeQuizIndex + 1}/{boards.length} 道题</span><span>{quiz.origin === 'generated' ? '自编' : quiz.origin === 'adapted' ? '改编' : '真题'} · 单选题</span></div>
                    <h3><Markdown inline text={quiz.question}/></h3>
                    <div className="quiz-options">{quiz.options.map(option => {
                      const isCorrect = option.id === quiz.correctOptionId;
                      const isPicked = option.id === selectedOption;
                      return <button
                        key={option.id}
                        type="button"
                        disabled={!!revealed || leaving}
                        className={`quiz-option${revealed ? (isCorrect ? ' correct' : isPicked ? ' incorrect' : '') : ''}${revealed && isPicked ? ' selected' : ''}`}
                        onClick={() => revealQuiz(message.id, quiz.id, option.id)}
                      >
                        <span className="option-key">{option.id}</span>
                        <Markdown inline text={option.text}/>
                        {revealed && isCorrect && <span className="option-status ok" aria-hidden="true">{isPicked && <span className="option-picked-tag">已选</span>}<IconCheck size={15}/></span>}
                        {revealed && isPicked && !isCorrect && <span className="option-status bad" aria-hidden="true"><span className="option-picked-tag">已选</span><IconClose size={14}/></span>}
                      </button>;
                    })}</div>
                    {revealed
                      ? <div className="quiz-feedback"><strong className={!selectedOption ? undefined : selectedOption === quiz.correctOptionId ? 'ok' : 'bad'}>{!selectedOption ? `正确答案：${quiz.correctOptionId}` : selectedOption === quiz.correctOptionId ? '回答正确' : `回答错误，正确答案：${quiz.correctOptionId}`}</strong>{quiz.options.map(option => <p key={option.id}><b>{option.id}.</b> <Markdown inline text={option.explanation}/></p>)}</div>
                      : <div className="quiz-hint"><span>选择一个选项后显示答案与解析。</span><button type="button" className="quiz-reveal-btn" disabled={leaving} onClick={() => revealQuiz(message.id, quiz.id)}>看答案</button></div>}
                    {(hasPrev || hasNext) && <div className="quiz-nav">
                      {hasPrev && <button type="button" className="action-btn" disabled={leaving} onClick={event => moveQuiz(message.id, -1, event.currentTarget.closest('.quiz'))}>上一道</button>}
                      {hasNext && <button type="button" className="action-btn action-primary" disabled={leaving} onClick={event => moveQuiz(message.id, 1, event.currentTarget.closest('.quiz'))}>下一道</button>}
                    </div>}
                  </div>;
                })}
                {!!sources.length && <MessageSources sources={sources} onInspect={setSource}/>}
                {message.status !== 'running' && <div className="msg-actions">
                  {index === current.length - 1 && nextQuestionAvailable && <button type="button" className="action-btn action-primary" disabled={!canRun} onClick={nextQuestion}>下一题</button>}
                  {index === current.length - 1 && !boards.length && message.status === 'completed' && states[conversationId]?.phase === 'learning' && <button type="button" className="action-btn action-primary" disabled={!canRun} onClick={() => void run('请继续讲。', undefined, { type: 'continue' })}>继续学习</button>}
                  {index === current.length - 1 && ['cancelled', 'failed', 'interrupted', 'limited'].includes(message.status ?? '') && <button type="button" className="action-btn" disabled={!canRun} onClick={() => retry(message)}>重试</button>}
                  <MessageTools text={stripQuizRecords(message.text)} createdAt={message.createdAt} onCopyError={() => setNotice('浏览器未允许复制，请手动选择文字。')}/>
                </div>}
              </article>;
            })}
          </div>
        </section>
        {showScrollBottom && current.length > 0 && <button type="button" className="scroll-bottom-btn" aria-label="回到底部" title="回到底部" onClick={scrollToBottom}><IconArrowDown size={14}/><span>回到底部</span></button>}
      </div>

      <footer className="composer-wrap">
        {notice && <div role="alert" className="notice"><span className="notice-text">{notice}</span><button type="button" className="notice-dismiss" aria-label="关闭提示" title="关闭提示" onClick={() => setNotice('')}><IconClose size={14}/></button></div>}
        {authenticated === null && (notice
          ? <button className="primary-button" type="button" onClick={() => { setNotice(''); void refreshSession(true); }}>重新连接</button>
          : <div role="status" className="composer-hint">正在连接学习空间…</div>)}
        {authenticated === false && <form className="composer access-form" onSubmit={event => { event.preventDefault(); if (accessToken && !authBusy) void authorize(); }}>
          <input className="search" type="password" autoComplete="current-password" aria-label="内部访问口令" placeholder="输入内部访问口令" value={accessToken} onChange={event => setAccessToken(event.target.value)}/>
          <button className="primary-button" type="submit" disabled={authBusy || !accessToken}>{authBusy ? '授权中…' : '进入学习空间'}</button>
        </form>}
        {authenticated && <>
        {storageFailed && <div role="alert" className="notice"><span className="notice-text">{storageStatus}</span><span className="notice-actions"><button type="button" onClick={retryStorage}>{readFailed ? '重试读取' : '重试保存'}</button></span></div>}
        {!appSession?.modelReady && <div role="alert" className="notice"><span className="notice-text">模型尚未配置，请联系维护者配置模型，然后点击“重新检查模型状态”；就绪后可重试原问题。此检查不会调用模型。</span><span className="notice-actions"><button type="button" disabled={checkingReadiness || busy} onClick={() => void recheckReadiness()}>{checkingReadiness ? '正在检查模型状态…' : '重新检查模型状态'}</button></span></div>}
        {exitRisk && storageFailed && <div role="alert" className="notice"><span className="notice-text">保存失败。仍然退出可能丢失未保存的修改；退出前会尽量保留当前用户的本机恢复副本。可重试保存，或自行选择仍然退出。</span><span className="notice-actions"><button type="button" disabled={busy || importing || leaving} onClick={() => void logout(true)}>仍然退出（可能丢失修改）</button><button type="button" disabled={leaving} onClick={() => setExitRisk(false)}>继续编辑</button></span></div>}
        <MaterialComposer
          session={loaded?appSession:null}
          key={`${appSession?.user.id}:${conversationId}`}
          scope={materials[conversationId] ?? { documents: [], selectedIds: [] }}
          disabled={busy || importing || leaving || !loaded}
          onBusy={setImporting}
          onSource={setSource}
          onChange={scope => setMaterials(previous => ({ ...previous, [conversationId]: scope }))}
          onSubmit={() => void run(input)}
          actions={busy
            ? <button className="stop-button" type="button" onClick={stop} aria-label="停止" title="停止"><IconStop size={13}/></button>
            : <span className="send-control">
                <button className="send-button" type="submit" disabled={!input.trim() || !canRun} aria-label="发送消息" aria-describedby="send-help"><IconSend size={16}/></button>
                <span id="send-help" role="tooltip">Enter 发送 · Shift + Enter 换行</span>
              </span>}
        >
          <label className="sr-only" htmlFor="message-input">输入消息</label>
          <textarea ref={textarea} id="message-input" maxLength={8000} rows={1} placeholder="输入问题，或试试“考考我”" value={loaded ? input : ''} disabled={!canRun} onChange={event => setInput(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void run(input); } }}/>
        </MaterialComposer>
        </>}
      </footer>
    </main>

    {authenticated && source && loaded && <SourceViewer source={source} document={sourceDocument} onClose={()=>setSource(null)}/>}
  </div>;
}
