import { invoke } from "@tauri-apps/api/core";
import type { DrinkReceipt } from "@/lib/drink-day";
import type { DrinkType } from "@/lib/drink-types";

export function recordDrink(
  amount: number,
  requestId: string,
  drinkType: DrinkType = "water"
) {
  return invoke<DrinkReceipt>("record_drink", { amount, requestId, drinkType });
}
