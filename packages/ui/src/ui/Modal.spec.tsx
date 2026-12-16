import { fireEvent, render, screen } from "@testing-library/react";
import { Dialog } from "react-aria-components";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Modal } from "./Modal";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Modal", () => {
  it("passes open state and dismiss props to the overlay only", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    render(
      <Modal isOpen isDismissable onOpenChange={() => undefined}>
        <Dialog aria-label="Test">Content</Dialog>
      </Modal>,
    );
    expect(screen.getByRole("dialog", { name: "Test" })).toHaveTextContent(
      "Content",
    );
    // React Aria warns when the inner modal gets these props, too.
    expect(warn).not.toHaveBeenCalledWith(
      expect.stringContaining("already wrapped in a ModalOverlay"),
    );
  });

  it("closes on Escape when it is dismissable", () => {
    const onOpenChange = vi.fn();
    render(
      <Modal isOpen isDismissable onOpenChange={onOpenChange}>
        <Dialog aria-label="Test">Content</Dialog>
      </Modal>,
    );
    fireEvent.keyDown(screen.getByRole("dialog", { name: "Test" }), {
      key: "Escape",
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
