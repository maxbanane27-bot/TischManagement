export type Role = 'admin' | 'desk' | 'display';

export interface User {
  id: number;
  username: string;
  display_name: string;
  role: Role;
}

export interface Room {
  id: number;
  name: string;
  sort_order: number;
  active: boolean;
}

export interface TableType {
  id: number;
  name: string;
  kind: 'pool' | 'snooker';
  sort_order: number;
  active: boolean;
}

/** What can be reserved: billiard tables, plus places without tariff and payment */
export type ReservationKind = 'pool' | 'snooker' | 'dart' | 'gastro';

export interface Place {
  id: number;
  kind: 'dart' | 'gastro';
  number: number;
  active: boolean;
}

/** Desk team member (a name to choose from, not a login) */
export interface Staff {
  id: number;
  name: string;
  sort_order: number;
  active: boolean;
}

export interface Category {
  id: number;
  name: string;
  description: string | null;
  earns_bonus: boolean;
  is_default: boolean;
  monitored: boolean;
  color: string;
  sort_order: number;
  active: boolean;
}

export interface Accessory {
  id: number;
  name: string;
  price_cents: number;
  is_cue: boolean;
  sort_order: number;
  active: boolean;
}

export interface CancelReason {
  id: number;
  label: string;
  sort_order: number;
  active: boolean;
}

export interface Tariff {
  customer_category_id: number;
  table_type_id: number;
  price_per_hour_cents: number;
}

export interface TableConfig {
  id: number;
  number: number;
  room_id: number;
  table_type_id: number;
  type_name: string;
  kind: 'pool' | 'snooker';
  pos_x: number;
  pos_y: number;
  rotation: number;
  scale: number;
  active: boolean;
  note: string | null;
}

export interface Settings {
  business: { name: string; address: string; phone: string; email: string; uid: string; receiptFooter: string };
  billing: {
    incrementMinutes: number;
    minimumMinutes: number;
    vatPercent: number;
    maxCues: number;
    freeCancelMinutes: number;
    dayChangeHour: number;
    reservationLeadMinutes: number;
    reservationDefaultMinutes: number;
  };
  bonus: { enabled: boolean; pointsPerHour: number; pointsPerSession: number; redeemThresholdPoints: number; redeemMinutes: number };
}

export interface Config {
  settings: Settings;
  rooms: Room[];
  tableTypes: TableType[];
  categories: Category[];
  tariffs: Tariff[];
  accessories: Accessory[];
  cancelReasons: CancelReason[];
  tables: TableConfig[];
  clubs: { id: number; name: string; active: boolean }[];
  places: Place[];
  staff: Staff[];
}

export interface FloorTable extends TableConfig {
  session_id: number | null;
  session_started_at: string | null;
  segment_started_at: string | null;
  persons: number | null;
  customer_name: string | null;
  category_name: string | null;
  category_color: string | null;
  member_name: string | null;
  cues: number;
  segment_count: number;
  res_id: number | null;
  res_name: string | null;
  res_starts_at: string | null;
  res_ends_at: string | null;
  res_persons: number | null;
}

export interface Floor {
  rooms: Room[];
  tables: FloorTable[];
  serverTime: string;
}

export interface BillSegment {
  id: number;
  tableId: number;
  tableNumber: number;
  tableTypeName: string;
  startedAt: string;
  endedAt: string | null;
  pricePerHourCents: number;
  minutes: number;
  billedMinutes: number;
  costCents: number;
}

export interface BillItem {
  id: number;
  name: string;
  unitPriceCents: number;
  quantity: number;
  isCue: boolean;
  totalCents: number;
  addedAt?: string;
}

export interface Bill {
  segments: BillSegment[];
  items: BillItem[];
  rawMinutes: number;
  billedMinutes: number;
  timeCents: number;
  itemsCents: number;
  bonusMinutes: number;
  discountCents: number;
  totalCents: number;
  vatPercent: number;
  vatCents: number;
  netCents: number;
}

