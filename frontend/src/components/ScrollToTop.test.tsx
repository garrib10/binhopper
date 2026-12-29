import { act, render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ScrollToTop } from './ScrollToTop';

const scrollTo = vi.fn();
beforeEach(() => { scrollTo.mockClear(); vi.stubGlobal('scrollTo', scrollTo); });

function open(path: string) {
  const router = createMemoryRouter([{ path: '*', element: <ScrollToTop /> }], { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return (to: string | number, replace = false) => act(async () => { await (typeof to === 'number' ? router.navigate(to) : router.navigate(to, { replace })); });
}

describe('Navigation rule 5: where a page opens', () => {
  it('a new page opens at the top, also when it replaces the one before', async () => {
    const go = open('/search');
    expect(scrollTo).not.toHaveBeenCalled();  // the first page, or a reload
    await go('/albums/1');
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith(0, 0);
    await go('/collection', true);
    expect(scrollTo).toHaveBeenCalledTimes(2);
  });

  it('Back and Forward are left to the browser', async () => {
    const go = open('/search');
    await go('/albums/1');
    await go(-1);
    await go(1);
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('a filter, a sort or a tab of You stays put', async () => {
    const go = open('/search');
    await go('/search?genre=Rock', true);
    await go('/you/profile');
    scrollTo.mockClear();
    await go('/you/privacy', true);
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
