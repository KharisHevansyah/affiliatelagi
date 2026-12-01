"use server";

import { cookies } from "next/headers";
import { runVirtualOffice } from "@/lib/ai-office";
import { getInventoryStats, getProducts, logPostedItem } from "@/lib/sheets";
import type {
  BriefingResult,
  InventoryStats,
  LogPostedInput,
  LogPostedResult,
  Product,
} from "@/types/affiliate";

const COOKIE_NAME = "vaao_pin_session";

export async function verifyPinAction(pin: string): Promise<boolean> {
  const expected = process.env.DASHBOARD_PIN;
  if (!expected) return false;
  if (pin.trim() !== expected.trim()) return false;

  const store = await cookies();
  store.set(COOKIE_NAME, expected.trim(), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 30,
    path: "/",
  });
  return true;
}

export async function checkAuthAction(): Promise<boolean> {
  const expected = process.env.DASHBOARD_PIN;
  if (!expected) return false;
  const store = await cookies();
  return store.get(COOKIE_NAME)?.value === expected.trim();
}

export async function logoutAction(): Promise<void> {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}

export async function fetchInventoryAction(): Promise<{
  products: Product[];
  stats: InventoryStats;
}> {
  if (!(await checkAuthAction())) throw new Error("Unauthorized");
  const products = await getProducts();
  const stats = getInventoryStats(products);
  return { products, stats };
}

export async function generateBriefingAction(
  filter?: string
): Promise<BriefingResult> {
  if (!(await checkAuthAction())) throw new Error("Unauthorized");
  return runVirtualOffice(filter);
}

export async function markPostedAction(
  input: LogPostedInput
): Promise<LogPostedResult> {
  if (!(await checkAuthAction())) throw new Error("Unauthorized");
  return logPostedItem(input);
}