export interface SessionRow {
  id: number;
  status: 'running' | 'finished' | 'cancelled';
  customer_category_id: number;
  category_name: string;
  member_id: number | null;
  member_name: string | null;
  member_no: string | null;
  member_has_photo: boolean | null;
  club_name: string | null;
  customer_name: string | null;
  persons: number;
  notes: string | null;
  started_at: string;
  ended_at: string | null;
  business_date: string | null;
  payment_method: string | null;
  receipt_no: number | null;
  cancel_reason: string | null;
  cancel_note: string | null;
  cancelled_by_name: string | null;
  total_cents: number | null;
  bonus_points_earned: number | null;
  bonus_points_redeemed: number | null;
  started_by_name: string | null;
  ended_by_name: string | null;
}

export interface SessionDetail {
  session: SessionRow;
  bill: Bill;
  items: BillItem[];
  bonus: {
    enabled: boolean;
    balance: number;
    rewardsAvailable: number;
    redeemMinutes: number;
    thresholdPoints: number;
    canEarn: boolean;
    pointsPreview: number;
  };
  freeCancelMinutes: number;
  serverTime: string;
}

export interface Member {
  id: number;
  member_no: string | null;
  first_name: string;
  last_name: string;
  phone: string | null;
  email: string | null;
  birthday: string | null;
  birthday_mail_consent_at: string | null;
  customer_category_id: number;
  category_name: string;
  category_color: string;
  club_id: number | null;
  club_name: string | null;
  notes: string | null;
  active: boolean;
  has_photo: boolean;
  bonus_points: number;
  last_visit: string | null;
}

export interface RecentBooking {
  id: number;
  status: string;
  started_at: string;
  ended_at: string;
  total_cents: number | null;
  billed_minutes: number | null;
  persons: number;
  receipt_no: number | null;
  payment_method: string | null;
  customer_name: string | null;
  category_name: string;
  member_name: string | null;
}

export interface Reservation {
  id: number;
  table_id: number | null;
  place_id: number | null;
  kind: ReservationKind;
  /** Number of the table or place */
  table_number: number;
  room_id: number | null;
  type_name: string;
  customer_name: string;
  phone: string | null;
  /** Mandatory; null only for reservations from before the field existed */
  email: string | null;
  member_id: number | null;
  member_name: string | null;
  /** Address stored with the member (the reservation has its own) */
  member_email: string | null;
  persons: number;
  starts_at: string;
  ends_at: string;
  notes: string | null;
  status: 'booked' | 'checked_in' | 'cancelled' | 'no_show';
  session_id: number | null;
  created_by_name: string | null;
  cancelled_by_name: string | null;
  cancelled_at: string | null;
  /** Set if it belongs to a series ("every Monday") */
  series_id: number | null;
  series_every_weeks: number | null;
  /** Dates of the series still booked from this one on (including it) */
  series_open: number;
}

/** Creating or changing several dates of a series - saved = 0: nothing was saved because of the conflicts */
export interface SeriesResult {
  saved: number;
  free: number;
  conflicts: { starts_at: string; taken_by: string }[];
}

/** /api/display - everything the customer screen may know */
export interface DisplayView {
  kind: 'bill' | 'interim' | 'paid';
  tableNumber: number;
  tableTypeName: string;
  tableKind: 'pool' | 'snooker';
  startedAt: string;
  persons: number;
  paymentMethod: string | null;
  bill: Bill;
  bonus: { enabled: boolean; balance: number; points: number };
}

export interface DisplayPromo {
  business: { name: string; phone: string };
  types: {
    id: number;
    name: string;
    kind: 'pool' | 'snooker';
    prices: { categoryId: number; name: string; isDefault: boolean; pricePerHourCents: number }[];
  }[];
  accessories: { name: string; priceCents: number }[];
  perMinute: boolean;
  bonus: { enabled: boolean; pointsPerHour: number; thresholdPoints: number; redeemMinutes: number; categories: string[] };
  today: { open: string; close: string } | null;
}

export interface CustomerDisplay {
  view: DisplayView | null;
  promo: DisplayPromo;
  serverTime: string;
}
