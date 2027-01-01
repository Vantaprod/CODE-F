export type NavItem = {
  href: string;
  label: string;
  icon: IconName;
  phase: 1 | 2 | 3 | 4 | 5;
  signature?: boolean;
};

export type NavGroup = { title: string; items: NavItem[] };

export type IconName =
  | 'grid' | 'globe' | 'candles' | 'brain' | 'flask' | 'terminal' | 'bolt'
  | 'shield' | 'wallet' | 'chart' | 'bell' | 'database' | 'gear' | 'link' | 'audit';

export const NAV: NavGroup[] = [
  {
    title: 'Command',
    items: [{ href: '/', label: 'Overview', icon: 'grid', phase: 2 }],
  },
  {
    title: 'Intelligence',
    items: [
      { href: '/intelligence', label: 'Global Intelligence', icon: 'globe', phase: 2, signature: true },
      { href: '/ai', label: 'AI Intelligence', icon: 'brain', phase: 2 },
      { href: '/notifications', label: 'Notifications', icon: 'bell', phase: 4 },
    ],
  },
  {
    title: 'Markets',
    items: [
      { href: '/markets', label: 'Markets', icon: 'candles', phase: 2, signature: true },
      { href: '/terminal', label: 'Trading Terminal', icon: 'terminal', phase: 2, signature: true },
      { href: '/autonomous', label: 'Autonomous Trading', icon: 'brain', phase: 5, signature: true },
      { href: '/execution', label: 'Execution', icon: 'bolt', phase: 3 },
    ],
  },
  {
    title: 'Quant',
    items: [
      { href: '/strategy-lab', label: 'Strategy Lab', icon: 'flask', phase: 2 },
      { href: '/performance', label: 'Performance', icon: 'chart', phase: 3 },
    ],
  },
  {
    title: 'Control',
    items: [
      { href: '/brokers', label: 'Brokers', icon: 'link', phase: 5, signature: true },
      { href: '/risk', label: 'Risk Management', icon: 'shield', phase: 3 },
      { href: '/portfolio', label: 'Portfolio', icon: 'wallet', phase: 3 },
    ],
  },
  {
    title: 'System',
    items: [
      { href: '/data-centre', label: 'Data Centre', icon: 'database', phase: 4 },
      { href: '/settings', label: 'Settings', icon: 'gear', phase: 4 },
      { href: '/audit', label: 'Audit Log', icon: 'audit', phase: 5 },
      { href: '/core-integration', label: 'XYROX Core Integration', icon: 'link', phase: 4 },
    ],
  },
];

export const ALL_NAV_ITEMS: NavItem[] = NAV.flatMap((g) => g.items);

export function findNavItem(pathname: string): NavItem | undefined {
  return ALL_NAV_ITEMS.find((i) => (i.href === '/' ? pathname === '/' : pathname.startsWith(i.href)));
}