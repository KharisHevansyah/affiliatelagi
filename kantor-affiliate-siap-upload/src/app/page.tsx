"use client";

import { useEffect, useState, useTransition } from "react";
import {
  checkAuthAction,
  fetchInventoryAction,
  generateBriefingAction,
  logoutAction,
  markPostedAction,
  verifyPinAction,
} from "./actions";
import type {
  BriefingResult,
  InventoryStats,
  PostedOption,
  Product,
  Recommendation,
} from "@/types/affiliate";

export default function DashboardPage() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState("");

  const [products, setProducts] = useState<Product[]>([]);
  const [stats, setStats] = useState<InventoryStats | null>(null);
  const [filterText, setFilterText] = useState("");
  const [briefing, setBriefing] = useState<BriefingResult | null>(null);
  const [postedMap, setPostedMap] = useState<Record<number, string>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [tableSearch, setTableSearch] = useState("");

  const [isPending, startTransition] = useTransition();
  const [isGenerating, setIsGenerating] = useState(false);

  useEffect(() => {
    checkAuthAction().then((ok) => {
      setAuthed(ok);
      if (ok) loadInventory();
    });
  }, []);

  async function loadInventory() {
    try {
      const data = await fetchInventoryAction();
      setProducts(data.products);
      setStats(data.stats);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal memuat spreadsheet");
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setPinError("");
    const ok = await verifyPinAction(pinInput);
    if (ok) {
      setAuthed(true);
      loadInventory();
    } else {
      setPinError("PIN salah. Cek DASHBOARD_PIN di Vercel.");
    }
  }

  async function handleGenerate(customFilter?: string) {
    setErrorMsg("");
    setIsGenerating(true);
    try {
      const q = customFilter !== undefined ? customFilter : filterText;
      const res = await generateBriefingAction(q);
      setBriefing(res);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal menjalankan tim AI");
    } finally {
      setIsGenerating(false);
    }
  }

  function handleCopy(key: string, text: string) {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  }

  function openThreadsIntent(text: string) {
    const url = `https://www.threads.net/intent/post?text=${encodeURIComponent(text)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  function handleMarkPosted(rec: Recommendation, option: PostedOption) {
    const draftText = option === "A" ? rec.option_a_story : rec.option_b_review;
    startTransition(async () => {
      try {
        const res = await markPostedAction({
          rowIndex: rec.row_index,
          option,
          draftText,
        });
        setPostedMap((prev) => ({
          ...prev,
          [rec.row_index]: `Tercatat (Opsi ${option} • ${res.date})`,
        }));
        await loadInventory();
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : "Gagal update spreadsheet");
      }
    });
  }

  if (authed === null) {
    return (
      <div className="min-h-screen flex items-center justify-center text-zinc-500 text-sm">
        Memuat kantor virtual...
      </div>
    );
  }

  if (!authed) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-zinc-50">
        <form
          onSubmit={handleLogin}
          className="w-full max-w-sm bg-white border border-zinc-200 rounded-2xl p-6 shadow-sm space-y-4"
        >
          <div>
            <h1 className="text-lg font-semibold text-zinc-900">
              Kantor Virtual Mamat 🤖
            </h1>
            <p className="text-xs text-zinc-500 mt-1">
              Masukkan PIN untuk mengakses studio konten & inventaris Shopee Affiliate.
            </p>
          </div>
          <input
            type="password"
            inputMode="numeric"
            placeholder="Masukkan PIN..."
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            className="w-full px-3.5 py-2.5 border border-zinc-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-zinc-900"
          />
          {pinError && <p className="text-xs text-red-600">{pinError}</p>}
          <button
            type="submit"
            className="w-full py-2.5 bg-zinc-900 text-white text-sm font-medium rounded-xl hover:bg-zinc-800 transition"
          >
            Masuk Kantor
          </button>
        </form>
      </div>
    );
  }

  const filteredProducts = products.filter((p) => {
    const q = tableSearch.toLowerCase();
    return (
      p.name.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q) ||
      p.id.toLowerCase().includes(q)
    );
  });

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 space-y-8">
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-zinc-200 pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-900">
            Kantor Virtual Affiliate · Threads
          </h1>
          <p className="text-sm text-zinc-500">
            Tim AI: Rina (Strategist) • Bima (Copywriter) • Dina (QC)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => loadInventory()}
            className="px-3 py-1.5 text-xs font-medium bg-white border border-zinc-300 rounded-lg hover:bg-zinc-100"
          >
            Refresh Sheet
          </button>
          <button
            onClick={async () => {
              await logoutAction();
              setAuthed(false);
            }}
            className="px-3 py-1.5 text-xs font-medium text-zinc-600 hover:text-zinc-900"
          >
            Keluar
          </button>
        </div>
      </header>

      {errorMsg && (
        <div className="p-3.5 bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl">
          ⚠️ {errorMsg}
        </div>
      )}

      {stats && (
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white p-4 rounded-2xl border border-zinc-200">
            <p className="text-xs text-zinc-500">Produk Aktif (Ada Link)</p>
            <p className="text-2xl font-bold text-zinc-900 mt-1">{stats.totalActive}</p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-zinc-200">
            <p className="text-xs text-zinc-500">Siap Post (&gt;7 Hari)</p>
            <p className="text-2xl font-bold text-emerald-600 mt-1">{stats.ready}</p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-zinc-200">
            <p className="text-xs text-zinc-500">Masa Cooldown</p>
            <p className="text-2xl font-bold text-amber-600 mt-1">{stats.cooldown}</p>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-zinc-200">
            <p className="text-xs text-zinc-500">Komisi Tertinggi</p>
            <p className="text-sm font-semibold text-zinc-900 mt-1 truncate">
              {stats.topCommission?.name || "-"}
            </p>
            <p className="text-xs text-emerald-600 font-medium">
              {stats.topCommission?.label || ""}
            </p>
          </div>
        </section>
      )}

      <section className="bg-white border border-zinc-200 rounded-2xl p-6 space-y-5 shadow-sm">
        <div className="flex flex-col md:flex-row gap-3">
          <input
            type="text"
            placeholder="Filter opsional: misal 'celana', 'baju', 'owala', atau 'komisi gede'..."
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            className="flex-1 px-4 py-2.5 border border-zinc-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-zinc-900"
          />
          <button
            onClick={() => handleGenerate()}
            disabled={isGenerating}
            className="px-5 py-2.5 bg-zinc-900 text-white text-sm font-medium rounded-xl hover:bg-zinc-800 disabled:opacity-50 transition whitespace-nowrap"
          >
            {isGenerating ? "Tim AI Sedang Meracik..." : "✨ Minta Rekomendasi Tim AI"}
          </button>
        </div>

        <div className="flex flex-wrap gap-2 text-xs">
          <span className="text-zinc-400 py-1">Cepat:</span>
          {["Semua Kategori", "Celana", "Baju", "Sepatu/Tas", "Komisi Gede"].map((tag) => (
            <button
              key={tag}
              onClick={() => {
                const val = tag === "Semua Kategori" ? "" : tag;
                setFilterText(val);
                handleGenerate(val);
              }}
              disabled={isGenerating}
              className="px-2.5 py-1 bg-zinc-100 hover:bg-zinc-200 text-zinc-700 rounded-lg transition"
            >
              {tag}
            </button>
          ))}
        </div>

        {briefing && (
          <div className="space-y-6 pt-4 border-t border-zinc-100">
            <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-4">
              <h2 className="font-semibold text-zinc-900">{briefing.summary_title}</h2>
              <p className="text-xs text-zinc-600 mt-1">💡 {briefing.team_note}</p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              {briefing.recommendations.map((rec) => {
                const statusSaved = postedMap[rec.row_index];
                return (
                  <div
                    key={rec.row_index}
                    className="border border-zinc-200 rounded-2xl p-5 flex flex-col justify-between space-y-4 bg-white"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <span className="px-2 py-0.5 text-[11px] font-medium bg-zinc-100 text-zinc-700 rounded-md">
                          {rec.product_id} • {rec.category}
                        </span>
                        <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
                          {rec.commission_info}
                        </span>
                      </div>

                      <h3 className="font-bold text-zinc-900 text-base leading-snug">
                        {rec.product_name}
                      </h3>
                      <p className="text-xs text-zinc-500 italic">
                        “{rec.rina_reason}”
                      </p>

                      <div className="p-3 bg-zinc-50 rounded-xl border border-zinc-200 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-zinc-700">
                            OPSI A (Storytelling)
                          </span>
                          <div className="flex gap-1.5">
                            <button
                              onClick={() => handleCopy(`${rec.row_index}-A`, rec.option_a_story)}
                              className="text-[11px] px-2 py-0.5 bg-white border border-zinc-300 rounded hover:bg-zinc-100"
                            >
                              {copiedKey === `${rec.row_index}-A` ? "Copied!" : "Copy"}
                            </button>
                            <button
                              onClick={() => openThreadsIntent(rec.option_a_story)}
                              className="text-[11px] px-2 py-0.5 bg-zinc-900 text-white rounded hover:bg-zinc-700"
                            >
                              Threads ↗
                            </button>
                          </div>
                        </div>
                        <p className="text-xs text-zinc-800 whitespace-pre-line leading-relaxed">
                          {rec.option_a_story}
                        </p>
                      </div>

                      <div className="p-3 bg-zinc-50 rounded-xl border border-zinc-200 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-zinc-700">
                            OPSI B (Mini-Review)
                          </span>
                          <div className="flex gap-1.5">
                            <button
                              onClick={() => handleCopy(`${rec.row_index}-B`, rec.option_b_review)}
                              className="text-[11px] px-2 py-0.5 bg-white border border-zinc-300 rounded hover:bg-zinc-100"
                            >
                              {copiedKey === `${rec.row_index}-B` ? "Copied!" : "Copy"}
                            </button>
                            <button
                              onClick={() => openThreadsIntent(rec.option_b_review)}
                              className="text-[11px] px-2 py-0.5 bg-zinc-900 text-white rounded hover:bg-zinc-700"
                            >
                              Threads ↗
                            </button>
                          </div>
                        </div>
                        <p className="text-xs text-zinc-800 whitespace-pre-line leading-relaxed">
                          {rec.option_b_review}
                        </p>
                      </div>

                      <div className="p-2.5 bg-amber-50/70 rounded-xl border border-amber-200/80 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-amber-900">
                            Komentar Balasan Link
                          </span>
                          <button
                            onClick={() => handleCopy(`${rec.row_index}-L`, rec.reply_link_copy)}
                            className="text-[11px] px-2 py-0.5 bg-white border border-amber-300 text-amber-900 rounded hover:bg-amber-100"
                          >
                            {copiedKey === `${rec.row_index}-L` ? "Copied!" : "Copy Link"}
                          </button>
                        </div>
                        <p className="text-[11px] text-amber-950 whitespace-pre-line break-all">
                          {rec.reply_link_copy}
                        </p>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-zinc-100">
                      {statusSaved ? (
                        <div className="text-center py-2 text-xs font-medium text-emerald-700 bg-emerald-50 rounded-xl">
                          ✅ {statusSaved}
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            disabled={isPending}
                            onClick={() => handleMarkPosted(rec, "A")}
                            className="py-2 text-xs font-medium bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 disabled:opacity-50"
                          >
                            ✅ Sudah Post A
                          </button>
                          <button
                            disabled={isPending}
                            onClick={() => handleMarkPosted(rec, "B")}
                            className="py-2 text-xs font-medium bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 disabled:opacity-50"
                          >
                            ✅ Sudah Post B
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      <section className="bg-white border border-zinc-200 rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <h2 className="font-semibold text-zinc-900">
            Inventaris Spreadsheet (`Produk`)
          </h2>
          <input
            type="text"
            placeholder="Cari barang atau kategori..."
            value={tableSearch}
            onChange={(e) => setTableSearch(e.target.value)}
            className="px-3 py-1.5 border border-zinc-300 rounded-lg text-xs w-full sm:w-64"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-zinc-200 text-zinc-500">
                <th className="py-2.5 pr-3">ID</th>
                <th className="py-2.5 pr-3">Nama Barang</th>
                <th className="py-2.5 pr-3">Kategori</th>
                <th className="py-2.5 pr-3">Komisi</th>
                <th className="py-2.5 pr-3">Terakhir Post</th>
                <th className="py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {filteredProducts.map((p) => (
                <tr key={p.rowIndex} className="hover:bg-zinc-50">
                  <td className="py-2.5 pr-3 font-mono text-zinc-500">{p.id}</td>
                  <td className="py-2.5 pr-3 font-medium text-zinc-900">{p.name}</td>
                  <td className="py-2.5 pr-3 text-zinc-600">{p.category}</td>
                  <td className="py-2.5 pr-3 text-zinc-700">
                    {p.commissionPct !== null ? `${p.commissionPct}%` : "-"}
                    {p.commissionRp !== null
                      ? ` (Rp${p.commissionRp.toLocaleString("id-ID")})`
                      : ""}
                  </td>
                  <td className="py-2.5 pr-3 text-zinc-500">
                    {p.lastPosted || "Belum pernah"}
                  </td>
                  <td className="py-2.5">
                    {p.availability === "ready" && (
                      <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 rounded-full font-medium">
                        Ready
                      </span>
                    )}
                    {p.availability === "cooldown" && (
                      <span className="px-2 py-0.5 bg-amber-50 text-amber-700 rounded-full font-medium">
                        Cooldown ({p.daysSincePosted}h)
                      </span>
                    )}
                    {p.availability === "link_kosong" && (
                      <span className="px-2 py-0.5 bg-red-50 text-red-700 rounded-full font-medium">
                        Link Kosong
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
