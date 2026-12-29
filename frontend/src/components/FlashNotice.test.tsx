import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { createMemoryRouter, Link, MemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CopyForm } from './CopyForm';
import { FlashNotice, useFlashState } from './FlashNotice';

const FADE = 300;
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

describe('Timed messages (AC-41, #248)', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('AC-41 green fades after 8 seconds, and tapping elsewhere leaves it', () => {
    const onClose = vi.fn();
    const { container } = render(<><FlashNotice tone="ok" onClose={onClose}>Hold saved.</FlashNotice><button type="button">Other</button></>);
    expect(screen.getByRole('status')).toHaveTextContent('Hold saved.');
    wait(1);
    fireEvent.click(screen.getByRole('button', { name: 'Other' }));
    wait(7_900);
    expect(screen.getByRole('status')).toBeInTheDocument();
    wait(100);
    expect(container.querySelector('.flash--leaving')).toBeInTheDocument();
    wait(FADE);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('AC-41 red leaves after 10 seconds', () => {
    render(<FlashNotice tone="error">Couldn't save. Try again.</FlashNotice>);
    wait(9_900);
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't save. Try again.");
    wait(100);
    wait(FADE);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('AC-41 red leaves at the next tap, but not a tap on itself', () => {
    render(<><FlashNotice tone="error">Couldn't save.</FlashNotice><button type="button">Extend a day</button></>);
    wait(1);
    fireEvent.click(screen.getByRole('alert'));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Extend a day' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('AC-41 waits while pointed at or focused, then carries on', () => {
    render(<MemoryRouter><FlashNotice tone="ok">Added. <Link to="/collection/5">Edit your copy</Link></FlashNotice></MemoryRouter>);
    wait(5_000);
    fireEvent.mouseEnter(screen.getByRole('status').closest('.flash')!);
    wait(60_000);
    expect(screen.getByRole('status')).toBeInTheDocument();
    act(() => screen.getByRole('link', { name: 'Edit your copy' }).focus());
    fireEvent.mouseLeave(screen.getByRole('status').closest('.flash')!);
    wait(60_000);
    expect(screen.getByRole('status')).toBeInTheDocument();
    act(() => screen.getByRole('link', { name: 'Edit your copy' }).blur());
    wait(2_900);  // 3 of the 8 seconds were left
    expect(screen.getByRole('status')).toBeInTheDocument();
    wait(100);
    wait(FADE);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('AC-41 closes with the × button', () => {
    render(<FlashNotice tone="ok">Saved</FlashNotice>);
    fireEvent.click(screen.getByRole('button', { name: 'Close message' }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('AC-41 with reduced motion it goes at once, without the fade', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }));
    render(<FlashNotice tone="ok">Saved</FlashNotice>);
    wait(8_000);
    wait(1);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});

describe('Shown once (AC-41, #248)', () => {
  function Holds() {
    const saved = useFlashState((state) => state.saved as number | undefined);
    return <>{saved && <FlashNotice tone="ok">Hold saved.</FlashNotice>}<Link to="/other">Elsewhere</Link></>;
  }
  it('AC-41 clears what the page before handed over, so Back and a reload do not repeat it', async () => {
    const routes = [{ path: '/holds', element: <Holds /> }, { path: '/other', element: <p>Other page</p> }];
    const router = createMemoryRouter(routes, { initialEntries: [{ pathname: '/holds', search: '?a=1', state: { saved: 3 } }] });
    render(<RouterProvider router={router} />);
    expect(await screen.findByRole('status')).toHaveTextContent('Hold saved.');
    expect(router.state.location.state).toBeNull();
    expect(router.state.location.search).toBe('?a=1');
    await userEvent.click(screen.getByRole('link', { name: 'Elsewhere' }));
    await act(() => router.navigate(-1));
    expect(await screen.findByRole('link', { name: 'Elsewhere' })).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});

describe('Form errors (AC-41, #248)', () => {
  function Form() {
    const [error, setError] = useState<string | null>("Couldn't save. Try again.");
    return <CopyForm pressings={[{ id: 1, note: 'Original press' }, { id: 2, note: 'Reissue' }]} initialPressing={null}
      submitLabel="Save" onSubmit={() => {}} onEdit={() => setError(null)}>{error && <p role="alert">{error}</p>}</CopyForm>;
  }
  it("AC-41 stay until the form changes: typing or tapping a choice clears them, waiting doesn't", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      render(<Form />);
      wait(60_000);
      expect(screen.getByRole('alert')).toHaveTextContent("Couldn't save");
      await user.type(screen.getByLabelText('Notes'), 'x');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Save' }));
      expect(screen.getByRole('alert')).toHaveTextContent('Choose which pressing you have');
      await user.click(screen.getByRole('button', { name: /Reissue/ }));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally { vi.useRealTimers(); }
  });
});
