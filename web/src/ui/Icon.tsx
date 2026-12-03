// Line icons from the approved design (24px grid, drawn with the text colour).
import type { ReactElement } from 'react';

const PATHS = {
  home: <><path d="M3.5 10.5 12 3.5l8.5 7"/><path d="M5.5 9v11h13V9"/><path d="M10 20v-5h4v5"/></>,
  users: <><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8"/><path d="M18 14.8c1.8.7 3 2.4 3.5 5.2"/></>,
  files: <><path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8z"/><path d="M14 3v5h5"/></>,
  sliders: <><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></>,
  plus: <><path d="M12 5v14M5 12h14"/></>,
  back: <><path d="M15 5l-7 7 7 7"/></>,
  close: <><path d="M6 6l12 12M18 6 6 18"/></>,
  check: <><path d="M5 12.5l4.5 4.5L19 7.5"/></>,
  in: <><path d="M17 7 7 17M7 9v8h8"/></>,
  out: <><path d="M7 17 17 7M9 7h8v8"/></>,
  search: <><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/></>,
  trash: <><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/></>,
  send: <><path d="M21 3 10 14"/><path d="M21 3l-7 18-4-7-7-4z"/></>,
  download: <><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></>,
  table: <><rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="M4 10h16M10 4v16"/></>,
  shield: <><path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6z"/></>,
  shieldok: <><path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6z"/><path d="m9 12 2 2 4-4"/></>,
  info: <><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8v.3"/></>,
  alert: <><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5.5M12 16v.3"/></>,
  eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/></>,
  eyeoff: <><path d="M3 3l18 18"/><path d="M10.6 5.6A9.7 9.7 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-3 3.7M6.6 6.6C4 8.3 2.5 12 2.5 12S6 18.5 12 18.5c1.9 0 3.5-.6 4.9-1.5"/><path d="M9.9 9.9a2.8 2.8 0 0 0 4.2 4.2"/></>,
  pencil: <><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></>,
  chevron: <><path d="m9 5 7 7-7 7"/></>,
  finger: <><path d="M12 11v4.5"/><path d="M8.5 12a3.5 3.5 0 0 1 7 0v2.5c0 2-.5 3.8-1.5 5.5"/><path d="M5.5 10.5a6.5 6.5 0 0 1 13 0V14"/><path d="M9.5 20c.6-1.5 1-3.3 1-5.5V12"/><path d="M7.5 5a8.5 8.5 0 0 1 9 0"/></>,
  sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/></>,
  moon: <><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></>,
  bell: <><path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></>,
  lock: <><rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/></>,
  text: <><path d="M4 18 9 6l5 12M5.8 14h6.4"/><path d="M15 18l3-7 3 7M15.9 16h4.2"/></>,
  paste: <><rect x="6" y="4.5" width="12" height="16.5" rx="2.5"/><path d="M9 4.5V3h6v1.5"/><path d="M9.5 11h5M9.5 14.5h5"/></>,
  help: <><circle cx="12" cy="12" r="8.5"/><path d="M9.8 9.5a2.3 2.3 0 0 1 4.4.8c0 1.6-2.2 2-2.2 3.3M12 16.5v.3"/></>,
  phone: <><rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18.5h2"/></>,
  calendar: <><rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M4 10h16M8.5 3v4M15.5 3v4"/></>,
  sms: <><path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/></>,
  cash: <><rect x="3" y="6.5" width="18" height="11" rx="2.5"/><circle cx="12" cy="12" r="2.5"/></>,
  clock: <><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></>,
} satisfies Record<string, ReactElement>;

export type IconName = keyof typeof PATHS;

/** size: normal 22px, s 18px, xs 14px. Hidden from screen readers; label the button instead. */
export function Icon({ name, size }: { name: IconName; size?: 's' | 'xs' }) {
  return (
    <svg className={'ic' + (size ? ' ic-' + size : '')} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {PATHS[name]}
    </svg>
  );
}
