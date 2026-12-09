import { useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useIsMutating } from '@tanstack/react-query';
import {
  DndContext,
  MouseSensor,
  TouchSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  closestCenter,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  sortableKeyboardCoordinates,
  arrayMove,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowLeft, GripVertical, Plus, Pencil, EyeOff } from 'lucide-react';
import type { Category, CreateCategoryInput } from '@expense-tracker/shared';
import { useCategories, useOrderCategories } from '@/features/categories/api';
import { CategoryIcon } from '@/components/category-icons';
import { CategorySheet } from '@/components/CategorySheet';
import { AsyncState } from '@/components/AsyncState';
import { Button } from '@/components/ui/button';
import { vi } from '@/lib/i18n/vi';

function SortableCategory({
  category,
  disabled,
  onEdit,
  onHide,
}: {
  category: Category;
  disabled: boolean;
  onEdit: (target: HTMLElement) => void;
  onHide: (target: HTMLElement) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: category.id, disabled });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`managed-category${isDragging ? ' is-dragging' : ''}`}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        className="category-drag-handle"
        aria-label={vi.reorderCategory(category.name)}
        disabled={disabled}
        {...attributes}
        aria-roledescription={vi.categorySortableDescription}
        {...listeners}
      >
        <GripVertical aria-hidden="true" size={19} />
      </button>
      <span className="managed-category-icon">
        <CategoryIcon name={category.icon} color={category.color} />
      </span>
      <span className="managed-category-name">{category.name}</span>
      <button
        type="button"
        className="category-row-action"
        disabled={disabled}
        aria-label={vi.editCategoryLabel(category.name)}
        onClick={(event) => onEdit(event.currentTarget)}
      >
        <Pencil aria-hidden="true" size={17} />
      </button>
      <button
        type="button"
        className="category-row-action category-hide-action"
        disabled={disabled}
        aria-label={vi.hideCategoryLabel(category.name)}
        onClick={(event) => onHide(event.currentTarget)}
      >
        <EyeOff aria-hidden="true" size={17} />
      </button>
    </li>
  );
}
export function Categories() {
  const query = useCategories(),
    order = useOrderCategories(),
    writes = useIsMutating({ mutationKey: ['category-write'] });
  const [type, setType] = useState<CreateCategoryInput['type']>('EXPENSE');
  const rows = (query.data?.categories ?? []).filter(
    (category) => category.type === type && !category.archivedAt,
  );
  const [editor, setEditor] = useState<{
      id: number;
      type: CreateCategoryInput['type'];
      category?: Category;
      hide?: boolean;
    } | null>(null),
    [open, setOpen] = useState(false);
  const generation = useRef(0),
    returnFocus = useRef<HTMLElement | null>(null),
    heading = useRef<HTMLHeadingElement>(null),
    ordering = useRef(false);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  function edit(target: HTMLElement, category?: Category, hide = false) {
    generation.current++;
    returnFocus.current = target;
    setEditor({ id: generation.current, type, ...(category ? { category } : {}), hide });
    setOpen(true);
  }
  function close(removed = false) {
    generation.current++;
    if (removed || !returnFocus.current?.isConnected) returnFocus.current = heading.current;
    setOpen(false);
  }
  async function finishDrag({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id || ordering.current || writes) return;
    const from = rows.findIndex((row) => row.id === active.id),
      to = rows.findIndex((row) => row.id === over.id);
    if (from < 0 || to < 0) return;
    ordering.current = true;
    try {
      await order.mutateAsync(arrayMove(rows, from, to).map((row) => row.id));
    } catch {
      /* Server snapshot remains visible and is refreshed on settlement. */
    } finally {
      ordering.current = false;
    }
  }
  return (
    <div className="categories-page">
      <Link to="/settings" className="categories-back">
        <ArrowLeft aria-hidden="true" size={16} />
        {vi.backSettings}
      </Link>
      <section className="categories-intro">
        <div>
          <p className="section-eyebrow">{vi.manageCategories}</p>
          <h2 ref={heading} tabIndex={-1}>
            {vi.categoriesIntroduction}
          </h2>
          <p>{vi.manageCategoriesDescription}</p>
        </div>
        <Button
          className="category-add"
          disabled={!!writes}
          onClick={(event) => edit(event.currentTarget)}
        >
          <Plus aria-hidden="true" size={19} />
          {vi.addCategory}
        </Button>
      </section>
      <section className="categories-panel">
        <div className="categories-tabs" role="group" aria-label={vi.transactionType}>
          {(['EXPENSE', 'INCOME'] as const).map((value) => (
            <button
              type="button"
              key={value}
              aria-pressed={type === value}
              disabled={!!writes}
              onClick={() => {
                setType(value);
                order.reset();
              }}
            >
              {value === 'EXPENSE' ? vi.expense : vi.income}
            </button>
          ))}
        </div>
        {query.isPending ? (
          <AsyncState kind="loading" title={vi.loadingCategories} />
        ) : query.isError && !query.data ? (
          <AsyncState
            kind="error"
            title={vi.categoriesFailed}
            onRetry={() => {
              void query.refetch();
            }}
          />
        ) : rows.length === 0 ? (
          <AsyncState
            kind="empty"
            title={vi.emptyCategories}
            description={vi.emptyCategoriesDescription}
          />
        ) : (
          <>
            <p className="categories-sort-hint">{vi.categoriesHint}</p>
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={(event) => {
                void finishDrag(event);
              }}
              accessibility={{
                screenReaderInstructions: { draggable: vi.dragInstructions },
                announcements: {
                  onDragStart: ({ active }) =>
                    vi.categoryPicked(rows.find((row) => row.id === active.id)?.name ?? ''),
                  onDragOver: () => vi.categoryMoved,
                  onDragEnd: () => vi.categoryDropped,
                  onDragCancel: () => vi.categoryDragCanceled,
                },
              }}
            >
              <SortableContext
                items={rows.map((row) => row.id)}
                strategy={verticalListSortingStrategy}
              >
                <ul className="managed-categories">
                  {rows.map((category) => (
                    <SortableCategory
                      key={category.id}
                      category={category}
                      disabled={!!writes || query.isFetching}
                      onEdit={(target) => edit(target, category)}
                      onHide={(target) => edit(target, category, true)}
                    />
                  ))}
                </ul>
              </SortableContext>
            </DndContext>
          </>
        )}
        {order.isPending && (
          <p role="status" className="categories-feedback">
            {vi.orderSaving}
          </p>
        )}
        {order.isError && (
          <p role="alert" className="categories-feedback mutation-error">
            {vi.orderFailed}
          </p>
        )}
        {query.isError && query.data && (
          <div role="alert" className="categories-feedback">
            <p>{vi.categoriesFailed}</p>
            <Button
              variant="outline"
              onClick={() => {
                void query.refetch();
              }}
            >
              {vi.retry}
            </Button>
          </div>
        )}
      </section>
      {editor && (
        <CategorySheet
          key={editor.id}
          open={open}
          type={editor.type}
          {...(editor.category ? { category: editor.category } : {})}
          hide={editor.hide ?? false}
          returnFocusRef={returnFocus}
          onClose={() => close()}
          onSaved={(removed) => {
            if (generation.current === editor.id) close(removed);
          }}
        />
      )}
    </div>
  );
}
