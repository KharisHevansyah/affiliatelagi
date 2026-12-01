import { GoogleGenAI, Type } from "@google/genai";
import { getEligibleProducts, getProducts, getThreadsHooks } from "@/lib/sheets";
import type { BriefingResult, Hook, Product, Recommendation } from "@/types/affiliate";

const MODELS = ["gemini-3.8-flash", "gemini-3.8-flash-lite", "gemini-3.8-pro"];
const LINK_TOKEN = "{{LINK}}";

export interface OfficeOptions {
  /** Jumlah kartu produk (default 3). */
  count?: number;
  /** Baris Produk yang tidak boleh dipilih (untuk "Ganti Barang"). */
  excludeRowIndexes?: number[];
}

/* -------------------------------------------------------------------------- */
/* Schema                                                                     */
/* -------------------------------------------------------------------------- */

const recommendationProps = {
  row_index: { type: Type.INTEGER },
  product_id: { type: Type.STRING },
  product_name: { type: Type.STRING },
  category: { type: Type.STRING },
  commission_info: { type: Type.STRING },
  rina_reason: { type: Type.STRING },
  option_a_story: { type: Type.STRING },
  option_b_review: { type: Type.STRING },
  reply_link_copy: { type: Type.STRING },
  affiliate_link: { type: Type.STRING },
};

const responseSchema = {
  type: Type.OBJECT,
  properties: {
    summary_title: { type: Type.STRING },
    team_note: { type: Type.STRING },
    recommendations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: recommendationProps,
        required: Object.keys(recommendationProps),
        propertyOrdering: Object.keys(recommendationProps),
      },
    },
  },
  required: ["summary_title", "team_note", "recommendations"],
  propertyOrdering: ["summary_title", "team_note", "recommendations"],
};

/* -------------------------------------------------------------------------- */
/* Prompt                                                                     */
/* -------------------------------------------------------------------------- */

const SYSTEM_INSTRUCTION = `Kamu adalah Virtual Affiliate Office untuk seorang kreator Shopee Affiliate yang posting soft-selling di Threads. Kamu menjalankan 3 persona secara berurutan dan hanya mengeluarkan JSON sesuai skema.

1) RINA (Product Strategist)
- Pilih produk HANYA dari daftar kandidat yang diberikan (pakai row_index persis seperti di daftar).
- Utamakan komisi lebih tinggi (commissionRp, lalu commissionPct), tapi pilih produk yang beragam (kategori/jenis berbeda).
- Jika ada filter dari user (kategori/kata kunci seperti "celana", "owala", "komisi gede"), prioritaskan yang cocok. "komisi gede" berarti urutkan murni berdasarkan komisi. Jika tidak ada yang cocok, pilih yang paling mendekati dan sebutkan itu di team_note.
- rina_reason: 1 kalimat singkat kenapa produk ini dipilih.
- commission_info: ringkas, contoh "5% • Rp7.500/penjualan".

2) BIMA (Threads Copywriter)
- Tulis 2 opsi per produk: option_a_story (cerita relatable) dan option_b_review (mini-review jujur).
- Bahasa Indonesia santai, natural, seperti curhat/ngobrol, pakai "aku/kamu" atau "gw/lo". Tidak kaku, tidak seperti iklan.
- Setiap opsi 2-4 kalimat pendek. Kalimat pertama harus bisa berdiri sendiri sebagai hook.
- Jika sudutCerita terisi, gunakan itu sebagai dasar cerita. Jika kosong, buat skenario sehari-hari yang realistis dari nama barang, warna/model, dan usedBySelf=true. Boleh mengadaptasi pola dari daftar hook.
- reply_link_copy: komentar balasan pertama yang natural dan berisi link, contoh: "Yang nanya belinya di mana, aku pakai yang ini 👇\\n${LINK_TOKEN}". Selalu tulis link sebagai token ${LINK_TOKEN} (jangan mengarang URL).
- Jangan mengarang fakta spesifik (angka, bahan, klaim performa) yang tidak ada di data.

3) DINA (QC & Dispatcher)
- DILARANG KERAS: kalimat hard-selling seperti "yuk buruan checkout", "diskon besar-besaran", "wajib punya", "link di bio", "link di komentar", "serbu sekarang"; emoji berlebihan (maks 1 per opsi); hashtag spam.
- Pastikan setiap opsi singkat (2-4 kalimat) dan tidak terdengar seperti robot.
- team_note: 1 tips engagement harian yang praktis (1-2 kalimat). summary_title: judul singkat briefing.`;

function sample<T>(arr: T[], n: number): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, n);
}

