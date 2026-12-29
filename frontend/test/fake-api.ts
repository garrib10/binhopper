import type { Page } from './fixtures';

// A small, signed-in fake of the whole API with fictional data, so every screen can be
// opened in the mocked E2E suite (#74). Each test can still route an endpoint itself first.
const artist = { id: 1, name: 'Fleetwood Mac' };
const album = { id: 1, title: 'Rumours', artist, year: 1977, format: 'LP', cover_url: null, label: 'Warner Bros.',
  store_count: 2, lowest_price: 18, nearest_outside_mi: null, discogs_url: 'https://www.discogs.com/master/1',
  genres: ['Rock'], release_type: 'master', tracklist: [{ position: 'A1', title: 'Second Hand News' }, { position: 'B1', title: 'The Chain' }],
  pressings: [{ id: 11, label: 'Warner Bros.', format: 'LP', variant_note: 'Original press', exclusive_kind: null, exclusive_to: null },
    { id: 12, label: 'Warner Bros.', format: 'LP', variant_note: '180g reissue', exclusive_kind: 'retailer', exclusive_to: 'Shop' }] };
const store = (id: number, name: string, freshness: string, price: number, miles: number) => ({ listing_id: id, store_id: id, store_name: name,
  area: 'Chelsea', distance_mi: miles, lat: 40.74 + id / 100, lng: -74, phone: '+1 212 555 010' + id, pressing_id: 12,
  pressing_note: '180g reissue', price, condition: 'New', quantity: 1, freshness, last_updated_at: null, source: 'manual' });
const copy = { id: 5, album: { id: 1, title: 'Rumours', year: 1977, cover_url: null, artist }, copy_number: 1,
  pressing: { id: 12, note: '180g reissue', label: 'Warner Bros.', format: 'LP' }, media_grade: 'NM', sleeve_grade: 'VG+',
  price_paid: 26, bought_at: 'Spin Cycle Records', notes: null, added_at: '2026-10-22T12:00:00' };
export const settings = { username: 'crate_digger', email: 'collector@example.com', photo: null, sign_in_methods: ['password'], home_zip: '10011',
  default_radius_mi: 25, theme: 'system', use_current_location: false, privacy_profile: 'private', privacy_collection: 'private',
  privacy_wishlist: 'private', favorite_genres: ['Rock'], genres: ['Rock', 'Jazz', 'Soul & Funk', 'Hip-Hop', 'Electronic', 'Folk',
    'Country', 'Reggae', 'Classical', 'Metal', 'Latin', 'Blues'],
  notify_frequency: 'instant', notify_stock: true, notify_price: true, notify_stores: true, notify_holds: true };
const inbox = { unread: 2, items: [
  { id: 1, kind: 'stock', title: 'Rumours is in stock nearby', body: 'Spin Cycle Records · 3.2 mi · $26 · New', link: '/albums/1/stores', created_at: '2026-10-22T11:48:00', read: false },
  { id: 2, kind: 'price', title: 'Price drop on Rumours', body: 'Second Pressing dropped it to $18, under your $20 alert', link: '/albums/1/stores', created_at: '2026-10-22T11:00:00', read: false },
  { id: 3, kind: 'store', title: 'Spin Cycle Records: 3 new arrivals', body: '1 on your wishlist', link: '/stores/1', created_at: '2026-10-21T12:00:00', read: true }] };

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 19);
export const hold = (id: number, state: string, hoursLeft: number, extra: Record<string, unknown> = {}) => ({
  id, state, album: { id: 1, title: 'Rumours', artist: 'Fleetwood Mac', cover_url: null }, pressing_note: '180g reissue',
  store: { id: 1, name: 'Spin Cycle Records', area: 'Chelsea', phone: '+1 212 555 0101', lat: 40.75, lng: -74 },
  price: 26, condition: 'New', held_until: iso(Date.now() + hoursLeft * 3_600_000), created_at: iso(Date.now() - 86_400_000),
  closed_at: null, listing_id: 1, still_listed: true, price_now: 26, wishlist_item_id: 7, copy_id: null, extensions_left: 11, ...extra });
const holds = { waiting: [hold(1, 'held', 28)], past: [
  hold(2, 'expired', -30, { album: { id: 2, title: 'Tusk', artist: 'Fleetwood Mac', cover_url: null } }),
  hold(3, 'picked_up', -200, { closed_at: '2026-10-10T15:00:00', copy_id: 5 })] };

