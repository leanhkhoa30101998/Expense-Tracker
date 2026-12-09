import { CategoryIcon } from './category-icons';
import type { Category } from '@expense-tracker/shared';
import { vi } from '@/lib/i18n/vi';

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
        return (
          <button
            key={category.id}
            type="button"
            disabled={disabled}
            className="category-choice"
            aria-pressed={value === category.id}
            onClick={() => onChange(category.id)}
          >
            <CategoryIcon name={category.icon} color={category.color} />
            <span>{category.name}</span>
          </button>
        );
      })}
    </div>
  );
}
