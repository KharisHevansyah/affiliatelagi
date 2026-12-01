import type { InventoryStats, PostedOption, Recommendation } from "@/types/affiliate";

/* -------------------------------------------------------------------------- */
/* Tipe minimal Telegram                                                      */
/* -------------------------------------------------------------------------- */

export interface TgMessage {
  message_id: number;
  chat: { id: number };
  text?: string;
}

export interface TgCallbackQuery {
  id: string;
  data?: string;
  message?: TgMessage;
}

export interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  callback_query?: TgCallbackQuery;
}

export interface InlineKeyboard {
  inline_keyboard: { text: string; callback_data: string }[][];
}

/* -------------------------------------------------------------------------- */
/* API                                                                        */
/* -------------------------------------------------------------------------- */

async function call<T = unknown>(method: string, payload: Record<string, unknown>): Promise<T> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN belum diisi");
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const json = (await res.json()) as { ok: boolean; result?: T; description?: string };
  if (!json.ok) throw new Error(`Telegram ${method}: ${json.description ?? res.status}`);
  return json.result as T;
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function sendMessage(
  chatId: number,
  html: string,
  extra: { reply_markup?: InlineKeyboard } = {}
) {
  return call("sendMessage", {
    chat_id: chatId,
    text: html,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    ...extra,
  });
}

export function sendChatAction(chatId: number, action = "typing") {
  return call("sendChatAction", { chat_id: chatId, action });
}

export function answerCallbackQuery(id: string, text: string) {
  return call("answerCallbackQuery", { callback_query_id: id, text });
}

export function editMessageText(
  chatId: number,
  messageId: number,
  html: string,
  replyMarkup: InlineKeyboard = { inline_keyboard: [] }
) {
  return call("editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text: html,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    reply_markup: replyMarkup,
  });
}

/* -------------------------------------------------------------------------- */
/* Kartu produk (1-tap copy via <code>)                                       */
/* -------------------------------------------------------------------------- */

const LABEL_A = "OPSI A (Cerita)";
const LABEL_B = "OPSI B (Mini-review)";
const LABEL_R = "BALASAN LINK (komentar pertama)";

export interface CardParts {
  head: string; // teks polos, baris pertama = judul
  a: string;
  b: string;
  reply: string;
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

export function renderCard(parts: CardParts, footer?: string): string {
  const [title, ...rest] = parts.head.split("\n");
  const headHtml = [`<b>${escapeHtml(title)}</b>`, ...rest.map(escapeHtml)].join("\n");
  const html = [
    headHtml,
    "",
    `<b>${LABEL_A}</b>`,
    `<code>${escapeHtml(parts.a)}</code>`,
    "",
    `<b>${LABEL_B}</b>`,
    `<code>${escapeHtml(parts.b)}</code>`,
    "",
    `<b>${LABEL_R}</b>`,
    `<code>${escapeHtml(parts.reply)}</code>`,
  ];
  if (footer) html.push("", `<b>${escapeHtml(footer)}</b>`);
  return html.join("\n");
}

export function formatProductCard(rec: Recommendation): string {
  const name = oneLine(rec.product_name);
  const base = [`📦 ${name}`, `🏷 ${oneLine(rec.category)} • 💰 ${oneLine(rec.commission_info)}`];
  const withReason = [...base, `🧠 Rina: ${oneLine(rec.rina_reason)}`].join("\n");

  const mk = (head: string) =>
    renderCard({ head, a: rec.option_a_story, b: rec.option_b_review, reply: rec.reply_link_copy });

  const full = mk(withReason);
  return full.length <= 4000 ? full : mk(base.join("\n"));
}

/** Baca kembali bagian kartu dari teks polos pesan Telegram (stateless). */
export function parseCard(plain: string): CardParts | null {
  const ia = plain.indexOf(LABEL_A);
  const ib = plain.indexOf(LABEL_B);
  const ir = plain.indexOf(LABEL_R);
  if (ia < 0 || ib < ia || ir < ib) return null;

  const head = plain.slice(0, ia).trim();
  const a = plain.slice(ia + LABEL_A.length, ib).trim();
  const b = plain.slice(ib + LABEL_B.length, ir).trim();
  let reply = plain.slice(ir + LABEL_R.length).trim();
  reply = reply.replace(/\n+✅ SUDAH DIPOSTING[\s\S]*$/, "").trim();

  if (!head || !a || !b) return null;
  return { head, a, b, reply };
}

export function cardKeyboard(rowIndex: number): InlineKeyboard {
  return {
    inline_keyboard: [
      [
        { text: "✅ Sudah Post Opsi A", callback_data: `done|A|${rowIndex}` },
        { text: "✅ Sudah Post Opsi B", callback_data: `done|B|${rowIndex}` },
      ],
      [{ text: "🔄 Ganti Barang", callback_data: `swap|${rowIndex}` }],
    ],
  };
}

export function doneFooter(option: PostedOption): string {
  return `✅ SUDAH DIPOSTING (Opsi ${option})`;
}

/* -------------------------------------------------------------------------- */
/* Pesan lain                                                                 */
/* -------------------------------------------------------------------------- */

export function formatHeader(title: string, teamNote: string): string {
  return `☀️ <b>BRIEFING KONTEN THREADS</b>\n<i>${escapeHtml(title)}</i>\n\n💡 ${escapeHtml(teamNote)}`;
}

export function formatHelp(): string {
  return [
    "👋 <b>Halo! Ini kantor virtual affiliate kamu.</b>",
    "",
    "<code>/brief</code> → 3 rekomendasi konten Threads",
    "<code>/brief celana</code> → filter kategori/kata kunci (mis. <code>owala</code>, <code>komisi gede</code>)",
    "<code>/stok</code> → ringkasan inventori &amp; link yang masih kosong",
    "",
    "Kamu juga bisa ketik biasa, mis. <i>bikinin konten celana</i>.",
    "",
    "Tap teks di dalam kotak (Opsi A, Opsi B, Balasan Link) untuk menyalinnya dalam 1 tap, tempel ke Threads, lalu tekan tombol <b>Sudah Post</b> agar tercatat otomatis di Sheet.",
  ].join("\n");
}

export function formatStok(s: InventoryStats): string {
  const lines = [
    "📊 <b>STOK PRODUK</b>",
    "",
    `Produk aktif (link valid): <b>${s.totalActive}</b>`,
    `✅ Siap posting (&gt;7 hari): <b>${s.ready}</b>`,
    `⏳ Cooldown (≤7 hari): <b>${s.cooldown}</b>`,
  ];
  if (s.topCommission) {
    lines.push(
      `🏆 Komisi tertinggi: ${escapeHtml(s.topCommission.name)} (${escapeHtml(s.topCommission.label)})`
    );
  }
  if (s.missingLinkNames.length) {
    const shown = s.missingLinkNames.slice(0, 30).map((n) => `• ${escapeHtml(n)}`);
    const more = s.missingLinkNames.length > 30 ? `\n…dan ${s.missingLinkNames.length - 30} lainnya` : "";
    lines.push("", `🔗 <b>Link affiliate belum diisi (${s.missingLinkNames.length}):</b>`, shown.join("\n") + more);
  } else {
    lines.push("", "🔗 Semua produk sudah punya link affiliate.");
  }
  return lines.join("\n");
}