function buildUserPrompt(
  candidates: Product[],
  hooks: Hook[],
  count: number,
  userFilter?: string
): string {
  const items = candidates.map((p) => ({
    row_index: p.rowIndex,
    id: p.id,
    nama: p.name,
    kategori: p.category,
    warnaModel: p.colorModel,
    harga: p.price,
    commissionPct: p.commissionPct,
    commissionRp: p.commissionRp,
    usedBySelf: p.usedBySelf,
    sudutCerita: p.storyAngle || null,
  }));

  const preferred = hooks.filter((h) => !/^ya$/i.test(h.used));
  const hookPool = sample(preferred.length >= 5 ? preferred : hooks, 8).map((h) => ({
    hook: h.hook,
    tipe: h.type,
  }));

  return [
    `Pilih tepat ${count} produk berbeda dari kandidat berikut.`,
    `Filter dari user: ${userFilter?.trim() ? `"${userFilter.trim()}"` : "(tidak ada)"}`,
    "",
    "KANDIDAT PRODUK (JSON):",
    JSON.stringify(items),
    "",
    "INSPIRASI HOOK (opsional, jangan disalin mentah):",
    JSON.stringify(hookPool),
  ].join("\n");
}

/* -------------------------------------------------------------------------- */
/* Normalisasi                                                                */
/* -------------------------------------------------------------------------- */

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function defaultCommission(p: Product): string {
  const parts = [
    p.commissionPct !== null ? `${p.commissionPct}%` : "",
    p.commissionRp !== null ? `Rp${p.commissionRp.toLocaleString("id-ID")}/penjualan` : "",
  ].filter(Boolean);
  return parts.join(" • ") || "-";
}

function normalize(raw: unknown, eligible: Product[], count: number): BriefingResult {
  const obj = (raw ?? {}) as Record<string, unknown>;
  const byRow = new Map(eligible.map((p) => [p.rowIndex, p]));
  const seen = new Set<number>();
  const recs: Recommendation[] = [];

  const list = Array.isArray(obj.recommendations) ? obj.recommendations : [];
  for (const item of list) {
    const r = (item ?? {}) as Record<string, unknown>;
    const rowIndex = Number(r.row_index);
    const product = byRow.get(rowIndex);
    if (!product || seen.has(rowIndex)) continue;

    const a = str(r.option_a_story);
    const b = str(r.option_b_review);
    if (!a || !b) continue;

    let reply = str(r.reply_link_copy)
      .split(LINK_TOKEN)
      .join(product.affiliateLink)
      .replace(/\[Link Affiliate\]/gi, product.affiliateLink);
    if (!reply.includes(product.affiliateLink)) {
      reply = `${reply}${reply ? "\n" : "Yang nanya belinya di mana, aku pakai yang ini 👇\n"}${product.affiliateLink}`;
    }

    seen.add(rowIndex);
    recs.push({
      row_index: product.rowIndex,
      product_id: product.id,
      product_name: product.name,
      category: product.category,
      commission_info: str(r.commission_info) || defaultCommission(product),
      rina_reason: str(r.rina_reason),
      option_a_story: a,
      option_b_review: b,
      reply_link_copy: reply,
      affiliate_link: product.affiliateLink,
    });
    if (recs.length >= count) break;
  }

  return {
    summary_title: str(obj.summary_title) || "Briefing Konten Threads",
    team_note: str(obj.team_note) || "Balas komentar masuk di jam pertama setelah posting.",
    recommendations: recs,
  };
}

function parseJson(text: string): unknown {
  const clean = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  return JSON.parse(clean);
}

/* -------------------------------------------------------------------------- */
/* Public API                                                                 */
/* -------------------------------------------------------------------------- */

export async function runVirtualOffice(
  userFilter?: string,
  options: OfficeOptions = {}
): Promise<BriefingResult> {
  const count = options.count ?? 3;
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY belum diisi");

  const [products, hooks] = await Promise.all([getProducts(), getThreadsHooks()]);
  const eligible = getEligibleProducts(products, options.excludeRowIndexes ?? []);

  if (eligible.length === 0) {
    return {
      summary_title: "Belum ada produk siap posting",
      team_note:
        "Semua produk sedang cooldown (7 hari) atau link affiliate-nya masih kosong. Cek /stok untuk detailnya.",
      recommendations: [],
    };
  }

  const want = Math.min(count, eligible.length);
  const ai = new GoogleGenAI({ apiKey });

  let response;
  let lastErr: unknown;
  for (const model of MODELS) {
    try {
      response = await ai.models.generateContent({
        model,
        contents: buildUserPrompt(eligible, hooks, want, userFilter),
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          responseMimeType: "application/json",
          responseSchema,
          temperature: 0.9,
        },
      });
      if (response.text) break;
    } catch (e) {
      lastErr = e;
    }
  }
  if (!response?.text) {
    throw lastErr ?? new Error("Semua model Gemini gagal merespons");
  }

  const text = response.text;
  if (!text) throw new Error("Gemini mengembalikan respons kosong");

  let parsed: unknown;
  try {
    parsed = parseJson(text);
  } catch {
    throw new Error("Respons Gemini bukan JSON yang valid");
  }

  const result = normalize(parsed, eligible, want);
  if (result.recommendations.length === 0) {
    throw new Error("Gemini tidak menghasilkan rekomendasi yang valid, coba lagi");
  }
  return result;
}

/** Satu kartu pengganti untuk tombol "Ganti Barang". */
export async function pickReplacement(
  excludeRowIndex: number,
  userFilter?: string
): Promise<Recommendation | null> {
  const result = await runVirtualOffice(userFilter, {
    count: 1,
    excludeRowIndexes: [excludeRowIndex],
  });
  return result.recommendations[0] ?? null;
}
