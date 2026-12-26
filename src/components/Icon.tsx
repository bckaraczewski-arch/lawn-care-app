const PATHS = {
  home: 'M3 11l9-7 9 7M5 10v10h14V10',
  calendar: 'M3 5h18v16H3zM3 10h18M8 3v4M16 3v4',
  users: 'M9 11.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5M16 4.5a3.5 3.5 0 010 7M18 14.8c1.9.7 3.1 2.6 3.5 5.2',
  team: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c1-4 4.2-6 8-6s7 2 8 6',
  message: 'M4 5h16v11H9l-5 4z',
  settings: 'M12 15a3 3 0 100-6 3 3 0 000 6zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9L7 7M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1',
  route: 'M6 21a2 2 0 100-4 2 2 0 000 4zM18 7a2 2 0 100-4 2 2 0 000 4zM8 19h8a3 3 0 000-6H8a3 3 0 010-6h8',
  navigate: 'M3 11l18-8-8 18-2-8z',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z',
  camera: 'M4 7h3l2-3h6l2 3h3v12H4zM12 16.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7z',
  check: 'M5 12l5 5L20 7',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  chevronLeft: 'M15 18l-6-6 6-6',
  chevronRight: 'M9 18l6-6-6-6',
  logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h11',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4',
  map: 'M12 21s-7-6.2-7-11a7 7 0 0114 0c0 4.8-7 11-7 11zM12 12.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z',
  cloud: 'M7 18a4 4 0 01-.5-8A6 6 0 0118 9a4.5 4.5 0 01-1 9z',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3',
  skip: 'M5 5l10 7-10 7zM19 5v14',
  play: 'M7 4l13 8-13 8z',
  inbox: 'M3 13l3-8h12l3 8v6H3zM3 13h5l1 2h6l1-2h5',
  send: 'M4 12l16-8-6 16-2-6z',
  bell: 'M6 16V11a6 6 0 0112 0v5l1.5 2h-15zM10 21h4',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  brush: 'M4 20c3 0 5-1 5-4a2.5 2.5 0 00-5 0c0 2 0 3-1 4zM8.5 13.5L19 3l2 2-10.5 10.5',
  toggle: 'M8 6h8a6 6 0 010 12H8A6 6 0 018 6zM16 14.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z',
  list: 'M4 6h16M4 12h16M4 18h16',
  text: 'M5 7V5h14v2M12 5v14M9 19h6',
  receipt: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  leaf: 'M5 19c0-9 6-14 15-14 0 9-5 15-14 15M5 19l7-7',
} as const

export type IconName = keyof typeof PATHS

/** Icons drawn with open lines: the tab bar thickens these when active instead of filling them. */
const OUTLINE = new Set<IconName>(['route', 'phone', 'calendar', 'inbox', 'plus', 'receipt'])

export default function Icon({ name, size = 20, strokeWidth = 1.75, label }: { name: IconName; size?: number; strokeWidth?: number; label?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={label ? undefined : true}
      role={label ? 'img' : undefined}
      aria-label={label}
      className={OUTLINE.has(name) ? 'icon outline' : 'icon'}
    >
      <path d={PATHS[name]} />
    </svg>
  )
}
