import { useEffect, useRef, useState } from 'react';
import { IconCheck, IconCopy, IconEdit } from './Icons.tsx';

type Props = {
  text: string;
  createdAt?: number;
  onEdit?: () => void;
  editDisabled?: boolean;
  onCopyError: () => void;
};

export function MessageTools({ text, createdAt, onEdit, editDisabled, onCopyError }: Props) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const generation = useRef(0);
  useEffect(() => {
    setCopied(false);
    return () => { generation.current++; clearTimeout(timer.current); };
  }, [text]);
  async function copy() {
    const version = generation.current;
    try {
      await navigator.clipboard.writeText(text);
      if (version !== generation.current) return;
      clearTimeout(timer.current);
      setCopied(true);
      timer.current = setTimeout(() => setCopied(false), 1800);
    } catch { if (version === generation.current) onCopyError(); }
  }
  const date = createdAt === undefined ? null : new Date(createdAt);
  return <div className="message-tools" role="group" aria-label="消息操作">
    {date && Number.isFinite(date.getTime()) && <time dateTime={date.toISOString()} title={date.toLocaleString('zh-CN')}>
      {date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })}
    </time>}
    <button type="button" className="message-tool" disabled={!text} aria-label={copied ? '已复制' : '复制消息'} title={copied ? '已复制' : '复制'} onClick={() => void copy()}>
      {copied ? <IconCheck size={16}/> : <IconCopy size={16}/>}
    </button>
    {onEdit && <button type="button" className="message-tool" disabled={editDisabled} aria-label="编辑消息" title="编辑" onClick={onEdit}>
      <IconEdit size={16}/>
    </button>}
    <span className="sr-only" role="status">{copied ? '消息已复制到剪贴板' : ''}</span>
  </div>;
}