const arrival = (id: number, title: string, days: number, onWishlist = false) => ({ listing_id: id, album_id: 1, title, artist: 'Fleetwood Mac',
  cover_url: null, pressing_note: '180g reissue', condition: 'New', price: 26,
  first_seen_at: new Date(Date.UTC(2026, 9, 22 - days, 12)).toISOString().slice(0, 19), on_wishlist: onWishlist });
const storeProfile = { id: 1, name: 'Spin Cycle Records', area: 'Chelsea', address: '12 W 18th St, New York, NY', phone: '+1 212 555 0101',
  website: 'https://spincycle.example', lat: 40.75, lng: -74, distance_mi: 3.2,
  hours_week: [[['11:00', '20:00']], [['11:00', '20:00']], [['11:00', '20:00']], [['11:00', '20:00']], [['11:00', '21:00']], [['10:00', '21:00']], [['12:00', '18:00']]],
  hours_text: 'Mo-Th 11:00-20:00; Fr 11:00-21:00; Sa 10:00-21:00; Su 12:00-18:00', stock_source: 'discogs', in_stock: 42,
  top_genres: ['Rock', 'Jazz', 'Soul'], new_arrivals: [arrival(1, 'Rumours', 1, true), arrival(2, 'Tusk', 3), arrival(3, 'Mirage', 9)],
  wishlist_matches: [arrival(1, 'Rumours', 1, true)], following: false };

// Crate-digging route (#56): two shops for Fewest stops, a third for Most wishlist finds.
const find = (item: number, title: string, price: number, condition: string, extra = {}) => ({ item_id: item, album_id: item, title, artist: `${title} artist`,
  listing_id: item, price, condition, out_of_date: false, discogs_url: null, ...extra });
const week = (from: string, to: string) => Array.from({ length: 7 }, () => [[from, to]]);
const stops = [
  { store_id: 1, name: 'Spin Cycle Records', phone: '+1 212 555 0101', lat: 40.76, lng: -74.0, leg_mi: 3.2, hours_week: week('00:00', '24:00'),
    finds: [find(1, 'Rumours', 26, 'New', { discogs_url: 'https://www.discogs.com/sell/item/1' }), find(2, 'Purple Rain', 24, 'VG+')] },
  { store_id: 2, name: 'Second Pressing', phone: null, lat: 40.72, lng: -73.95, leg_mi: 5.5, hours_week: null, finds: [find(3, 'Blue', 18.5, 'VG+')] },
  { store_id: 3, name: 'Groove Merchant', phone: '+1 973 555 0103', lat: 40.82, lng: -74.2, leg_mi: 13, hours_week: Array.from({ length: 7 }, () => []),
    finds: [find(4, 'Blonde', 28, 'New', { out_of_date: true })] }];
const outOfStock = [{ item_id: 5, title: 'Aja', reason: 'out_of_stock', store_name: null, distance_mi: null }, { item_id: 6, title: 'Low', reason: 'out_of_stock', store_name: null, distance_mi: null }];
export const route = { zip: '10011', radius_mi: 25, start_lat: 40.7418, start_lng: -74.004, wishlist_count: 6, missing: [], nearest: null,
  fewest: { total_mi: 8.7, stops: stops.slice(0, 2), left_out: [{ item_id: 4, title: 'Blonde', reason: 'elsewhere', store_name: 'Groove Merchant', distance_mi: 14.2 }, ...outOfStock] },
  most: { total_mi: 21.7, stops, left_out: outOfStock } };

// Record Store Day (#57): 12 days away, made-up releases and shops.
const localDay = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const dropDay = (days = 12, releases = 6) => ({ name: 'Record Store Day', day: localDay(days), releases });
const release = (id: number, artist_: string, title: string, format: string | null, details: string | null) => ({ id, artist: artist_, title, format, details });
const dropShop = (id: number, name: string, distance_mi: number, doors: string | null, expects: number[] | null, phone: string | null = `+1 212 555 010${id}`) =>
  ({ store_id: id, name, phone, lat: 40.74 + id / 100, lng: -74, distance_mi, doors, expects });
