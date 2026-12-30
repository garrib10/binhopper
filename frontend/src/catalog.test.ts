import { afterEach, describe, expect, it, vi } from 'vitest';
import { getCatalog, stockLine, type AlbumSummary } from './catalog';

const album = { store_count: 0, lowest_price: null, nearest_outside_mi: null } as AlbumSummary;
afterEach(() => vi.restoreAllMocks());

describe('Stock line on album tiles (#305)', () => {
  it.each([
    [{ store_count: 1, lowest_price: 18 }, '1 store within 25 mi · from $18.00'],
    [{ store_count: 3, lowest_price: null }, '3 stores within 25 mi'],
    [{ store_count: 0, nearest_outside_mi: 31.2 }, 'Nearest copy is 31.2 mi away'],
    [{}, 'Not in stock nearby'],
  ])('%o reads "%s"', (stock, line) => { expect(stockLine({ ...album, ...stock }, 25)).toBe(line); });
});

describe('Asking the catalog (#305)', () => {
  const answer = (body: string, status: number) => vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, { status }));
  it("passes on the server's reason", async () => {
    answer('{"detail":"Album not found"}', 404);
    await expect(getCatalog('/albums/9')).rejects.toMatchObject({ status: 404, message: 'Album not found' });
  });
  it.each([['<html>Bad gateway</html>', 502], ['{"detail":[{"msg":"x"}]}', 422]])('an answer it can\'t read becomes a plain message', async (body, status) => {
    answer(body, status);
    await expect(getCatalog('/albums/9')).rejects.toMatchObject({ status, message: 'Unable to load this record' });
  });
});
