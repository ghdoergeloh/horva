"use client";

import type { ModalOverlayProps } from "react-aria-components";
import { ModalOverlay, Modal as RACModal } from "react-aria-components";

import { tv } from "../lib/tw";

const overlayStyles = tv({
  base: "absolute top-0 left-0 w-full h-(--page-height) isolate z-20 bg-foreground/40 text-center",
  variants: {
    isEntering: {
      true: "animate-in fade-in duration-200 ease-out",
    },
    isExiting: {
      true: "animate-out fade-out duration-200 ease-in",
    },
  },
});

const modalStyles = tv({
  base: "font-sans w-full max-w-[min(90vw,450px)] max-h-[calc(var(--visual-viewport-height)*.9)] overflow-hidden rounded-xl bg-popover forced-colors:bg-[Canvas] text-left align-middle text-popover-foreground shadow-lg bg-clip-padding border border-border",
  variants: {
    isEntering: {
      true: "animate-in zoom-in-105 ease-out duration-200",
    },
    isExiting: {
      true: "animate-out zoom-out-95 ease-in duration-200",
    },
  },
});

/**
 * A centered modal over a dimmed page. Open state and dismiss props belong
 * to the overlay; the modal inside only gets the content.
 */
export function Modal({ children, ...props }: ModalOverlayProps) {
  return (
    <ModalOverlay {...props} className={overlayStyles}>
      <div className="sticky top-0 left-0 box-border flex h-(--visual-viewport-height) w-full items-center justify-center">
        <RACModal className={modalStyles}>{children}</RACModal>
      </div>
    </ModalOverlay>
  );
}
