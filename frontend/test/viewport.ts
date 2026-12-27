import type { Page } from '@playwright/test';

/** Resizes the window, then waits for the app to switch between bottom bar and sidebar (#239).
 *  The switch follows the browser's media query change event, which WebKit sends just before it
 *  next draws, so a measurement straight after resizing can still see the old layout. */
export async function resize(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.waitForFunction(() => {
    const shell = document.querySelector('.shell-layout');
    const bottomBar = matchMedia('(max-width: 899px) and (min-height: 480px)').matches;
    return !shell || shell.classList.contains('shell-layout--bottom-bar') === bottomBar;
  });
}
