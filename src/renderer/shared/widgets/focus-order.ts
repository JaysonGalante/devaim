const CONTROL_SELECTOR = 'a[href], button, input, select, textarea, summary, iframe, [tabindex], [contenteditable]';

export function findControlOutside(container: Element, direction: 'next' | 'previous'): HTMLElement | undefined {
  const controls = [...document.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)].filter(
    (control) => !container.contains(control) && isTabStop(control),
  );
  const following = controls.filter((control) => container.compareDocumentPosition(control) & Node.DOCUMENT_POSITION_FOLLOWING);
  const preceding = controls.filter((control) => !following.includes(control));
  const controlsFromContainer = [...following, ...preceding];
  return direction === 'next' ? controlsFromContainer[0] : controlsFromContainer.at(-1);
}

function isTabStop(control: HTMLElement): boolean {
  const isFocusable = control.tabIndex >= 0 || (control.isContentEditable && !control.hasAttribute('tabindex'));
  return isFocusable && !control.matches(':disabled') && control.checkVisibility({ visibilityProperty: true });
}
