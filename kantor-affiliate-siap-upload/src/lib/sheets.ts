import { google, type sheets_v4 } from "googleapis";
import type {
  Availability,
  Hook,
  InventoryStats,
  LogPostedInput,
  LogPostedResult,
  Product,
} from "@/types/affiliate";

/* -------------------------------------------------------------------------- */
/* Konstanta                                                                  */
/* -------------------------------------------------------------------------- */

const TZ = "Asia/Jakarta";
export const COOLDOWN_DAYS = 7;

const TAB = {
  PRODUK: "Produk",
  HOOK: "Bank Hook",
  KALENDER: "Kalender Konten",
} as const;

const PRODUK_FIRST_ROW = 6; // baris 5 = contoh, jangan dibaca
const PRODUK_LAST_ROW = 104;
const HOOK_FIRST_ROW = 5;
const HOOK_LAST_ROW = 50;
const KALENDER_FIRST_ROW = 6; // baris 5 = contoh, jangan ditimpa
const KALENDER_LAST_ROW = 1000;

const MONTHS_ID = [
  "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
  "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
];
const DAYS_ID = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];

/* -------------------------------------------------------------------------- */
/* Tanggal (Asia/Jakarta)                                                     */
/* -------------------------------------------------------------------------- */

function jakartaParts(date: Date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { year: get("year"), month: get("month"), day: get("day") };
}

/** YYYY-MM-DD menurut WIB. */
export function todayISO(date: Date = new Date()): string {
  const { year, month, day } = jakartaParts(date);
  return `${year}-${month}-${day}`;
}

function isoToDayNumber(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000;
}

/** Selisih hari (WIB) antara hari ini dan tanggal ISO; null jika tidak valid. */
export function daysSince(iso: string | null): number | null {
  if (!iso) return null;
  const then = isoToDayNumber(iso);
  const now = isoToDayNumber(todayISO());
  if (then === null || now === null) return null;
  return Math.round(now - then);
}

/** "2026-12-02" -> "02 Des 2026" */
export function formatIndonesianDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${m[3]} ${MONTHS_ID[Number(m[2]) - 1]} ${m[1]}`;
}

/** "2026-12-02" -> "Rabu" */
export function dayNameID(iso: string): string {
  const n = isoToDayNumber(iso);
  if (n === null) return "";
  return DAYS_ID[new Date(n * 86_400_000).getUTCDay()];
}

/* -------------------------------------------------------------------------- */
/* Client                                                                     */
/* -------------------------------------------------------------------------- */

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Environment variable ${name} belum diisi`);
  return v;
}

function getSheets(): sheets_v4.Sheets {
  const privateKey = requireEnv("GOOGLE_PRIVATE_KEY")
    .replace(/^"|"$/g, "")
    .replace(/\\n/g, "\n");
  const auth = new google.auth.JWT({
    email: requireEnv("GOOGLE_SERVICE_ACCOUNT_EMAIL"),
    key: privateKey,
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });
  return google.sheets({ version: "v4", auth });
}

const spreadsheetId = () => requireEnv("GOOGLE_SHEETS_ID");
const range = (tab: string, a1: string) => `'${tab}'!${a1}`;

/* -------------------------------------------------------------------------- */
/* Parsing                                                                    */
/* -------------------------------------------------------------------------- */

type Row = unknown[];
const cell = (row: Row, i: number): string => String(row[i] ?? "").trim();