export const dropPlan = { drop_day: dropDay(), zip: '10011', radius_mi: 25, nearest: null, picks: [1, 3],
  releases: [release(5, 'Ada Brennan', 'Hollow Pines', 'LP', 'Numbered'), release(4, 'Copper Static', 'Tidal (Remixes)', '12″', 'Clear vinyl'),
    release(1, 'Lowlight Choir', 'Night Garden', '2×LP', 'Smoke vinyl · 3,000 copies'), release(3, 'Marisol Kane', 'Demos & Detours', '10″', 'Picture disc'),
    release(6, 'The Late Trains', 'Porch Songs', null, null), release(2, 'The Velvet Hours', 'Live at the Paradise', 'LP', 'First vinyl release')],
  shops: [dropShop(1, 'Spin Cycle Records', 3.2, 'Doors 7 am · Line wristbands at 6', [1, 3, 4]), dropShop(2, 'Second Pressing', 8.7, 'Doors 8 am · Limit 1 per title', [1]),
    dropShop(3, 'Groove Merchant', 21.4, null, null, null)] };
export const dropRoute = { drop_day: dropDay(), zip: '10011', radius_mi: 25, start_lat: 40.7418, start_lng: -74.004, total_mi: 21.7, nearest: null, unplaced: [], stops: [
  { store_id: 1, name: 'Spin Cycle Records', phone: '+1 212 555 0101', lat: 40.76, lng: -74.0, leg_mi: 3.2, doors: 'Doors 7 am · Line wristbands at 6', stock_shared: true, picks: ['Night Garden', 'Demos & Detours'] },
  { store_id: 2, name: 'Second Pressing', phone: null, lat: 40.72, lng: -73.95, leg_mi: 5.5, doors: 'Doors 8 am · Limit 1 per title', stock_shared: true, picks: ['Night Garden'] },
  { store_id: 3, name: 'Groove Merchant', phone: '+1 973 555 0103', lat: 40.82, lng: -74.2, leg_mi: 13, doors: null, stock_shared: false, picks: [] }] };

