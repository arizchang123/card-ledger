import { createContext, type ReactElement, type ReactNode, useContext } from 'react';
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Drawer,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerPanel,
  DrawerPopup,
  DrawerTitle,
} from '@/components/ui/drawer';
import { useIsMobile } from '@/hooks/use-media-query';
import { cn } from '@/lib/utils';

const ResponsiveModalContext = createContext<{ isMobile: boolean }>({ isMobile: false });

interface ResponsiveModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}

/**
 * Renders a centered floating modal over a blurred backdrop on desktop (>= 800px)
 * and a swipeable bottom sheet on mobile (< 800px).
 */
export function ResponsiveModal({
  open,
  onOpenChange,
  children,
}: ResponsiveModalProps): ReactElement {
  const isMobile = useIsMobile();

  return (
    <ResponsiveModalContext.Provider value={{ isMobile }}>
      {isMobile ? (
        <Drawer open={open} onOpenChange={onOpenChange} position="bottom">
          {children}
        </Drawer>
      ) : (
        <Dialog open={open} onOpenChange={onOpenChange}>
          {children}
        </Dialog>
      )}
    </ResponsiveModalContext.Provider>
  );
}

interface ResponsiveModalPopupProps {
  children: ReactNode;
  className?: string;
  desktopClassName?: string;
  mobileClassName?: string;
}

export function ResponsiveModalPopup({
  children,
  className,
  desktopClassName,
  mobileClassName,
}: ResponsiveModalPopupProps): ReactElement {
  const { isMobile } = useContext(ResponsiveModalContext);

  if (isMobile) {
    return (
      <DrawerPopup
        variant="default"
        showBar
        showCloseButton={false}
        className={cn(className, mobileClassName)}
      >
        {children}
      </DrawerPopup>
    );
  }

  return (
    <DialogPopup
      showCloseButton
      bottomStickOnMobile={false}
      className={cn(className, desktopClassName)}
    >
      {children}
    </DialogPopup>
  );
}

export function ResponsiveModalHeader({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}): ReactElement {
  const { isMobile } = useContext(ResponsiveModalContext);
  if (isMobile) {
    return <DrawerHeader className={className}>{children}</DrawerHeader>;
  }
  return <DialogHeader className={className}>{children}</DialogHeader>;
}

export function ResponsiveModalTitle({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}): ReactElement {
  const { isMobile } = useContext(ResponsiveModalContext);
  if (isMobile) {
    return <DrawerTitle className={className}>{children}</DrawerTitle>;
  }
  return <DialogTitle className={className}>{children}</DialogTitle>;
}

export function ResponsiveModalDescription({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}): ReactElement {
  const { isMobile } = useContext(ResponsiveModalContext);
  if (isMobile) {
    return <DrawerDescription className={className}>{children}</DrawerDescription>;
  }
  return <DialogDescription className={className}>{children}</DialogDescription>;
}

export function ResponsiveModalPanel({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}): ReactElement {
  const { isMobile } = useContext(ResponsiveModalContext);
  if (isMobile) {
    return <DrawerPanel className={className}>{children}</DrawerPanel>;
  }
  return <DialogPanel className={className}>{children}</DialogPanel>;
}

export function ResponsiveModalFooter({
  className,
  variant = 'default',
  children,
}: {
  className?: string;
  variant?: 'default' | 'bare';
  children: ReactNode;
}): ReactElement {
  const { isMobile } = useContext(ResponsiveModalContext);
  if (isMobile) {
    return (
      <DrawerFooter className={className} variant={variant}>
        {children}
      </DrawerFooter>
    );
  }
  return (
    <DialogFooter className={className} variant={variant}>
      {children}
    </DialogFooter>
  );
}