/** Parse angka gaya Indonesia: "Rp 150.000", "5,5%", "12.5", "1.250.000". */
function parseNumber(raw: string): number | null {
  let s = raw.replace(/rp|%|\s/gi, "");
  if (!s) return null;
  const hasDot = s.includes(".");
  const hasComma = s.includes(",");
  if (hasDot && hasComma) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (hasComma) {
    s = s.replace(",", ".");
  } else if (hasDot && /^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, "");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function isValidLink(link: string): boolean {
  return link.length > 0 && !/contoh/i.test(link);
}

function parseProductRow(row: Row, rowIndex: number): Product | null {
  const id = cell(row, 0);
  const name = cell(row, 1);
  if (!id && !name) return null;

  const affiliateLink = cell(row, 7);
  const hasValidLink = isValidLink(affiliateLink);

  const rawLast = cell(row, 11);
  const lastPosted = /^\d{4}-\d{2}-\d{2}/.test(rawLast) ? rawLast.slice(0, 10) : null;
  const days = daysSince(lastPosted);

  let availability: Availability;
  if (!hasValidLink) availability = "link_kosong";
  else if (days !== null && days <= COOLDOWN_DAYS) availability = "cooldown";
  else availability = "ready";

  return {
    rowIndex,
    id,
    name,
    category: cell(row, 2),
    colorModel: cell(row, 3),
    price: parseNumber(cell(row, 4)),
    commissionPct: parseNumber(cell(row, 5)),
    commissionRp: parseNumber(cell(row, 6)),
    affiliateLink: hasValidLink ? affiliateLink : "",
    sheetStatus: cell(row, 8),
    usedBySelf: /^ya$/i.test(cell(row, 9)),
    storyAngle: cell(row, 10),
    lastPosted,
    daysSincePosted: days,
    hasValidLink,
    availability,
  };
}

/* -------------------------------------------------------------------------- */
/* Read                                                                       */
/* -------------------------------------------------------------------------- */

/** Semua baris Produk (baris 6+), termasuk yang link-nya kosong. */
export async function getProducts(): Promise<Product[]> {
  const res = await getSheets().spreadsheets.values.get({
    spreadsheetId: spreadsheetId(),
    range: range(TAB.PRODUK, `A${PRODUK_FIRST_ROW}:L${PRODUK_LAST_ROW}`),
    valueRenderOption: "FORMATTED_VALUE",
  });
  const rows = (res.data.values ?? []) as Row[];
  const products: Product[] = [];
  rows.forEach((row, i) => {
    const p = parseProductRow(row, PRODUK_FIRST_ROW + i);
    if (p) products.push(p);
  });
  return products;
}

export async function getProductByRow(rowIndex: number): Promise<Product | null> {
  if (rowIndex < PRODUK_FIRST_ROW) return null;
  const res = await getSheets().spreadsheets.values.get({
    spreadsheetId: spreadsheetId(),
    range: range(TAB.PRODUK, `A${rowIndex}:L${rowIndex}`),
    valueRenderOption: "FORMATTED_VALUE",
  });
  const row = (res.data.values?.[0] ?? []) as Row;
  return parseProductRow(row, rowIndex);
}

/** Produk yang boleh direkomendasikan: link valid + lewat cooldown. */
export function getEligibleProducts(
  products: Product[],
  excludeRowIndexes: number[] = []
): Product[] {
  return products.filter(
    (p) => p.availability === "ready" && !excludeRowIndexes.includes(p.rowIndex)
  );
}

/** Hook yang cocok untuk Threads (kolom C = "Threads" atau "Keduanya"). */
export async function getThreadsHooks(): Promise<Hook[]> {
  const res = await getSheets().spreadsheets.values.get({
    spreadsheetId: spreadsheetId(),
    range: range(TAB.HOOK, `A${HOOK_FIRST_ROW}:D${HOOK_LAST_ROW}`),
    valueRenderOption: "FORMATTED_VALUE",
  });
  const rows = (res.data.values ?? []) as Row[];
  return rows
    .map((r) => ({
      hook: cell(r, 0),
      type: cell(r, 1),
      suitableFor: cell(r, 2),
      used: cell(r, 3),
    }))
    .filter((h) => h.hook && /^(threads|keduanya)$/i.test(h.suitableFor));
}

export function getInventoryStats(products: Product[]): InventoryStats {
  const active = products.filter((p) => p.hasValidLink);
  let top: Product | null = null;
  for (const p of active) {
    const score = p.commissionRp ?? 0;
    const topScore = top?.commissionRp ?? -1;
    if (
      !top ||
      score > topScore ||
      (score === topScore && (p.commissionPct ?? 0) > (top.commissionPct ?? 0))
    ) {
      top = p;
    }
  }
  const label = top
    ? [
        top.commissionPct !== null ? `${top.commissionPct}%` : "",
        top.commissionRp !== null
          ? `Rp${top.commissionRp.toLocaleString("id-ID")}`
          : "",
      ]
        .filter(Boolean)
        .join(" / ") || "-"
    : "";

  return {
    totalActive: active.length,
    ready: active.filter((p) => p.availability === "ready").length,
    cooldown: active.filter((p) => p.availability === "cooldown").length,
    missingLinkNames: products.filter((p) => !p.hasValidLink).map((p) => p.name || p.id),
    topCommission: top ? { name: top.name, label } : null,
  };
}

/* -------------------------------------------------------------------------- */
/* Write                                                                      */
/* -------------------------------------------------------------------------- */

/** Pastikan header Produk!L4 terisi. */
export async function ensureProdukHeader(): Promise<void> {
  const sheets = getSheets();
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: spreadsheetId(),
    range: range(TAB.PRODUK, "L4"),
  });
  if (!String(res.data.values?.[0]?.[0] ?? "").trim()) {
    await sheets.spreadsheets.values.update({
      spreadsheetId: spreadsheetId(),
      range: range(TAB.PRODUK, "L4"),
      valueInputOption: "RAW",
      requestBody: { values: [["Terakhir Diposting"]] },
    });
  }
}

