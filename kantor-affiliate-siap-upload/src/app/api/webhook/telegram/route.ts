import { NextResponse } from "next/server";
import yahooFinance from "yahoo-finance2";

const IDX_TICKERS = [
  "BBCA","BBRI","BMRI","BBNI","BRIS","BTPS","MEGA","TLKM","EXCL","ISAT",
  "UNVR","ICBP","INDF","MYOR","KLBF","SIDO","CPIN","JPFA","GGRM","HMSP",
  "BSDE","SMRA","PWON","CTRA","LPKR","ASRI",
  "ADRO","PTBA","ITMG","HRUM","BUMI","SMMT","GEMS",
  "ANTM","MDKA","TINS","INCO",
  "PGAS","MEDC","ELSA",
  "SMGR","INTP","JSMR","WIKA","ADHI","PTPP",
  "ASII","UNTR","AUTO","HEXA","ASSA","SMSM",
  "GOTO","BUKA","EMTK","DNET",
  "KAEF","MIKA","SILO","HEAL","DVLA","MERK",
  "LSIP","SIMP","SGRO","AALI",
  "BRPT","TPIA","INKP","TKIM",
  "ADMF","BFIN","PANS","SMMA",
  "ACES","AMRT","ERAA","LPPF","MAPI","RALS",
];

function calcAIScore(volRatio: number, changePct: number, breakout: boolean, rsi: number): number {
  const volScore = Math.min((volRatio / 5) * 100, 100);
  const momScore = Math.min((Math.max(changePct, 0) / 10) * 100, 100);
  const brkScore = breakout ? 100 : 0;
  const rsiScore = rsi < 40 ? ((40 - rsi) / 20) * 100 : 0;
  return Math.round(volScore*0.30 + momScore*0.25 + brkScore*0.20 + rsiScore*0.15 + 40*0.10);
}

function getMomentum(changePct: number, volRatio: number): string {
  const s = changePct * 0.6 + volRatio * 0.4;
  if (s > 6) return "EXPLOSIVE";
  if (s > 4) return "STRONG";
  if (s > 2.5) return "MODERATE";
  if (s > 1) return "BUILDING";
  return "WEAK";
}

export async function GET() {
  try {
    const symbols = [...new Set(IDX_TICKERS)].map(t => `${t}.JK`);
    
    // yahoo-finance2 handle auth otomatis
    const results = await Promise.allSettled(
      symbols.map(s => yahooFinance.quote(s))
    );

    const stocks = results
      .filter(r => r.status === "fulfilled" && r.value?.regularMarketPrice)
      .map((r: any) => {
        const q = r.value;
        const ticker   = q.symbol.replace(".JK", "");
        const price    = q.regularMarketPrice ?? 0;
        const change   = parseFloat((q.regularMarketChangePercent ?? 0).toFixed(2));
        const volume   = q.regularMarketVolume ?? 0;
        const avgVol   = q.averageDailyVolume3Month || volume || 1;
        const volRatio = parseFloat(Math.min(volume / avgVol, 10).toFixed(2));
        const high52w  = q.fiftyTwoWeekHigh ?? price;
        const breakout = price >= high52w * 0.97;
        const rsi      = Math.min(Math.max(Math.round(50 + change * 2), 10), 90);
        const score    = calcAIScore(volRatio, change, breakout, rsi);
        const pump     = Math.min(Math.round(Math.min(volRatio/5,1)*50 + (Math.max(change,0)/10)*50), 99);
        const limitUp  = Math.min(Math.round((score/100)*40 + (breakout?10:0) + Math.min(volRatio/5,1)*10), 99);
        return {
          ticker, price, change, volume,
          vol: volRatio, score, pump, limitUp,
          momentum: getMomentum(change, volRatio),
          rsi, breakout, roe: 15,
          accum: Math.min(Math.round(volRatio*20 + (change>0?change*5:0)), 95),
          high52w,
          open: q.regularMarketOpen ?? price,
          high: q.regularMarketDayHigh ?? price,
          low:  q.regularMarketDayLow ?? price,
        };
      })
      .sort((a, b) => b.score - a.score);

    return NextResponse.json({
      stocks,
      meta: { total: stocks.length, scanTime: new Date().toISOString(), source: "yahoo-finance2", nextScan: new Date(Date.now() + 15*60*1000).toISOString() }
    });

  } catch (err: any) {
    return NextResponse.json({ error: err.message, stocks: [], meta: { total: 0, scanTime: new Date().toISOString(), source: "error" } }, { status: 500 });
  }
}
