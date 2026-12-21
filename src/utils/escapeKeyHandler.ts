export function createEscapeKeyHandler(
  isOpen: () => boolean,
  onClose: () => void
): (ev: KeyboardEvent) => void {
  return (ev: KeyboardEvent): void => {
    if (!isOpen()) return;
    if (ev.key === 'Escape') {
      onClose();
    }
  };
}
