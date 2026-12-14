import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Base({ size = 16, children, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export function IconExternalLink(props: IconProps) {
  return <Base {...props}><path d="M13 5h6v6m0-6-8 8"/><path d="M19 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/></Base>;
}

export function IconPlay(props: IconProps) {
  return <Base {...props}><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10 9 5 3-5 3Z"/></Base>;
}

export function IconPlus(props: IconProps) {
  return <Base {...props}><path d="M12 5v14M5 12h14" /></Base>;
}

export function IconClose(props: IconProps) {
  return <Base {...props}><path d="M18 6 6 18M6 6l12 12" /></Base>;
}

export function IconMenu(props: IconProps) {
  return <Base {...props}><path d="M4 7h16M4 12h16M4 17h16" /></Base>;
}

export function IconSidebar(props: IconProps) {
  return <Base {...props}><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M9 4v16" /></Base>;
}

export function IconSend(props: IconProps) {
  return <Base strokeWidth="2" {...props}><path d="M12 19V5M6 11l6-6 6 6" /></Base>;
}

export function IconStop(props: IconProps) {
  return (
    <Base strokeWidth="0" fill="currentColor" {...props}>
      <rect x="6" y="6" width="12" height="12" rx="2.5" />
    </Base>
  );
}

export function IconSun(props: IconProps) {
  return (
    <Base {...props}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2.5 12h2M19.5 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </Base>
  );
}

export function IconMoon(props: IconProps) {
  return <Base {...props}><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" /></Base>;
}

export function IconChevronRight(props: IconProps) {
  return <Base {...props}><path d="m9 6 6 6-6 6" /></Base>;
}

export function IconArrowDown(props: IconProps) {
  return <Base {...props}><path d="M12 5v14M6 13l6 6 6-6" /></Base>;
}

export function IconArrowLeft(props: IconProps) {
  return <Base {...props}><path d="M19 12H5M11 6l-6 6 6 6" /></Base>;
}

export function IconCopy(props: IconProps) {
  return (
    <Base strokeWidth="1.65" {...props}>
      <rect x="4" y="8" width="12" height="12" rx="2.5" />
      <path d="M8 8V6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2" />
    </Base>
  );
}

export function IconCheck(props: IconProps) {
  return <Base strokeWidth="2" {...props}><path d="m5 12 4.5 4.5L19 7" /></Base>;
}

export function IconEdit(props: IconProps) {
  return (
    <Base strokeWidth="1.65" {...props}>
      <path d="m15.5 4.5 4 4M4 20l4.5-1L20 7.5a2.8 2.8 0 0 0-4-4L4.5 15 4 20Z" />
    </Base>
  );
}

export function IconPaperclip(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M21 11.5l-8.7 8.7a5 5 0 0 1-7.1-7.1l9.2-9.2a3.5 3.5 0 0 1 5 5l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" />
    </Base>
  );
}

export function IconSearch(props: IconProps) {
  return (
    <Base {...props}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </Base>
  );
}

export function IconSource(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M6 3.5h8l4 4V20a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 5 20V5A1.5 1.5 0 0 1 6 3.5Z" />
      <path d="M14 3.5v4h4M8.5 12h7M8.5 16h5" />
    </Base>
  );
}

export function IconTool(props: IconProps) {
  return (
    <Base {...props}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 .92-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51.92H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </Base>
  );
}

export function IconBook(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v17H6.5A2.5 2.5 0 0 0 4 22V5.5Z" />
      <path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H12v17h5.5a2.5 2.5 0 0 1 2.5 2V5.5Z" />
    </Base>
  );
}

export function IconSettings(props: IconProps) {
  return <Base {...props}>
    <path d="M10 2h4l.6 2.6 2 .9 2.4-1.2 2.2 3.6-2 1.9v4.4l2 1.9-2.2 3.6-2.4-1.2-2 .9L14 22h-4l-.6-2.6-2-.9L5 19.7l-2.2-3.6 2-1.9V9.8l-2-1.9L5 4.3l2.4 1.2 2-.9Z"/>
    <circle cx="12" cy="12" r="3.5"/>
  </Base>;
}

export function IconLogout(props: IconProps) {
  return <Base {...props}><path d="M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5m-1-9h12m-5-5 5 5-5 5"/></Base>;
}

export function IconFolder(props: IconProps) {
  return <Base {...props}><path d="M2.5 6a2 2 0 0 1 2-2H10l2.5 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2Z"/></Base>;
}

export function IconPin(props: IconProps) {
  return <Base {...props}><path d="m14 3 7 7-2 1-4 4-1 5-10-10 5-1 4-4ZM9 15l-6 6"/></Base>;
}

export function IconMore(props: IconProps) {
  return <Base {...props}>{[4, 12, 20].map(cx => <circle key={cx} cx={cx} cy="12" r="1.7" fill="currentColor" stroke="none"/>)}</Base>;
}

export function IconTrash(props: IconProps) {
  return <Base {...props}><path d="M3 6h18M9 6V3h6v3M5 6l1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7"/></Base>;
}
