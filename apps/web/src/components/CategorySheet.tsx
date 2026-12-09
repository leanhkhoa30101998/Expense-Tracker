import { useEffect, useId, useRef, useState } from 'react';
import {
  createCategorySchema,
  updateCategorySchema,
  type Category,
  type CreateCategoryInput,
} from '@expense-tracker/shared';
import { useIsMutating } from '@tanstack/react-query';
import { CategoryIcon, categoryIconNames } from './category-icons';
import { ResponsiveSheet } from './layout/ResponsiveSheet';
import { Button } from './ui/button';
import { useSaveCategory, useHideCategory } from '@/features/categories/api';
import { ApiError } from '@/lib/api-client';
import { vi } from '@/lib/i18n/vi';

export const categoryPalette = [
  '#8064b4',
  '#438568',
  '#bc7744',
  '#b45d85',
  '#497dad',
  '#b55656',
] as const;
function Confirmation({
  name,
  pending,
  error,
  onConfirm,
  onCancel,
}: {
  name: string;
  pending: boolean;
  error: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancel.current?.focus();
  }, []);
  return (
    <div className="delete-confirmation">
      <p>{vi.hideCategoryQuestion(name)}</p>
      <p className="delete-note">{vi.hideCategoryDescription}</p>
      {error && (
        <p role="alert" className="mutation-error">
          {vi.hideCategoryFailed}
        </p>
      )}
      <div className="confirm-actions">
        <Button type="button" variant="outline" ref={cancel} disabled={pending} onClick={onCancel}>
          {vi.cancel}
        </Button>
        <Button type="button" className="confirm-delete" disabled={pending} onClick={onConfirm}>
          {pending ? vi.hiding : vi.hideCategory}
        </Button>
      </div>
    </div>
  );
}
export function CategorySheet({
  open,
  type,
  category,
  hide = false,
  onClose,
  onSaved,
  returnFocusRef,
}: {
  open: boolean;
  type: CreateCategoryInput['type'];
  category?: Category;
  hide?: boolean;
  onClose: () => void;
  onSaved: (removed: boolean) => void;
  returnFocusRef: React.RefObject<HTMLElement | null>;
}) {
  const id = useId(),
    save = useSaveCategory(),
    deletion = useHideCategory(),
    writes = useIsMutating({ mutationKey: ['category-write'] });
  const [name, setName] = useState(category?.name ?? ''),
    [icon, setIcon] = useState(category?.icon ?? 'utensils'),
    [color, setColor] = useState<string | null>(category ? category.color : categoryPalette[0]);
  const [invalid, setInvalid] = useState(false);
  const busy = useRef(false);
  async function submit() {
    if (busy.current || writes) return;
    const input = category
      ? updateCategorySchema.safeParse({ name, icon, color })
      : createCategorySchema.safeParse({ type, name, icon, color });
    if (!input.success) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    busy.current = true;
    try {
      await save.mutateAsync({ ...(category ? { id: category.id } : {}), input: input.data });
      onSaved(false);
    } catch {
      /* Keep editable draft. */
    } finally {
      busy.current = false;
    }
  }
  async function confirmHide() {
    if (!category || busy.current || writes) return;
    busy.current = true;
    try {
      await deletion.mutateAsync(category.id);
      onSaved(true);
    } catch {
      /* Retry remains available. */
    } finally {
      busy.current = false;
    }
  }
  const pending = save.isPending || deletion.isPending;
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
      returnFocusRef={returnFocusRef}
      title={hide ? vi.hideCategory : category ? vi.editCategory : vi.addCategory}
      description={hide ? vi.hideCategoryDescription : vi.categoryFormDescription}
    >
      {hide && category ? (
        <Confirmation
          name={category.name}
          pending={pending}
          error={deletion.isError}
          onConfirm={() => {
            void confirmHide();
          }}
          onCancel={onClose}
        />
      ) : (
        <form
          className="transaction-edit-form category-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <fieldset disabled={pending}>
            <label htmlFor={`${id}-name`}>{vi.categoryName}</label>
            <input
              id={`${id}-name`}
              value={name}
              maxLength={100}
              onChange={(event) => setName(event.target.value)}
              aria-invalid={invalid}
              aria-describedby={invalid ? `${id}-error` : undefined}
            />
            {invalid && (
              <p role="alert" id={`${id}-error`} className="field-error">
                {vi.categoryNameInvalid}
              </p>
            )}
            <p className="create-category-label" id={`${id}-icons`}>
              {vi.categoryIcon}
            </p>
            <div role="group" aria-labelledby={`${id}-icons`} className="category-icon-picker">
              {categoryIconNames.map((value, index) => (
                <button
                  key={value}
                  type="button"
                  aria-label={vi.categoryIconLabels[index]}
                  aria-pressed={icon === value}
                  onClick={() => setIcon(value)}
                >
                  <CategoryIcon name={value} color={color} />
                </button>
              ))}
              {category && !categoryIconNames.some((value) => value === category.icon) && (
                <button
                  type="button"
                  aria-label={vi.currentIcon}
                  aria-pressed={icon === category.icon}
                  onClick={() => setIcon(category.icon)}
                >
                  <CategoryIcon name={category.icon} color={color} />
                </button>
              )}
            </div>
            <p className="create-category-label" id={`${id}-colors`}>
              {vi.categoryColor}
            </p>
            <div role="group" aria-labelledby={`${id}-colors`} className="category-color-picker">
              <button
                type="button"
                className="default-color"
                aria-label={vi.noColor}
                aria-pressed={color === null}
                onClick={() => setColor(null)}
              >
                ∅
              </button>
              {categoryPalette.map((value, index) => (
                <button
                  key={value}
                  type="button"
                  aria-label={vi.categoryColors[index]}
                  aria-pressed={color === value}
                  onClick={() => setColor(value)}
                >
                  <span style={{ backgroundColor: value }} />
                </button>
              ))}
            </div>
          </fieldset>
          {save.isError && (
            <p role="alert" className="mutation-error">
              {save.error instanceof ApiError && save.error.code === 'CATEGORY_NAME_CONFLICT'
                ? vi.categoryNameConflict
                : vi.categorySaveFailed}
            </p>
          )}
          <div className="create-actions">
            <Button type="submit" disabled={pending}>
              {save.isPending ? vi.saving : vi.saveCategory}
            </Button>
          </div>
        </form>
      )}
    </ResponsiveSheet>
  );
}
