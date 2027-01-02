import { expect, test } from '../test/fixtures';

const album = { id: 1, title: 'Rumours', artist: { id: 7, name: 'Fleetwood Mac' }, year: 1977, label: 'Warner Bros. Records',
  cover_url: null, genres: ['Rock'], tracklist: [{ position: 'A1', title: 'Second Hand News' }], pressings: [], release_type: 'Studio',
  store_count: 0, lowest_price: null, nearest_outside_mi: null, discogs_url: 'https://www.discogs.com/master/38722' };
const page_there = 'https://music.apple.com/us/album/rumours/594061854';

for (const colorScheme of ['light', 'dark'] as const) {
  for (const [what, apple_music_url, address] of [
    ['the album', page_there, page_there],
    ['a search when its page is unknown', null, 'https://music.apple.com/us/search?term=Fleetwood%20Mac%20Rumours'],
  ] as const) {
    test(`Apple Music opens ${what} in a new tab (${colorScheme})`, async ({ page, context }) => {  // #351
      await page.emulateMedia({ colorScheme });
      await context.route('https://music.apple.com/**', (route) => route.fulfill({ contentType: 'text/html', body: 'Apple Music' }));
      await page.route('**/api/albums/1?*', (route) => route.fulfill({ json: { ...album, apple_music_url } }));
      await page.goto('/albums/1');
      const opened = context.waitForEvent('page');
      await page.getByRole('link', { name: 'Apple Music' }).click();
      await expect(await opened).toHaveURL(address);
      await expect(page.getByRole('link', { name: 'Spotify' })).toHaveAttribute('href', 'https://open.spotify.com/search/Fleetwood%20Mac%20Rumours');
    });
  }
}
