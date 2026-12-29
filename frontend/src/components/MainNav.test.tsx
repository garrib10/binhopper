import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MainNav, Sidebar, useSidebar } from './MainNav';

/** Pretends the window is this size, for the two media queries useSidebar() asks about. */
function windowSize(width: number, height = 900) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.split(', ').some((part) => [...part.matchAll(/\((min|max)-(width|height): (\d+)px\)/g)].every(([, edge, side, px]) => {
      const actual = side === 'width' ? width : height;
      return edge === 'min' ? actual >= Number(px) : actual <= Number(px);
    })),
    addEventListener: () => {}, removeEventListener: () => {},
  }));
}

function Shell({ path = '/search' }: { path?: string }) {
  const [layout, setExpanded] = useSidebar();
  return <MemoryRouter initialEntries={[path]}>{layout === 'bottom-bar' ? <MainNav /> : <Sidebar layout={layout} onToggle={setExpanded} />}</MemoryRouter>;
}

afterEach(() => { localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Main navigation (#174)', () => {
  it('names each section with its label, with a decorative icon', () => {
    render(<Shell />);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    for (const name of ['Search', 'Wishlist', 'Nearby', 'Collection']) {
      const link = screen.getByRole('link', { name });
      expect(nav).toContainElement(link);
      expect(link.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    }
    expect(screen.getByRole('link', { name: 'Search' })).toHaveAttribute('aria-current', 'page');
  });

  it.each(['/search?genre=Rock', '/search?year_from=1970&year_to=1979'])('keeps Search current while browsing (%s)', (path) => {
    render(<Shell path={path} />);
    expect(screen.getByRole('link', { name: 'Search' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Collection' })).not.toHaveAttribute('aria-current');
  });

  it.each([
    ['/sign-in?return_to=%2Fwishlist', 'Wishlist'], ['/sign-in?return_to=%2Fwishlist%2F3%2Falert', 'Wishlist'],
    ['/sign-in?return_to=%2Fcollection%3Fsort%3Dartist', 'Collection'], ['/create-account?return_to=%2Fcollection%2Fadd', 'Collection'],
    ['/sign-in?return_to=%2Falbums%2F1', null], ['/sign-in', null], ['/albums/1?return_to=%2Fwishlist', null],
  ])('#250 on %s, the current section is %s', (path, current) => {
    render(<Shell path={path} />);
    const marked = screen.getAllByRole('link').filter((l) => l.hasAttribute('aria-current')).map((l) => l.textContent);
    expect(marked).toEqual(current ? [current] : []);
  });

  it.each(['/record-store-day', '/record-store-day/route', '/search'])('#57 Search is the current section on %s', (path) => {
    render(<MemoryRouter initialEntries={[path]}><MainNav /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Search' })).toHaveAttribute('aria-current', 'page');
  });

  it('collapses and expands the sidebar, and remembers the choice', async () => {
    windowSize(1440);
    const { unmount } = render(<Shell />);
    await userEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument();
    expect(localStorage.getItem('binhopper.sidebar')).toBe('collapsed');
    // Collapsed links keep their names for screen readers.
    expect(screen.getByRole('link', { name: 'Wishlist' })).toBeInTheDocument();
    unmount();
    render(<Shell />);
    await userEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }));
    expect(localStorage.getItem('binhopper.sidebar')).toBe('expanded');
  });

  it('#239 the focus stays on the button, so the keyboard can expand it again', async () => {
    windowSize(1440);
    render(<Shell />);
    screen.getByRole('button', { name: 'Collapse sidebar' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveFocus();
    expect(screen.queryByRole('link', { name: 'Binhopper' })).not.toBeInTheDocument();  // the record is the button now
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('link', { name: 'Binhopper' })).toHaveAttribute('href', '/search');
  });

  it.each([['a narrow desktop', 1000, 800], ['a phone on its side', 844, 390]])('#239 %s: icons only, with no expand button', (_, width, height) => {
    windowSize(width, height);
    render(<Shell />);
    expect(screen.getByRole('link', { name: 'Binhopper' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /sidebar/ })).not.toBeInTheDocument();
  });

  it('#239 a phone has the bottom bar only', () => {
    windowSize(390, 844);
    render(<Shell />);
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Binhopper' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('#239 still collapses when the browser blocks storage', async () => {
    windowSize(1440);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    render(<Shell />);
    await userEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument();
  });
});
