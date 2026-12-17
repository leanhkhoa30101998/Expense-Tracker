import type { ReactNode, RefObject } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';
import { fitDrawerToVisualViewport, useTabletViewport } from '@/platform/viewport';
import { vi } from '@/lib/i18n/vi';
import { useTheme } from './ThemeProvider';

export interface ResponsiveSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  children: ReactNode;
  returnFocusRef?: RefObject<HTMLElement | null>;
  followKeyboard?: boolean;
}
export function ResponsiveSheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  returnFocusRef,
  followKeyboard = false,
}: ResponsiveSheetProps) {
  const tablet = useTabletViewport();
  const { dark } = useTheme();
  const className = `responsive-sheet${dark ? ' dark' : ''}`;
  const restoreFocus = (event: Event) => {
    if (returnFocusRef?.current) {
      event.preventDefault();
      returnFocusRef.current.focus();
    }
  };
  if (tablet)
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          showCloseButton={false}
          className={className}
          onCloseAutoFocus={restoreFocus}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <DialogClose asChild>
            <Button variant="ghost" size="icon" className="sheet-close" aria-label={vi.close}>
              <X aria-hidden="true" />
            </Button>
          </DialogClose>
          <div className="sheet-body">{children}</div>
        </DialogContent>
      </Dialog>
    );
  return (
    <Drawer open={open} onOpenChange={onOpenChange} autoFocus repositionInputs={!followKeyboard}>
      <DrawerContent
        className={className}
        data-follow-keyboard={followKeyboard || undefined}
        ref={followKeyboard ? fitDrawerToVisualViewport : undefined}
        onCloseAutoFocus={restoreFocus}
      >
        <DrawerHeader>
          <DrawerTitle>{title}</DrawerTitle>
          <DrawerDescription>{description}</DrawerDescription>
        </DrawerHeader>
        <DrawerClose asChild>
          <Button variant="ghost" size="icon" className="sheet-close" aria-label={vi.close}>
            <X aria-hidden="true" />
          </Button>
        </DrawerClose>
        <div className="sheet-body" data-vaul-no-drag>
          {children}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
