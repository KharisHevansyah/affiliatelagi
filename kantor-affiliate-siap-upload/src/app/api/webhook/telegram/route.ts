import { after, NextResponse } from "next/server";
import { pickReplacement, runVirtualOffice } from "@/lib/ai-office";
import { getInventoryStats, getProducts, logPostedItem } from "@/lib/sheets";
import {
  answerCallbackQuery,
  cardKeyboard,
  doneFooter,
  editMessageText,
  escapeHtml,
  formatHeader,
  formatHelp,
  formatProductCard,
  formatStok,
  parseCard,
  renderCard,
  sendChatAction,
  sendMessage,
  type TgCallbackQuery,
  type TgMessage,
  type TgUpdate,
} from "@/lib/telegram";
import type { PostedOption } from "@/types/affiliate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const seenUpdates: number[] = [];
function alreadySeen(id: number): boolean {
  if (seenUpdates.includes(id)) return true;
  seenUpdates.push(id);
  if (seenUpdates.length > 200) seenUpdates.shift();
  return false;
}

function friendlyError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/429|RESOURCE_EXHAUSTED|quota/i.test(msg)) {
    return "⏳ Kuota Gemini lagi penuh. Tunggu 1 menit lalu coba lagi ya.";
  }
  console.error("[telegram-webhook]", msg);
  return `⚠️ Ada kendala: ${escapeHtml(msg.slice(0, 200))}`;
}

async function handleBrief(chatId: number, filter?: string) {
  await sendChatAction(chatId, "typing");
  const result = await runVirtualOffice(filter);

  if (result.recommendations.length === 0) {
    await sendMessage(chatId, `⚠️ ${escapeHtml(result.team_note)}`);
    return;
  }

  await sendMessage(chatId, formatHeader(result.summary_title, result.team_note));
  for (const rec of result.recommendations) {
    await sendMessage(chatId, formatProductCard(rec), {
      reply_markup: cardKeyboard(rec.row_index),
    });
  }
}

async function handleStok(chatId: number) {
  await sendChatAction(chatId, "typing");
  const stats = getInventoryStats(await getProducts());
  await sendMessage(chatId, formatStok(stats));
}

async function handleMessage(msg: TgMessage) {
  const chatId = msg.chat.id;
  const text = (msg.text ?? "").trim();
  if (!text) return;

  const cmd = /^\/(\w+)(?:@\w+)?(?:\s+([\s\S]*))?$/.exec(text);
  if (cmd) {
    const name = cmd[1].toLowerCase();
    const arg = cmd[2]?.trim();
    if (name === "start" || name === "help") return void (await sendMessage(chatId, formatHelp()));
    if (name === "stok") return void (await handleStok(chatId));
    if (name === "brief") return void (await handleBrief(chatId, arg));
    return void (await sendMessage(chatId, formatHelp()));
  }

  await handleBrief(chatId, text);
}

async function handleDone(cb: TgCallbackQuery, option: PostedOption, rowIndex: number) {
  const msg = cb.message;
  const parts = msg?.text ? parseCard(msg.text) : null;
  if (!msg || !parts) {
    await answerCallbackQuery(cb.id, "⚠️ Draft tidak terbaca, catat manual ya.");
    return;
  }

  const draft = option === "A" ? parts.a : parts.b;
  const result = await logPostedItem({ rowIndex, option, draftText: draft });

  await answerCallbackQuery(
    cb.id,
    result.duplicate ? "ℹ️ Sudah tercatat sebelumnya." : "✅ Tercatat di Produk & Kalender Konten!"
  );
  await editMessageText(msg.chat.id, msg.message_id, renderCard(parts, doneFooter(option)));
}

async function handleSwap(cb: TgCallbackQuery, rowIndex: number) {
  const msg = cb.message;
  if (!msg) return void (await answerCallbackQuery(cb.id, "⚠️ Pesan tidak ditemukan."));

  await answerCallbackQuery(cb.id, "🔄 Mencari barang pengganti...");
  await sendChatAction(msg.chat.id, "typing");

  const rec = await pickReplacement(rowIndex);
  if (!rec) {
    await sendMessage(msg.chat.id, "⚠️ Tidak ada produk pengganti yang tersedia.");
    return;
  }
  await editMessageText(msg.chat.id, msg.message_id, formatProductCard(rec), cardKeyboard(rec.row_index));
}

async function handleCallback(cb: TgCallbackQuery) {
  const [action, a, b] = (cb.data ?? "").split("|");

  if (action === "done" && (a === "A" || a === "B") && Number.isInteger(Number(b))) {
    return handleDone(cb, a, Number(b));
  }
  if (action === "swap" && Number.isInteger(Number(a))) {
    return handleSwap(cb, Number(a));
  }
  await answerCallbackQuery(cb.id, "Aksi tidak dikenal.");
}

async function handleUpdate(update: TgUpdate) {
  const chatId = update.message?.chat?.id ?? update.callback_query?.message?.chat?.id;
  try {
    if (update.callback_query) return await handleCallback(update.callback_query);
    if (update.message) return await handleMessage(update.message);
  } catch (e) {
    const text = friendlyError(e);
    if (update.callback_query) {
      await answerCallbackQuery(update.callback_query.id, text.replace(/<[^>]*>/g, "").slice(0, 190)).catch(() => {});
    }
    if (chatId !== undefined) await sendMessage(chatId, text).catch(() => {});
  }
}

export async function POST(req: Request) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (secret && req.headers.get("x-telegram-bot-api-secret-token") !== secret) {
    return new NextResponse("Forbidden", { status: 403 });
  }

  let update: TgUpdate;
  try {
    update = (await req.json()) as TgUpdate;
  } catch {
    return NextResponse.json({ ok: true });
  }

  const incomingChat = String(
    update.message?.chat?.id || update.callback_query?.message?.chat?.id
  );
  if (incomingChat !== process.env.TELEGRAM_CHAT_ID) {
    return NextResponse.json({ ok: true });
  }

  if (alreadySeen(update.update_id)) return NextResponse.json({ ok: true });

  after(() => handleUpdate(update));
  return NextResponse.json({ ok: true });
}
