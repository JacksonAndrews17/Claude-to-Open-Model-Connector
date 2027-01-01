import { openInBrowser } from './browser.ts';

/** Opens one of Halfdoor's own pages in its own window. */
export function openWindow(url: string): void { openInBrowser(url) }
