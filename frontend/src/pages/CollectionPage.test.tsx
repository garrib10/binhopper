import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Copy } from '../collection';
import { ordinal } from '../collection';
import { AddCopyPage } from './AddCopyPage';
import { CollectionPage } from './CollectionPage';
import { OwnedPage } from './OwnedPage';
import { AddedNotice, useJustAdded } from '../components/AddedNotice';

/** Stands in for the album page: just its "Added…" notice (the album page itself is tested in AlbumPage.test). */
function AlbumLanding() { const added = useJustAdded(); return <main><h1>Album</h1>{added && <AddedNotice added={added} />}</main>; }

const copy: Copy = { id: 5, album: { id: 1, title: 'Rumours', year: 1977, cover_url: null, artist: { id: 1, name: 'Fleetwood Mac' } },
  pressing: { id: 11, note: '180g reissue', label: 'Warner Bros.', format: 'LP' }, copy_number: 1,
  media_grade: 'NM', sleeve_grade: 'VG+', price_paid: 26, bought_at: 'Spin Cycle Records', notes: null,
  added_at: '2026-10-22T12:00:00' };
const album = { id: 1, title: 'Rumours', artist: { id: 1, name: 'Fleetwood Mac' }, year: 1977, cover_url: null, label: null,
  store_count: 0, lowest_price: null, nearest_outside_mi: null, discogs_url: '', genres: [], tracklist: [], release_type: 'master',
  pressings: [{ id: 11, label: 'Warner Bros.', format: 'LP', variant_note: '180g reissue', exclusive_kind: null, exclusive_to: null },
    { id: 12, label: 'Warner Bros.', format: 'LP', variant_note: 'Original press', exclusive_kind: null, exclusive_to: null }] };

type Reply = { status?: number; body?: unknown };
type Handler = (init?: RequestInit) => Reply | Promise<Reply>;
function api(routes: Record<string, Handler>) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const key = `${init?.method ?? 'GET'} ${String(input).split('?')[0]}`;
    const reply = await routes[key]?.(init) ?? { status: 404, body: {} };
    const status = reply.status ?? 200;
    return new Response(status === 204 ? null : JSON.stringify(reply.body ?? {}), { status });
  });
}

function renderAt(path: string) {
  return render(<MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/collection" element={<CollectionPage />} />
    <Route path="/collection/add" element={<AddCopyPage />} />
    <Route path="/collection/add/:albumId" element={<AddCopyPage />} />
    <Route path="/collection/:id" element={<OwnedPage />} />
    <Route path="/albums/:id" element={<AlbumLanding />} />
  </Routes></MemoryRouter>);
}

/** Component tests render the phone layout; this one is a computer's. */
const desktop = () => vi.stubGlobal('matchMedia', (query: string) => ({ matches: /min-width/.test(query), media: query, addEventListener() {}, removeEventListener() {} }));
afterEach(() => vi.unstubAllGlobals());