/** Pisahkan kalimat pertama (hook) dari sisa cerita. */
export function splitHookAndStory(text: string): { hook: string; story: string } {
  const clean = text.trim();
  const m = /^([\s\S]+?[.!?…]+)(?:\s+([\s\S]*))?$/.exec(clean);
  if (!m) return { hook: clean, story: "" };
  return { hook: m[1].trim(), story: (m[2] ?? "").trim() };
}

/**
 * Dual-sync: tulis Kalender Konten dulu, baru Produk!L.
 * Idempoten: tombol yang ditekan dua kali tidak membuat baris ganda.
 */
export async function logPostedItem(input: LogPostedInput): Promise<LogPostedResult> {
  const { rowIndex, draftText } = input;
  if (!draftText.trim()) throw new Error("Teks draft kosong");

  const product = await getProductByRow(rowIndex);
  if (!product || !product.id) {
    throw new Error(`Produk di baris ${rowIndex} tidak ditemukan`);
  }

  const sheets = getSheets();
  const id = spreadsheetId();
  const today = todayISO();
  const tanggal = formatIndonesianDate(today);
  const hari = dayNameID(today);
  const { hook, story } = splitHookAndStory(draftText);

  const kal = await sheets.spreadsheets.values.get({
    spreadsheetId: id,
    range: range(TAB.KALENDER, `A${KALENDER_FIRST_ROW}:G${KALENDER_LAST_ROW}`),
    valueRenderOption: "FORMATTED_VALUE",
  });
  const rows = (kal.data.values ?? []) as Row[];

  const duplicate = rows.some(
    (r) =>
      cell(r, 0) === tanggal &&
      cell(r, 3).toLowerCase() === product.id.toLowerCase() &&
      cell(r, 6) === hook
  );
  if (duplicate) {
    return {
      ok: true,
      duplicate: true,
      date: today,
      kalenderRow: null,
      productId: product.id,
      productName: product.name,
    };
  }

  const emptyIdx = rows.findIndex((r) => r.every((c) => !String(c ?? "").trim()));
  const kalenderRow = KALENDER_FIRST_ROW + (emptyIdx === -1 ? rows.length : emptyIdx);
  if (kalenderRow > KALENDER_LAST_ROW) throw new Error("Kalender Konten penuh");

  // 1) Kalender Konten (RAW agar "02 Des 2026" tetap teks)
  await sheets.spreadsheets.values.update({
    spreadsheetId: id,
    range: range(TAB.KALENDER, `A${kalenderRow}:J${kalenderRow}`),
    valueInputOption: "RAW",
    requestBody: {
      values: [
        [tanggal, hari, "Threads", product.id, product.name, "Cerita pendek", hook, story, "Posted", ""],
      ],
    },
  });

  // 2) Produk!L{row}
  await ensureProdukHeader();
  await sheets.spreadsheets.values.update({
    spreadsheetId: id,
    range: range(TAB.PRODUK, `L${rowIndex}`),
    valueInputOption: "RAW",
    requestBody: { values: [[today]] },
  });

  return {
    ok: true,
    duplicate: false,
    date: today,
    kalenderRow,
    productId: product.id,
    productName: product.name,
  };
}
