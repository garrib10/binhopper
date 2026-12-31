// Generated from backend/openapi.json by backend/scripts/export_openapi.py (#68).
// Do not edit: change the Pydantic models, then run `python -m scripts.export_openapi`.

export interface AlertChange {
  on: boolean;
  max_price?: number | null;
  radius_mi?: 10 | 25 | 50 | 100 | null;
  min_condition?: string | null;
}

export interface AlertView {
  on: boolean;
  max_price: number | null;
  radius_mi: number | null;
  min_condition: string | null;
  home_zip: string | null;
}

export interface AppAddress {
  app_url: string;
}

export interface CopyChange {
  media_grade?: string | null;
  sleeve_grade?: string | null;
  price_paid?: number | null;
  bought_at?: string | null;
  notes?: string | null;
  pressing_id: number;
}

export interface CopyValue {
  status: "ok" | "no_condition" | "none" | "unavailable" | "off";
  amount?: number | null;
  media_grade?: string | null;
  pressing_note?: string | null;
  discogs_url?: string | null;
}

export interface CrateRoute {
  zip: string;
  radius_mi: number;
  start_lat: number;
  start_lng: number;
  wishlist_count: number;
  fewest: RoutePlan | null;
  most: RoutePlan | null;
  missing: string[];
  nearest: RouteNearest | null;
}

export interface Credentials {
  email: string;
  password: string;
}

export interface DropDayAnswer {
  drop_day: DropDayView | null;
}

export interface DropDayView {
  name: string;
  day: string;
  releases: number;
}

export interface DropNearest {
  name: string;
  distance_mi: number;
  radius_mi: number | null;
}

export interface DropPlan {
  drop_day: DropDayView | null;
  zip: string;
  radius_mi: number;
  releases: DropReleaseView[];
  picks: number[];
  shops: DropShopView[];
  nearest: DropNearest | null;
}

export interface DropReleaseView {
  id: number;
  artist: string;
  title: string;
  format: string | null;
  details: string | null;
}

export interface DropRoute {
  drop_day: DropDayView | null;
  zip: string;
  radius_mi: number;
  start_lat: number;
  start_lng: number;
  total_mi: number;
  stops: DropStop[];
  unplaced: string[];
  nearest: DropNearest | null;
}

export interface DropShopView {
  store_id: number;
  name: string;
  phone: string | null;
  lat: number;
  lng: number;
  distance_mi: number;
  doors: string | null;
  expects: number[] | null;
}

export interface DropStop {
  store_id: number;
  name: string;
  phone: string | null;
  lat: number;
  lng: number;
  leg_mi: number;
  doors: string | null;
  stock_shared: boolean;
  picks: string[];
}

export interface EmailBody {
  email: string;
}

export interface Extend {
  hours?: 24 | 48;
}

export type Freshness = "verified" | "current" | "out_of_date" | "reported_missing";

export interface GotIt {
  listing_id: number;
  another_copy?: boolean;
}

export interface HTTPValidationError {
  detail?: ValidationError[];
}

export interface HoldAlbum {
  id: number;
  title: string;
  artist: string;
  cover_url: string | null;
}

export interface HoldCount {
  waiting: number;
}

export interface HoldList {
  waiting: HoldView[];
  past: HoldView[];
}

export interface HoldStore {
  id: number;
  name: string;
  area: string | null;
  phone: string | null;
  lat: number;
  lng: number;
}

export interface HoldView {
  id: number;
  state: "held" | "expired" | "picked_up" | "cancelled";
  album: HoldAlbum;
  pressing_note: string | null;
  store: HoldStore;
  price: number;
  condition: string;
  held_until: string;
  created_at: string;
  closed_at: string | null;
  listing_id: number | null;
  still_listed: boolean;
  price_now: number | null;
  wishlist_item_id: number | null;
  copy_id: number | null;
  extensions_left: number;
}

export interface ImportChoice {
  collection?: boolean;
  wantlist?: boolean;
}

export interface Inbox {
  unread: number;
  items: NotificationView[];
}

export interface ListingReport {
  result: "present" | "missing" | "different_price";
  reported_price?: number | null;
}

export interface NearbyShop {
  store_id: number;
  name: string;
  area: string | null;
  distance_mi: number;
}

export interface NearbyShops {
  zip: string;
  radius_mi: number;
  total: number;
  shops: NearbyShop[];
  nearest_outside_mi: number | null;
  nearest_outside_radius_mi: number | null;
}

export interface NearbyStockResponse {
  album_id: number;
  zip: string;
  radius_mi: number;
  center_lat: number;
  center_lng: number;
  stores: NearbyStore[];
  nearest_outside_mi: number | null;
  nearest_outside_radius_mi: number | null;
  other_shops?: OtherShop[];
}

