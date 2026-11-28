import { expect, type Locator, type Page } from '@playwright/test';

function clippedPixels(element: Element) {
  return new Promise<number>((resolve) => {
    const observer = new IntersectionObserver(([entry]) => {
      observer.disconnect();
      // The intersection includes clipping by ancestors as well as the viewport.
      const { boundingClientRect: box, intersectionRect: visible } = entry;
      resolve(Math.max(box.width - visible.width, box.height - visible.height));
    });
    observer.observe(element);
  });
}

export async function expectControlInViewport(control: Locator) {
  await expect(control).toBeVisible();
  // Chromium can round the scroll offset to the nearest CSS pixel. Bound the
  // lost distance on each axis so a wider control gets no extra allowance.
  await expect
    .poll(() => control.evaluate(clippedPixels), {
      message: `Clipped CSS pixels on the worst axis for ${control}`,
    })
    .toBeLessThanOrEqual(0.5);
}

export async function expectNoHorizontalOverflow(page: Page) {
  // On mobile, innerWidth can expand to include the overflowing content.
  const viewport = page.viewportSize();
  if (!viewport) throw new Error('Expected an emulated viewport size');
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth), {
      message: `Document should fit the ${viewport.width}px viewport`,
    })
    .toBeLessThanOrEqual(viewport.width);
}
