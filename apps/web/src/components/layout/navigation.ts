import { BookOpen, ChartNoAxesCombined, Wallet } from 'lucide-react';
import { vi } from '@/lib/i18n/vi';

export const navigation = [
  { to: '/wallets', label: vi.walletTab, icon: Wallet },
  { to: '/', label: vi.home, icon: BookOpen },
  { to: '/reports', label: vi.reports, icon: ChartNoAxesCombined },
] as const;