export interface NearbyStore {
  listing_id: number;
  store_id: number;
  store_name: string;
  area: string | null;
  distance_mi: number;
  pressing_id: number;
  pressing_note: string | null;
  price: number;
  condition: string;
  quantity: number;
  freshness: Freshness;
  last_updated_at: string | null;
  missing_reports?: number;
  lat: number;
  lng: number;
  phone: string | null;
  source?: string;
  discogs_url?: string | null;
}

export interface NewCopy {
  media_grade?: string | null;
  sleeve_grade?: string | null;
  price_paid?: number | null;
  bought_at?: string | null;
  notes?: string | null;
  pressing_id: number;
  another_copy?: boolean;
}

export interface NewHold {
  listing_id: number;
  hours?: 24 | 48 | 72 | 168;
}

export interface NewItem {
  pressing_id?: number | null;
  max_price?: number | null;
  min_condition?: string | null;
  album_id: number;
}

export interface NotificationView {
  id: number;
  kind: "stock" | "price" | "store" | "hold";
  title: string;
  body: string;
  link: string;
  created_at: string;
  read: boolean;
}

export interface OtherShop {
  store_id: number;
  name: string;
  area: string | null;
  distance_mi: number;
  phone: string | null;
  lat: number;
  lng: number;
}

export interface OwnedCopy {
  id: number;
  media_grade: string | null;
  sleeve_grade: string | null;
}

export interface PickedUp {
  another_copy?: boolean;
}

export interface ResetBody {
  token: string;
  password: string;
}

export interface RouteFind {
  item_id: number;
  album_id: number;
  title: string;
  artist: string;
  listing_id: number;
  price: number;
  condition: string;
  out_of_date: boolean;
  discogs_url: string | null;
}

export interface RouteLeftOut {
  item_id: number;
  title: string;
  reason: "elsewhere" | "missing" | "out_of_stock";
  store_name?: string | null;
  distance_mi?: number | null;
}

export interface RouteNearest {
  title: string;
  store_name: string;
  distance_mi: number;
  radius_mi: number | null;
}

export interface RoutePlan {
  total_mi: number;
  stops: RouteStop[];
  left_out: RouteLeftOut[];
}

export interface RouteStop {
  store_id: number;
  name: string;
  phone: string | null;
  lat: number;
  lng: number;
  leg_mi: number;
  hours_week: string[][][] | null;
  finds: RouteFind[];
}

export interface ScanAlbum {
  id: number;
  title: string;
  year: number | null;
  artist: string;
  cover_url: string | null;
}

export interface ScanMatch {
  album: ScanAlbum;
  pressing: ScanPressing;
  owned: OwnedCopy[];
  on_wishlist: boolean;
}

export interface ScanPressing {
  id: number;
  note: string | null;
  label: string | null;
  format: string;
  catalog_no: string | null;
}

export interface ScanResult {
  code: string;
  matches: ScanMatch[];
  discogs?: "none" | "unavailable" | "sign_in" | null;
}

export interface SettingsChange {
  username?: string | null;
  home_zip?: string | null;
  default_radius_mi?: 10 | 25 | 50 | 100 | null;
  theme?: "light" | "dark" | "system" | null;
  use_current_location?: boolean | null;
  privacy_profile?: "public" | "private" | null;
  privacy_collection?: "public" | "private" | null;
  privacy_wishlist?: "public" | "private" | null;
  favorite_genres?: string[] | null;
  notify_frequency?: "instant" | "digest" | "weekly" | null;
  notify_stock?: boolean | null;
  notify_price?: boolean | null;
  notify_stores?: boolean | null;
  notify_holds?: boolean | null;
}

export interface ShopSighting {
  album_id: number;
  pressing_id: number;
  condition: "New" | "Used";
  price: number;
}

export interface StoreProfile {
  id: number;
  name: string;
  area: string | null;
  address: string | null;
  phone: string | null;
  website: string | null;
  lat: number;
  lng: number;
  distance_mi: number | null;
  hours_week: string[][][] | null;
  hours_text: string | null;
  stock_source: string;
  in_stock: number;
  top_genres: string[];
  new_arrivals: StoreRecord[];
  wishlist_matches: StoreRecord[];
  following: boolean;
}

export interface StoreRecord {
  listing_id: number;
  album_id: number;
  title: string;
  artist: string;
  cover_url: string | null;
  pressing_note: string | null;
  condition: string;
  price: number;
  first_seen_at: string | null;
  on_wishlist: boolean;
}

export interface TokenBody {
  token: string;
}

export interface Unread {
  unread: number;
}

export interface ValidationError {
  loc: (string | number)[];
  msg: string;
  type: string;
  input?: unknown;
  ctx?: Record<string, unknown>;
}

export interface WishlistTarget {
  pressing_id?: number | null;
  max_price?: number | null;
  min_condition?: string | null;
}