describe('Collection page', () => {
  it('shows stats, a grid by default, and switches sort and view', async () => {
    desktop();
    const fetch = api({ 'GET /api/me/collection': () => ({ body: { items: [copy, { ...copy, id: 6, copy_number: 2 }],
      stats: { records: 2, artists: 1, duplicates: 1, wishlist: 4 } } }) });
    renderAt('/collection');
    expect(await screen.findByRole('link', { name: /Rumours.*180g reissue · copy 2/ })).toHaveAttribute('href', '/collection/6');
    const stats = screen.getByText('Records').closest('dl')!;
    expect(within(stats).getByText('Wishlist').nextSibling).toHaveTextContent('4');
    expect(screen.getAllByText('NM / VG+')).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Year' }));
    await waitFor(() => expect(fetch).toHaveBeenLastCalledWith('/api/me/collection?sort=year', expect.anything()));
    await userEvent.click(screen.getByRole('button', { name: 'List' }));
    expect(screen.getByRole('columnheader', { name: 'Media / Sleeve' })).toBeVisible();
    expect(screen.getByRole('row', { name: /Rumours Fleetwood Mac 180g reissue \(copy 2\)/ })).toBeVisible();
  });

  it('Collection rule 4: on phones the list is one row per record, not a table', async () => {
    api({ 'GET /api/me/collection': () => ({ body: { items: [copy, { ...copy, id: 6, copy_number: 2, media_grade: null, sleeve_grade: null }],
      stats: { records: 2, artists: 1, duplicates: 1, wishlist: 0 } } }) });
    renderAt('/collection?view=list');
    const [first, second] = await screen.findAllByRole('link', { name: /Rumours/ });
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(first).toHaveAttribute('href', '/collection/5');
    for (const text of ['Rumours', 'NM / VG+', 'Fleetwood Mac · 180g reissue', 'Added Oct 22, 2026']) expect(within(first).getByText(text)).toBeVisible();
    expect(second).toHaveAttribute('href', '/collection/6');
    expect(within(second).getByText('Fleetwood Mac · 180g reissue · copy 2')).toBeVisible();
    expect(within(second).getByText('Add condition')).toBeVisible();
  });

  it('shows placeholder tiles in the chosen view while loading', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));
    renderAt('/collection?view=list');
    expect(screen.getByRole('status')).toHaveTextContent('Loading your collection…');
    expect(document.querySelector('.list-placeholder--list')?.children).toHaveLength(3);
  });

  it('has an empty state', async () => {
    api({ 'GET /api/me/collection': () => ({ body: { items: [], stats: { records: 0, artists: 0, duplicates: 0, wishlist: 0 } } }) });
    renderAt('/collection');
    expect(await screen.findByRole('heading', { name: 'No records yet' })).toBeVisible();
  });
});

describe('Stats hold their place (#300)', () => {
  const boxes = () => [...document.querySelectorAll('.collection-stats dt')].map((el) => el.textContent);
  it('shows the boxes with a dash until the numbers arrive', async () => {
    let answer!: (r: { body: unknown }) => void;
    api({ 'GET /api/me/collection': () => new Promise((resolve) => { answer = resolve; }) });
    renderAt('/collection');
    expect(await screen.findByText('Loading your collection…')).toBeInTheDocument();
    expect(boxes()).toEqual(['Records', 'Artists', 'Wishlist']);
    expect(screen.getAllByText('–')).toHaveLength(3);
    answer({ body: { items: [copy], stats: { records: 1, artists: 1, duplicates: 0, wishlist: 4 } } });
    await waitFor(() => expect(screen.getByText('Wishlist').nextSibling).toHaveTextContent('4'));
    expect(screen.queryByText('–')).toBeNull();
    expect(boxes()).toEqual(['Records', 'Artists', 'Wishlist']);
  });
  it("keeps the boxes when the collection can't load, without made-up numbers", async () => {
    api({ 'GET /api/me/collection': () => ({ status: 500, body: {} }) });
    renderAt('/collection');
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(screen.getAllByText('–')).toHaveLength(3);
    expect(screen.queryByText(/You paid/)).toBeNull();
  });
});

describe('You paid (#55)', () => {
  const stats = { records: 20, artists: 3, duplicates: 0, wishlist: 0 };
  it.each([
    [{ paid_total: 1312.5, paid_copies: 12 }, 'You paid $1,312.50 for 12 of 20 records. Only you can see this.'],
    [{ paid_total: 400, paid_copies: 20 }, 'You paid $400.00 for all 20 records. Only you can see this.'],
    [{ records: 1, paid_total: 0, paid_copies: 1 }, 'You paid $0.00 for your record. Only you can see this.'],
  ])('AC-59 adds up what you wrote down and says how much of the collection it covers', async (paid, text) => {
    api({ 'GET /api/me/collection': () => ({ body: { items: [copy], stats: { ...stats, ...paid } } }) });
    renderAt('/collection');
    expect(await screen.findByText((_, el) => el?.className === 'collection-paid' && el.textContent === text)).toBeVisible();
  });

  it.each([{ paid_total: 0, paid_copies: 0 }, {}])('AC-59 says nothing when no copy has a price', async (paid) => {
    api({ 'GET /api/me/collection': () => ({ body: { items: [copy], stats: { ...stats, ...paid } } }) });
    renderAt('/collection');
    await screen.findByText('Records');
    expect(screen.queryByText(/You paid/)).not.toBeInTheDocument();
  });
});

