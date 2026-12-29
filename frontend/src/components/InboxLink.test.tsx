import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { announceUnread } from '../alerts';
import { InboxLink } from './InboxLink';

vi.mock('../AuthContext', () => ({ useAuth: () => ({ state: { status: 'signed-in', account: { id: 1 } } }) }));
afterEach(() => vi.restoreAllMocks());

const reply = (unread: number) => new Response(JSON.stringify({ unread }));
const show = () => render(<MemoryRouter initialEntries={['/search']}><InboxLink /></MemoryRouter>);

it('#311 the bell counts unread news, up to 99+', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(120));
  show();
  expect(await screen.findByRole('link', { name: 'Inbox, 120 new' })).toHaveTextContent('99+');
});

it('#311 a count from before the news was read never brings the number back', async () => {
  let answer!: (r: Response) => void;
  vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise((r) => { answer = r; }));  // asked, not answered yet
  show();
  act(() => announceUnread(3));
  expect(screen.getByRole('link', { name: 'Inbox, 3 new' })).toBeVisible();
  act(() => announceUnread(0));  // read
  await act(async () => { answer(reply(3)); await new Promise((r) => setTimeout(r)); });
  expect(screen.getByRole('link', { name: 'Inbox' })).toBeVisible();
});

it('#311 no connection leaves the bell without a number', async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
  show();
  await act(async () => { await new Promise((r) => setTimeout(r)); });
  expect(screen.getByRole('link', { name: 'Inbox' })).toBeVisible();
});
