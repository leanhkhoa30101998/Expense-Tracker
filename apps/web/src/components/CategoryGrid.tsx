import {
  Beer,
  Scale,
  PlugZap,
  Gamepad2,
  HeartPulse,
  Dumbbell,
  PartyPopper,
  Sparkles,
  TrendingUp,
  Ellipsis,
  HandCoins,
  PiggyBank,
  CirclePlus,
  Circle,
  ShoppingBag,
  Utensils,
  Coffee,
  Car,
  House,
  Heart,
  GraduationCap,
  Gift,
  Wallet,
  BriefcaseBusiness,
  Banknote,
  ShoppingCart,
  Plane,
  Smartphone,
  Receipt,
  type LucideIcon,
} from 'lucide-react';
import type { Category } from '@expense-tracker/shared';
import { vi } from '@/lib/i18n/vi';

const icons: Record<string, LucideIcon> = {
  utensils: Utensils,
  car: Car,
  'shopping-bag': ShoppingBag,
  beer: Beer,
  coffee: Coffee,
  scale: Scale,
  'plug-zap': PlugZap,
  'gamepad-2': Gamepad2,
  house: House,
  plane: Plane,
  'heart-pulse': HeartPulse,
  dumbbell: Dumbbell,
  'party-popper': PartyPopper,
  sparkles: Sparkles,
  'trending-up': TrendingUp,
  ellipsis: Ellipsis,
  banknote: Banknote,
  gift: Gift,
  'hand-coins': HandCoins,
  'piggy-bank': PiggyBank,
  'circle-plus': CirclePlus,
  ShoppingBag,
  Utensils,
  Coffee,
  Car,
  House,
  Home: House,
  Heart,
  GraduationCap,
  Gift,
  Wallet,
  Briefcase: BriefcaseBusiness,
  BriefcaseBusiness,
  Banknote,
  ShoppingCart,
  Plane,
  Smartphone,
  Receipt,
};
export function CategoryGrid({
  categories,
  value,
  onChange,
  disabled = false,
  errorId,
}: {
  categories: Category[];
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  errorId?: string;
}) {
  return (
    <div
      className="category-grid"
      role="group"
      aria-label={vi.category}
      aria-describedby={errorId}
      aria-invalid={!!errorId}
    >
      {categories.map((category) => {
        const Icon = icons[category.icon] ?? Circle;
        return (
          <button
            key={category.id}
            type="button"
            disabled={disabled}
            className="category-choice"
            aria-pressed={value === category.id}
            onClick={() => onChange(category.id)}
          >
            <Icon aria-hidden="true" size={21} />
            <span>{category.name}</span>
          </button>
        );
      })}
    </div>
  );
}