const ROUTES: [RegExp, unknown][] = [
  [/\/api\/drop-day$/, { drop_day: null }],  // most of the year; a test that wants the card routes it itself
  [/\/api\/drop-day\/plan\?/, dropPlan],
  [/\/api\/drop-day\/route\?/, dropRoute],
  [/\/api\/stores\?/, { zip: '10011', radius_mi: 25, total: 2, shops: [
    { store_id: 1, name: 'Spin Cycle Records', area: 'Chelsea', distance_mi: 0.4 }, { store_id: 9, name: 'Side B Listening Room', area: 'Hoboken, NJ', distance_mi: 1.5 }] }],
  [/\/api\/stores\/\d+(\?|$)/, storeProfile],
  [/\/api\/barcode\/0{6,}/, { code: '000000000000', matches: [] }],
  [/\/api\/barcode\/\d+$/, { code: '012345678905', matches: [{ album: { id: 1, title: 'Rumours', year: 1977, artist: 'Fleetwood Mac', cover_url: null },
    pressing: { id: 12, note: '180g reissue', label: 'Warner Bros.', format: 'LP', catalog_no: null },
    owned: [{ id: 5, media_grade: 'NM', sleeve_grade: 'VG+' }], on_wishlist: true }] }],
  [/\/api\/me\/holds\/count$/, { waiting: 1 }],
  [/\/api\/me\/holds\/2$/, holds.past[0]],
  [/\/api\/me\/holds\/\d+$/, holds.waiting[0]],
  [/\/api\/me\/holds$/, holds],
  [/\/api\/me\/notifications\/unread$/, { unread: 2 }],
  [/\/api\/me\/notifications$/, inbox],
  [/\/api\/auth\/me$/, { id: 1, username: 'crate_digger', email: 'collector@example.com', email_verified: true, sign_in_methods: ['password'], photo: null }],
  [/\/api\/auth\/providers$/, { google: true }],
  [/\/api\/me\/wishlist\/route\?/, route],
  [/\/api\/me\/wishlist\/albums$/, { album_ids: [1] }],
  [/\/api\/me\/wishlist\?/, { items: [{ id: 7, album: copy.album, pressing_id: null, pressing_note: null, max_price: 35, min_condition: null,
    pressings: [{ id: 11, note: 'Original press' }], store_count: 2, nearest: { store_name: 'Spin Cycle Records', distance_mi: 0.4, price: 26 },
    cheapest: { store_name: 'Second Pressing', distance_mi: 5.4, price: 18 }, nearest_outside_mi: null }] }],
  [/\/api\/me\/collection\/owned/, { copies: { 12: 1 } }],
  [/\/api\/me\/collection\/\d+\/value$/, { status: 'ok', amount: 32.5, media_grade: 'NM', pressing_note: '180g reissue', discogs_url: 'https://www.discogs.com/release/12' }],
  [/\/api\/me\/collection\/\d+$/, { ...copy, estimates: true, pressings: [{ id: 11, note: 'Original press', detail: 'LP' }, { id: 12, note: '180g reissue', detail: 'LP' }] }],
  [/\/api\/me\/collection\?/, { items: [copy], stats: { records: 1, artists: 1, duplicates: 0, wishlist: 1, paid_total: 26, paid_copies: 1 } }],
  [/\/api\/me\/settings$/, settings],
  [/\/api\/me\/import\/discogs$/, { configured: true, connected: true, username: 'crate_digger',
    job: { id: 1, status: 'done', added: 12, wishlisted: 3, skipped: 1, looking_up: 0, not_found: 0, error: null } }],
  [/\/api\/search\?/, { albums: [album], artists: [] }],
  [/\/api\/artists\/\d+/, { ...artist, bio: 'British-American rock band formed in London in 1967.', origin: 'London', image_url: null,
    genres: ['Rock'], discogs_url: 'https://www.discogs.com/artist/1', discography: { Studio: [album], Live: [], Compilations: [] } }],
  [/\/api\/albums\/\d+\/online$/, { album_id: 1, album_title: 'Rumours', artist_name: 'Fleetwood Mac',
    sellers: [{ name: 'Discogs marketplace', url: 'https://www.discogs.com/sell/list?q=Rumours' }] }],
  [/\/api\/albums\/\d+\/stock\?/, { album_id: 1, zip: '10011', radius_mi: 25, center_lat: 40.74, center_lng: -74, nearest_outside_mi: null,
    stores: [store(1, 'Spin Cycle Records', 'verified', 26, 0.4), store(2, 'Groove Merchant', 'out_of_date', 28, 21.4)],
    other_shops: [{ store_id: 9, name: 'Side B Listening Room', area: 'Hoboken, NJ', distance_mi: 1.5, phone: '(201) 555-0142', lat: 40.744, lng: -74.03 }] }],
  [/\/api\/albums\/\d+(\?|$)/, album],
  [/\/api\/listings\/\d+$/, { listing_id: 1, album: { id: 1, title: 'Rumours', year: 1977, artist: 'Fleetwood Mac', cover_url: null },
    pressing: { id: 12, note: '180g reissue', label: 'Warner Bros.', format: 'LP' }, store: { id: 1, name: 'Spin Cycle Records', area: 'Chelsea',
      address: '1 Test St', phone: '(212) 555-0101', website: 'https://spin.example', lat: 40.75, lng: -74 },
    price: 26, condition: 'New', quantity: 1, freshness: 'verified', discogs_url: null }],
  [/\/api\/stock\/\d+$/, { listing_id: 1, store: { id: 1, name: 'Spin Cycle Records' }, album: { id: 1, title: 'Rumours' },
    pressing_note: '180g reissue', price: 26, condition: 'New', quantity: 1, source: 'manual', freshness: 'current', last_updated_at: null, reported_today: false }],
  [/\/api\/stores\/\d+\/sighting\?/, { store: { id: 9, name: 'Side B Listening Room', area: 'Hoboken, NJ' },
    album: { id: 1, title: 'Rumours', artist: 'Fleetwood Mac' }, pressings: [{ id: 11, note: 'Original press', detail: 'LP' }] }],
];

export async function fakeApi(page: Page, { signedIn = true } = {}) {
  await page.route('**/api/**', (route) => {
    const url = route.request().url();
    if (!signedIn && /\/api\/(auth\/me|me\/)/.test(url)) return route.fulfill({ status: 401, json: { detail: 'Not signed in' } });
    const match = ROUTES.find(([pattern]) => pattern.test(url));
    return match ? route.fulfill({ json: match[1] }) : route.fulfill({ status: 404, json: { detail: 'Not found' } });
  });
}
