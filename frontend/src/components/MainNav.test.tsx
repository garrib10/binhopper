import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { loadSidebarExpanded, MainNav } from './MainNav';

function Shell({ path = '/search' }: { path?: string }) {
  const [expanded, setExpanded] = useState(loadSidebarExpanded);
  return <MemoryRouter initialEntries={[path]}><MainNav expanded={expanded} onToggle={setExpanded} /></MemoryRouter>;
}

afterEach(() => localStorage.clear());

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

  it.each(['/genres', '/years?decade=1970', '/browse?genre=Rock&decade=1970'])('keeps Search current while browsing (%s)', (path) => {
    render(<Shell path={path} />);
    expect(screen.getByRole('link', { name: 'Search' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Collection' })).not.toHaveAttribute('aria-current');
  });

  it('collapses and expands the sidebar, and remembers the choice', async () => {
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
});
