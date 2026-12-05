import { useEffect, useRef, useState } from 'react';
import type { Source } from '../contracts/index.ts';
import { IconBook, IconExternalLink, IconPlay, IconSource } from './Icons.tsx';

type CoursePreview = { title?: string; thumbnail?: string; creator?: string; part?: string; playCount?: number; durationSeconds?: number };

function webDestination(source: Source): URL | undefined {
  if (!source.web || !source.url) return;
  try {
    const url = new URL(source.url);
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url;
  } catch { /* The saved source remains readable in the citation dialog. */ }
}

function coursePlatform(url: URL) {
  if (['www.bilibili.com', 'm.bilibili.com', 'bilibili.com'].includes(url.hostname) && url.pathname.startsWith('/video/')) return 'bilibili';
  if (['www.icourse163.org', 'icourse163.org'].includes(url.hostname) && url.pathname.startsWith('/course/')) return 'mooc';
}

const plays = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 });
function durationLabel(seconds: number | undefined): string | undefined {
  if (!seconds || !Number.isSafeInteger(seconds) || seconds < 1) return;
  const time = [Math.floor(seconds / 60) % 60, seconds % 60].map(value => String(value).padStart(2, '0'));
  return seconds >= 3600 ? `${Math.floor(seconds / 3600)}:${time.join(':')}` : time.join(':');
}

function WebSourceCard({ source, url, onInspect }: { source: Source; url: URL; onInspect: (source: Source) => void }) {
  const href = url.href;
  const platform = coursePlatform(url);
  const element = useRef<HTMLAnchorElement>(null);
  const [details, setDetails] = useState<{ href: string; value: CoursePreview }>();
  const [failedImage, setFailedImage] = useState<string>();
  useEffect(() => {
    if (!platform || !element.current) return;
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await fetch('/api/course-preview?' + new URLSearchParams({ url: href }), { signal: controller.signal });
        if (response.ok && response.status !== 204) {
          const value = await response.json() as CoursePreview;
          if (value && !controller.signal.aborted) setDetails({ href, value });
        }
      } catch { /* The original citation link is usable independently of the preview. */ }
    };
    if (typeof IntersectionObserver !== 'function') {
      void load();
      return () => controller.abort();
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        observer.disconnect();
        void load();
      }
    }, { rootMargin: '120px' });
    observer.observe(element.current);
    return () => { observer.disconnect(); controller.abort(); };
  }, [href, platform]);

  const preview = details?.href === href ? details.value : undefined;
  const thumbnail = typeof preview?.thumbnail === 'string' && preview.thumbnail.startsWith('https://') && preview.thumbnail !== failedImage ? preview.thumbnail : undefined;
  const platformName = platform === 'bilibili' ? '哔哩哔哩' : platform === 'mooc' ? '中国大学 MOOC' : source.web?.siteName || url.hostname;
  const title = preview?.title || (platform === 'bilibili' ? source.title.replace(/_哔哩哔哩_bilibili$/i, '') : source.title);
  const siteDetails = [
    preview?.creator && (platform === 'bilibili' ? `UP 主 ${preview.creator}` : preview.creator),
    typeof preview?.playCount === 'number' && preview.playCount >= 0 && `${plays.format(preview.playCount)}次播放`,
  ].filter(Boolean).join(' · ');
  const duration = durationLabel(preview?.durationSeconds);
  return <div className="web-source-card" data-platform={platform}>
    <a className="web-source-destination" href={href} target="_blank" rel="noopener noreferrer" ref={element}>
      <span className="web-source-cover">
        {thumbnail ? <img src={thumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailedImage(thumbnail)}/>
          : platform === 'bilibili' ? <IconPlay size={22}/> : platform === 'mooc' ? <IconBook size={22}/> : <IconSource size={20}/>}
        {duration && <span className="web-source-duration">{duration}</span>}
      </span>
      <span className="web-source-copy">
        <span className="web-source-platform">{platformName}</span>
        <strong className="web-source-title">{title}</strong>
        {preview?.part && <span className="web-source-part">{preview.part}</span>}
        {(siteDetails || !preview?.part && source.text) && <span className="web-source-meta">{siteDetails || source.text}</span>}
      </span>
      <IconExternalLink className="web-source-external" size={15}/>
    </a>
    <button type="button" className="web-source-inspect" onClick={() => onInspect(source)} aria-label={`查看引用摘要：${source.title}`} title="查看引用摘要"><IconSource size={15}/></button>
  </div>;
}

export function MessageSources({ sources, onInspect }: { sources: Source[]; onInspect: (source: Source) => void }) {
  const web: { source: Source; url: URL }[] = [];
  const materials: Source[] = [];
  for (const source of sources) {
    const url = webDestination(source);
    if (url) web.push({ source, url });
    else materials.push(source);
  }
  const key = (source: Source) => JSON.stringify([source.documentId, source.chunkId]);
  return <>
    {!!web.length && <div className="web-source-list">{web.map(({ source, url }) => <WebSourceCard key={key(source)} source={source} url={url} onInspect={onInspect}/>)}</div>}
    {!!materials.length && <div className="sources">{materials.map(source => <button type="button" key={key(source)} aria-label={`▧ ${source.title}`} onClick={() => onInspect(source)}><IconSource size={13}/><span>{source.title}</span></button>)}</div>}
  </>;
}
