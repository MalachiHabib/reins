export const findScrollContainer = () =>
  document.querySelector<HTMLElement>('main.overflow-y-auto');

export const findShownPane = () =>
  [...document.querySelectorAll<HTMLElement>('[data-scroll-pane]')].at(-1) ?? findScrollContainer();

export function scrollToElement(elementId: string): void {
  const element = document.getElementById(elementId);
  if (!element) return;
  const container = findScrollContainer();
  if (!container) throw new Error('The scrolling pane is not on the page');

  const rect = element.getBoundingClientRect();
  const containerRect = container.getBoundingClientRect();
  const isVisible =
    rect.top >= Math.max(containerRect.top, 0) &&
    rect.bottom <= Math.min(containerRect.bottom, window.innerHeight);
  if (isVisible) return;

  const top = offsetWithin(element, container) - container.clientHeight / 3;
  container.scrollTop = Math.max(0, top);
}

function offsetWithin(element: HTMLElement, container: HTMLElement): number {
  let offset = 0;
  let current: Element | null = element;
  while (current instanceof HTMLElement && current !== container) {
    offset += current.offsetTop;
    current = current.offsetParent;
  }
  return offset;
}