describe('Adding a copy', () => {
  it('AC-09 warns about an owned pressing and "Add as 2nd copy" creates copy 2', async () => {
    const posts: unknown[] = [];
    api({ 'GET /api/albums/1': () => ({ body: album }), 'POST /api/me/collection': (init) => {
      const body = JSON.parse(String(init?.body)); posts.push(body);
      return body.another_copy ? { status: 201, body: { ...copy, id: 9, copy_number: 2 } }
        : { status: 409, body: { detail: { message: 'You already own this pressing', copies: 1 } } };
    }, 'GET /api/me/collection/9': () => ({ body: { ...copy, id: 9, copy_number: 2, pressings: [] } }) });
    renderAt('/collection/add/1');
    await userEvent.click(await screen.findByRole('button', { name: /180g reissue/ }));
    await userEvent.click(within(screen.getByRole('group', { name: 'Media condition (the vinyl)' })).getByRole('button', { name: 'NM (Near Mint)' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add to collection' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('You already own this pressing (1 copy).');
    await userEvent.click(screen.getByRole('button', { name: 'Add as 2nd copy' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Added Rumours to your collection.');
    expect(screen.getByRole('link', { name: 'Edit your copy' })).toHaveAttribute('href', '/collection/9');
    expect(posts).toEqual([
      { pressing_id: 11, media_grade: 'NM', sleeve_grade: null, price_paid: null, bought_at: null, notes: null, another_copy: false },
      { pressing_id: 11, media_grade: 'NM', sleeve_grade: null, price_paid: null, bought_at: null, notes: null, another_copy: true },
    ]);
  });

  it('asks for a pressing first', async () => {
    api({ 'GET /api/albums/1': () => ({ body: album }) });
    renderAt('/collection/add/1');
    await userEvent.click(await screen.findByRole('button', { name: 'Add to collection' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Choose which pressing you have');
  });
});

describe('Your copy', () => {
  it('saves changes to grades, price and notes', async () => {
    const fetch = api({ 'GET /api/me/collection/5': () => ({ body: { ...copy, pressings: [{ id: 11, note: '180g reissue', detail: 'LP' }, { id: 12, note: 'Original press', detail: 'LP' }] } }),
      'PATCH /api/me/collection/5': () => ({ body: copy }), 'GET /api/me/collection': () => ({ body: { items: [], stats: { records: 0, artists: 0, duplicates: 0, wishlist: 0 } } }) });
    renderAt('/collection/5');
    expect(await screen.findByRole('button', { name: /180g reissue/ })).toHaveAttribute('aria-pressed', 'true');
    expect(within(screen.getByRole('group', { name: 'Media condition (the vinyl)' })).getByRole('button', { name: 'NM (Near Mint)' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: /Original press/ }));
    await userEvent.clear(screen.getByLabelText('Paid ($)'));
    await userEvent.type(screen.getByLabelText('Paid ($)'), '$30');
    await userEvent.type(screen.getByLabelText('Notes'), 'Light crackle');
    await userEvent.click(screen.getByRole('button', { name: 'Save my copy' }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/me/collection/5', expect.objectContaining({ method: 'PATCH',
      body: JSON.stringify({ pressing_id: 12, media_grade: 'NM', sleeve_grade: 'VG+', price_paid: 30, bought_at: 'Spin Cycle Records', notes: 'Light crackle' }) })));
  });

  it('removes a copy after confirming', async () => {
    const fetch = api({ 'GET /api/me/collection/5': () => ({ body: { ...copy, pressings: [] } }), 'DELETE /api/me/collection/5': () => ({ status: 204 }),
      'GET /api/me/collection': () => ({ body: { items: [], stats: { records: 0, artists: 0, duplicates: 0, wishlist: 0 } } }) });
    renderAt('/collection/5');
    await userEvent.click(await screen.findByRole('button', { name: 'Remove from collection' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove copy' }));
    expect(await screen.findByRole('heading', { name: 'No records yet' })).toBeVisible();
    expect(fetch).toHaveBeenCalledWith('/api/me/collection/5', expect.objectContaining({ method: 'DELETE' }));
  });
});

describe('Your copy, when saving or removing fails (#305)', () => {
  const open = async (method: string, reply: { status: number; body?: unknown }) => {
    api({ 'GET /api/me/collection/5': () => ({ body: { ...copy, pressings: [{ id: 11, note: '180g reissue', detail: 'LP' }] } }), [`${method} /api/me/collection/5`]: () => reply });
    renderAt('/collection/5');
    await screen.findByRole('button', { name: 'Save my copy' });
  };
  it.each([[422, 'Price is too high', 'Price is too high'], [500, 'stack trace', "Couldn't save. Try again."]])('saving, server answers %i: says why and stays', async (status, detail, shown) => {
    await open('PATCH', { status, body: { detail } });
    await userEvent.click(screen.getByRole('button', { name: 'Save my copy' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(shown);
    expect(screen.getByRole('button', { name: 'Save my copy' })).toBeEnabled();
  });
  it('removing fails: the copy stays, and it says so', async () => {
    await open('DELETE', { status: 500 });
    await userEvent.click(screen.getByRole('button', { name: 'Remove from collection' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove copy' }));
    expect(await screen.findByText("Couldn't remove it. Try again.")).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Rumours' })).toBeVisible();
  });
  it('"Keep it" backs out without removing anything', async () => {
    await open('DELETE', { status: 204 });
    await userEvent.click(screen.getByRole('button', { name: 'Remove from collection' }));
    await userEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(screen.getByRole('button', { name: 'Remove from collection' })).toBeVisible();
    expect(vi.mocked(globalThis.fetch).mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);
  });
});

it('names copies 2nd, 3rd, 4th, 11th, 21st', () => {
  expect([2, 3, 4, 11, 21].map(ordinal)).toEqual(['2nd', '3rd', '4th', '11th', '21st']);
});

describe('Rule 6 and the condition nudges', () => {
  it('says the record moved off the wishlist and invites adding the condition', async () => {
    api({ 'GET /api/albums/1': () => ({ body: album }),
      'POST /api/me/collection': () => ({ status: 201, body: { ...copy, id: 9, media_grade: null, sleeve_grade: null,
        removed_from_wishlist: true, album_on_wishlist: false } }),
      'GET /api/me/collection/9': () => ({ body: { ...copy, id: 9, media_grade: null, sleeve_grade: null, pressings: [] } }) });
    renderAt('/collection/add/1');
    await userEvent.click(await screen.findByRole('button', { name: /180g reissue/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Add to collection' }));
    // Collection rule 1 (#180 B2): back on the album it started from, with a way to add the condition.
    expect(await screen.findByRole('heading', { name: 'Album' })).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('Added Rumours to your collection. It moved off your wishlist. Add its condition');
    expect(screen.getByRole('link', { name: 'Add its condition' })).toHaveAttribute('href', '/collection/9');
  });

  it('says when it stays on the wishlist for another pressing', async () => {
    api({ 'GET /api/albums/1': () => ({ body: album }),
      'POST /api/me/collection': () => ({ status: 201, body: { ...copy, id: 9, removed_from_wishlist: false, album_on_wishlist: true } }),
      'GET /api/me/collection/9': () => ({ body: { ...copy, id: 9, pressings: [] } }) });
    renderAt('/collection/add/1');
    await userEvent.click(await screen.findByRole('button', { name: /180g reissue/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Add to collection' }));
    const notice = await screen.findByText(/stays on your wishlist/);
    expect(notice).toHaveTextContent('It stays on your wishlist for the other pressing you want.');
    expect(notice).not.toHaveTextContent('moved off');
  });

  it('nudges copies without a condition, in grid and list', async () => {
    desktop();
    api({ 'GET /api/me/collection': () => ({ body: { items: [{ ...copy, media_grade: null, sleeve_grade: null }],
      stats: { records: 1, artists: 1, duplicates: 0, wishlist: 0 } } }) });
    renderAt('/collection');
    expect(await screen.findByText('Add condition')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'List' }));
    expect(screen.getByRole('link', { name: 'Add condition: Rumours' })).toHaveAttribute('href', '/collection/5');
  });
});

describe('Collection rule 1: Add a record searches without leaving the collection (#187)', () => {
  const found = { ...album, format: 'LP', store_count: 0 };
  it('Add a record → "Which record?" → pick → the form is filled in; the pencil changes the record', async () => {
    const fetch = api({ 'GET /api/me/collection': () => ({ body: { items: [], stats: { records: 0, artists: 0, wishlist: 0, duplicates: 0 } } }),
      'GET /api/search': () => ({ body: { albums: [found], artists: [], genres: [] } }), 'GET /api/albums/1': () => ({ body: album }) });
    renderAt('/collection');
    await userEvent.click(await screen.findByRole('link', { name: 'Add a record' }));
    const field = screen.getByLabelText('Which record?');
    expect(field).toHaveFocus();
    await userEvent.type(field, 'R');
    await new Promise((r) => setTimeout(r, 400));
    expect(fetch.mock.calls.some(([url]) => String(url).startsWith('/api/search'))).toBe(false);  // 2+ characters, like Search
    await userEvent.type(field, 'um');
    await userEvent.click(await screen.findByRole('link', { name: /Rumours.*Fleetwood Mac · 1977 · LP/ }));
    const searched = new URL(String(fetch.mock.calls.find(([url]) => String(url).startsWith('/api/search'))![0]), 'http://test');
    expect([searched.searchParams.get('q'), searched.searchParams.get('type')]).toEqual(['Rum', 'albums']);
    expect(await screen.findByRole('heading', { name: 'Add to collection' })).toBeVisible();
    expect(screen.getByText('Rumours · Fleetwood Mac')).toBeVisible();
    expect(screen.getByRole('group', { name: 'Which pressing?' })).toBeVisible();
    expect(screen.getByRole('link', { name: '← Collection' })).toHaveAttribute('href', '/collection');
    await userEvent.click(screen.getByRole('link', { name: 'Change record (now Rumours)' }));
    expect(screen.getByLabelText('Which record?')).toHaveValue('Rum');           // the search comes back as it was
    expect(await screen.findByRole('link', { name: /Rumours.*Fleetwood Mac/ })).toBeVisible();
  });

  it('from an album page the form opens with that album already chosen', async () => {
    api({ 'GET /api/albums/1': () => ({ body: album }) });
    renderAt('/collection/add/1');
    expect(await screen.findByText('Rumours · Fleetwood Mac')).toBeVisible();
    expect(screen.getByRole('link', { name: '← Rumours' })).toHaveAttribute('href', '/albums/1');
    expect(screen.getByRole('link', { name: 'Change record (now Rumours)' })).toHaveAttribute('href', '/collection/add?from=collection');
  });
});

describe('Collection rule 1: after adding, back to where you started (#180 B2)', () => {
  it('from Collection: back on Collection, the new record marked "Just added"', async () => {
    const added = { ...copy, id: 9 };
    api({ 'GET /api/albums/1': () => ({ body: album }),
      'POST /api/me/collection': () => ({ status: 201, body: { ...added, removed_from_wishlist: false, album_on_wishlist: false } }),
      'GET /api/me/collection': () => ({ body: { items: [copy, added], stats: { records: 2, artists: 1, duplicates: 1, wishlist: 0 } } }) });
    renderAt('/collection/add/1?from=collection&record=Rum');
    await userEvent.click(await screen.findByRole('button', { name: /180g reissue/ }));
    await userEvent.click(within(screen.getByRole('group', { name: 'Media condition (the vinyl)' })).getByRole('button', { name: 'NM (Near Mint)' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add to collection' }));
    expect(await screen.findByRole('heading', { name: 'Collection' })).toBeVisible();
    expect(screen.getByText(/^Added Rumours/)).toHaveTextContent('Added Rumours to your collection. Edit your copy');
    const tiles = await screen.findAllByRole('link', { name: /Rumours/ });
    expect(tiles.filter((t) => t.textContent?.includes('Just added')).map((t) => t.getAttribute('href'))).toEqual(['/collection/9']);
  });
});

describe('Collection on phones (#180 Q10)', () => {
  it('"Add a record" keeps its name as a round "+", and Import from Discogs is offered', async () => {
    api({ 'GET /api/me/collection': () => ({ body: { items: [], stats: { records: 0, artists: 0, duplicates: 0, wishlist: 0 } } }) });
    renderAt('/collection');
    expect(await screen.findByRole('link', { name: 'Add a record' })).toHaveAttribute('href', '/collection/add');
    // One link in the header (wider screens), one banner above the records (phones); CSS shows one.
    expect(screen.getAllByRole('link', { name: /^Import from Discogs/ }).map((l) => l.getAttribute('href'))).toEqual(['/import', '/import']);
  });
});
