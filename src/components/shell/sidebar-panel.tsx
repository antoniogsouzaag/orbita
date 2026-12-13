"use client";

import { Dialog } from "radix-ui";
import * as React from "react";

const mobileQuery = "(max-width: 1023px)";
function subscribeViewport(listener: () => void) {
  const media = window.matchMedia(mobileQuery);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}
const mobileSnapshot = () => window.matchMedia(mobileQuery).matches;
const serverSnapshot = () => false;

/** No celular a navegação cobre a tela; no desktop ela permanece ao lado da página. */
export function SidebarPanel({ open, onOpenChange, triggerRef, children }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  children: React.ReactNode;
}) {
  const mobile = React.useSyncExternalStore(subscribeViewport, mobileSnapshot, serverSnapshot);
  if (!mobile) return children;
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/30 backdrop-blur-[2px]" />
        <Dialog.Content
          className="contents"
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            if (mobileSnapshot() && triggerRef.current?.isConnected) {
              event.preventDefault();
              triggerRef.current.focus({ preventScroll: true });
            }
          }}
        >
          <Dialog.Title className="sr-only">Navegação principal</Dialog.Title>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
