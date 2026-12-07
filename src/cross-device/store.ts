/**
 * 读取本地饮水记录，只取「房间时区下的今天」。
 * 免费版不上传历史，因此这里也不需要指纹缓存。
 */
import { load } from "@tauri-apps/plugin-store";
import { STORE_NAME } from "@/lib/constants";
import { normalizeDrinkDay } from "@/lib/drink-day";
import { normalizeDrinkType } from "@/lib/drink-types";
import { dateKeyInZone } from "./time";
import type { CrossDeviceEntry } from "./types";

export interface LocalToday {
  entries: CrossDeviceEntry[];
  goal: number;
  legacyTotal: number;
  revokedRequestIds: string[];
}

function stableEntryId(
  requestId: string | undefined,
  timestamp: string,
  amount: number,
  type: string
): string {
  if (requestId) return requestId;
  return `legacy-${timestamp}-${amount}-${type}`;
}

export async function readLocalToday(
  dateKey: string,
  timeZone: string
): Promise<LocalToday> {
  const result: LocalToday = {
    entries: [],
    goal: 0,
    legacyTotal: 0,
    revokedRequestIds: [],
  };
  let configGoal = 0;
  try {
    const config = await load(STORE_NAME.config, { autoSave: false });
    const alert = await config.get<{ gold?: string | number }>("alert");
    configGoal = Number(alert?.gold) || 0;
  } catch {
    // 配置缺失时只展示总量，不显示进度条。
  }
  let store;
  try {
    store = await load(STORE_NAME.drink_history, { autoSave: false });
  } catch {
    return result;
  }

  let rows: [string, unknown][];
  try {
    rows = await store.entries();
  } catch {
    return result;
  }

  for (const [storedKey, value] of rows) {
    const day = normalizeDrinkDay(
      value as Parameters<typeof normalizeDrinkDay>[0],
      0
    );
    const rawRevoked =
      value && typeof value === "object" && Array.isArray((value as { revokedRequestIds?: unknown }).revokedRequestIds)
        ? ((value as { revokedRequestIds: unknown[] }).revokedRequestIds.filter(
            (id): id is string => typeof id === "string"
          ))
        : [];
    let dayMatches = false;

    if (!day.entries.length) {
      if (storedKey === dateKey) {
        result.legacyTotal += day.total;
        dayMatches = true;
      }
    }

    for (const entry of day.entries) {
      const timestamp = entry.timestamp;
      const millis = Date.parse(timestamp);
      const key = Number.isFinite(millis)
        ? dateKeyInZone(millis, timeZone) ?? storedKey
        : storedKey;
      if (key !== dateKey) continue;
      dayMatches = true;
      const type = normalizeDrinkType(entry.type);
      result.entries.push({
        amount: entry.amount,
        timestamp,
        requestId: stableEntryId(entry.requestId, timestamp, entry.amount, type),
        type,
        tzOffset: null,
      });
    }

    if (dayMatches) {
      result.goal = Math.max(result.goal, day.goal);
      result.revokedRequestIds.push(...rawRevoked);
    }
  }

  const revoked = new Set(result.revokedRequestIds);
  if (revoked.size) {
    result.entries = result.entries.filter(
      (entry) => !revoked.has(entry.requestId)
    );
  }
  // 目标以实时配置为准：饮品记录里的 goal 是记水瞬间的快照（Rust 落盘时写死
  // 当时的 alert.gold），用户改目标后必须立刻反映到今日合计与进度条，
  // 不能被旧快照盖住；只有配置读不到时才回退到快照值。
  result.goal = configGoal > 0 ? configGoal : result.goal;

  return result;
}
