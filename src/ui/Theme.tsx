import { useEffect, useState } from 'react';
import { IconMoon, IconSun } from './Icons.tsx';

export type ThemeChoice = 'light' | 'dark';
const KEY = 'cramameleon.theme';
const LABEL: Record<ThemeChoice, string> = { light: '浅色', dark: '深色' };

function readChoice(): ThemeChoice {
  try { return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'; }
  catch { return 'light'; }
}

// 外观偏好只属于当前浏览器，不进入学习会话；theme-init.js 在首帧前应用同一取值。
export function applyTheme(choice: ThemeChoice) {
  const root = document.documentElement;
  if (root.dataset.theme && root.dataset.theme !== choice) {
    root.classList.add('theme-switching');
    root.dataset.theme = choice;
    void root.offsetHeight;
    requestAnimationFrame(() => root.classList.remove('theme-switching'));
  } else {
    root.dataset.theme = choice;
  }
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', choice === 'dark' ? '#1b1a18' : '#fffbf5');
}

export function useTheme() {
  const [choice, setChoice] = useState<ThemeChoice>(readChoice);
  useEffect(() => {
    applyTheme(choice);
    try { localStorage.setItem(KEY, choice); } catch { /* 仅本次生效 */ }
  }, [choice]);
  return { choice, setChoice };
}

export function ThemeToggle({ choice, setChoice }: ReturnType<typeof useTheme>) {
  const next = choice === 'light' ? 'dark' : 'light';
  return <button type="button" className="icon-button theme-toggle" onClick={() => setChoice(next)}
    aria-label={`切换为${LABEL[next]}模式`} title={`当前为${LABEL[choice]}模式，点击切换为${LABEL[next]}模式`}>
    {choice === 'light' ? <IconSun size={15}/> : <IconMoon size={15}/>}
    <span>{LABEL[choice]}</span>
  </button>;
}
