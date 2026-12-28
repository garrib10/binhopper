import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { forgetLists } from './listCache';
import { forgetPageData } from './pageData';

// Component tests render the phone layout; a test for a wider one stubs matchMedia itself
// (MainNav.test.tsx). jsdom 31.1+ has its own matchMedia, for a 1024 px window: without this,
// updating jsdom would quietly move every test to the desktop layout.
if (typeof window !== 'undefined') window.matchMedia = (query) => ({ matches: false, media: query, onchange: null,
  addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  forgetLists();  // each test starts with no remembered Wishlist/Collection
  forgetPageData();
});
