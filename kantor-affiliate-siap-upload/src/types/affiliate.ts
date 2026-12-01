export type Availability = "ready" | "cooldown" | "link_kosong";

export type PostedOption = "A" | "B";

export interface Product {
  /** Nomor baris asli di tab Produk (mulai dari 6). */
  rowIndex: number;
  id: string;
  name: string;
  category: string;
  colorModel: string;
  price: number | null;
  commissionPct: number | null;
  commissionRp: number | null;
  affiliateLink: string;
  sheetStatus: string;
  usedBySelf: boolean;
  storyAngle: string;
  /** YYYY-MM-DD atau null. */
  lastPosted: string | null;
  daysSincePosted: number | null;
  hasValidLink: boolean;
  availability: Availability;
}

export interface Hook {
  hook: string;
  type: string;
  suitableFor: string;
  used: string;
}

export interface Recommendation {
  row_index: number;
  product_id: string;
  product_name: string;
  category: string;
  commission_info: string;
  rina_reason: string;
  option_a_story: string;
  option_b_review: string;
  reply_link_copy: string;
  affiliate_link: string;
}

export interface BriefingResult {
  summary_title: string;
  team_note: string;
  recommendations: Recommendation[];
}

export interface LogPostedInput {
  rowIndex: number;
  option: PostedOption;
  draftText: string;
}

export interface LogPostedResult {
  ok: boolean;
  /** true jika entri yang sama sudah ada hari ini (tidak ditulis ulang). */
  duplicate: boolean;
  date: string;
  kalenderRow: number | null;
  productId: string;
  productName: string;
}

export interface InventoryStats {
  totalActive: number;
  ready: number;
  cooldown: number;
  missingLinkNames: string[];
  topCommission: { name: string; label: string } | null;
}
