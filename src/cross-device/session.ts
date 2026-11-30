/**
 * 免费版跨端会话：配对、presence、今日进度。
 *
 * 与 Pro 的边界：
 * - 这里只写 rooms/{roomId}/drink/{今天的 key}，不碰历史日期；
 * - 只读对端 presence，不做主设备裁决与提醒接管；
 * - 不同步配置、不做历史合并预览。
 *
 * Firebase SDK 只在真正需要网络时由 index.ts 动态加载。
 */
import {
  getApp,
  getApps,
  initializeApp,
  type FirebaseApp,
} from "firebase/app";
import { getAuth, signInAnonymously, type Auth } from "firebase/auth";
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getFirestore,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type DocumentSnapshot,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  crossDeviceFirebaseConfig,
  isCrossDeviceConfigured,
} from "./firebase-config";
import { readPersistedRoom, writePersistedRoom } from "./pairing";
import {
  getCrossDeviceState,
  resetCrossDeviceState,
  setCrossDeviceState,
} from "./state";
import { readLocalToday } from "./store";
import { combineToday } from "./aggregate";
import {
  CROSS_DEVICE_STALE_MS,
  type CrossDeviceDevice,
  type CrossDeviceEntry,
  type CrossDeviceRemoteDay,
  type CrossDeviceRole,
  type CrossDeviceRoom,
  type CrossDeviceSlots,
} from "./types";
import {
  dateKeyInZone,
  detectPlatformLabel,
  isInviteCodeValid,
  localDateKey,
  newInviteCode,
  newRoomId,
  normalizeInviteCode,
  roomTimezone,
  toMillis,
} from "./time";

const APP_NAME = "shui-cross-device";

interface PresenceSnapshot {
  role: CrossDeviceRole | null;
  platform: string;
  lastSeen: number;
  nextReminderAt: number | null;
}

function errorCode(error: unknown): string {
  const code =
    error && typeof error === "object"
      ? String((error as { code?: unknown }).code ?? "")
      : "";
  if (
    code === "unavailable" ||
    code === "deadline-exceeded" ||
    (typeof navigator !== "undefined" && navigator.onLine === false)
  ) {
    return "NETWORK";
  }
  if (code.startsWith("auth/")) return "AUTH";
  if (code === "permission-denied") return "PERMISSION";
  return "GENERIC";
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

class CrossDeviceSession {
  private app: FirebaseApp | null = null;
  private auth: Auth | null = null;
  private db: Firestore | null = null;
  private initPromise: Promise<void> | null = null;
  private uid = "";
  private role: CrossDeviceRole = "desktop";
  private room: CrossDeviceRoom | null = null;
  private remoteDay: CrossDeviceRemoteDay | null = null;
  private presence = new Map<string, PresenceSnapshot>();
  private unsubs: Unsubscribe[] = [];
  private unsubToday: Unsubscribe | null = null;
  private todayKeyValue = "";
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private uploadTimer: ReturnType<typeof setTimeout> | null = null;
  private uploading = false;
  private eventsBound = false;

  nowMs(): number {
    return Date.now();
  }

  private async init(): Promise<void> {
    if (!isCrossDeviceConfigured()) throw new Error("NOT_CONFIGURED");
    if (this.db && this.uid) return;
    if (!this.initPromise) {
      this.initPromise = (async () => {
        const app = getApps().some((item) => item.name === APP_NAME)
          ? getApp(APP_NAME)
          : initializeApp(crossDeviceFirebaseConfig(), APP_NAME);
        const auth = getAuth(app);
        const user =
          auth.currentUser ?? (await signInAnonymously(auth)).user;
        this.app = app;
        this.auth = auth;
        this.uid = user.uid;
        this.db = getFirestore(app);
      })().finally(() => {
        this.initPromise = null;
      });
    }
    await this.initPromise;
  }

  async restore(role: CrossDeviceRole): Promise<void> {
    this.role = role;
    const stored = await readPersistedRoom();
    if (!stored) return;
    setCrossDeviceState({ status: "offline", room: stored });
    try {
      await this.init();
    } catch (error) {
      setCrossDeviceState({ status: "offline", error: errorCode(error) });
      return;
    }

    const roomRef = doc(this.db!, "rooms", stored.roomId);
    let snapshot: DocumentSnapshot | null = null;
    try {
      snapshot = await getDocFromServer(roomRef);
    } catch (error) {
      if (errorCode(error) === "PERMISSION") {
        await this.forget();
        return;
      }
      // 离线冷启动：先用本地快照挂起监听，联网后 onSnapshot 会校正。
      await this.attach(stored);
      return;
    }

    if (!snapshot.exists()) {
      await this.forget();
      return;
    }
    const room = this.asRoom(stored.roomId, snapshot.data());
    if (!room || !room.members.includes(this.uid)) {
      await this.forget();
      return;
    }
    await this.attach(room);
  }

  async create(): Promise<void> {
    await this.init();
    const db = this.db!;
    const roomId = newRoomId();
    const inviteCode = newInviteCode();
    const timezone = roomTimezone();
    const slots: CrossDeviceSlots = {
      desktop: this.role === "desktop" ? this.uid : "",
      mobile: this.role === "mobile" ? this.uid : "",
    };
    await setDoc(doc(db, "rooms", roomId), {
      roomId,
      inviteCode,
      members: [this.uid],
      primaryUid: this.uid,
      primaryEpoch: 1,
      timezone,
      marketingOptIn: false,
      slots,
      version: 1,
      createdAt: serverTimestamp(),
    });
    await setDoc(doc(db, "invites", inviteCode), {
      roomId,
      ownerUid: this.uid,
      createdAt: serverTimestamp(),
    });
    await this.attach({
      roomId,
      inviteCode,
      members: [this.uid],
      timezone,
      slots,
    });
  }

  async join(rawCode: string): Promise<void> {
    const inviteCode = normalizeInviteCode(rawCode);
    if (!isInviteCodeValid(inviteCode)) throw new Error("INVALID_CODE");
    await this.init();
    const db = this.db!;
    const inviteRef = doc(db, "invites", inviteCode);
    const invite = await getDocFromServer(inviteRef);
    if (!invite.exists()) throw new Error("INVALID_CODE");
    const roomId = String(invite.data()?.roomId ?? "");
    if (!roomId) throw new Error("INVALID_CODE");

    const roomRef = doc(db, "rooms", roomId);
    const patch: Record<string, unknown> = {
      members: arrayUnion(this.uid),
      joinCode: inviteCode,
    };
    patch[`slots.${this.role}`] = this.uid;

    // 房间读权限只给成员，加入前不能先读房间。先按配对码加入，
    // 再由规则判断「房间已满 / 设备位被占 / 配对码已失效」。
    try {
      await updateDoc(roomRef, patch);
    } catch (error) {
      const code =
        error && typeof error === "object"
          ? String((error as { code?: unknown }).code ?? "")
          : "";
      if (code === "not-found") throw new Error("INVALID_CODE");
      if (code === "permission-denied") {
        // 已经是成员时（重复输入同一配对码）直接恢复，不再报「房间已满」。
        const roomSnap = await getDocFromServer(roomRef).catch(() => null);
        if (roomSnap && roomSnap.exists()) {
          const existing = this.asRoom(roomId, roomSnap.data());
          if (existing?.members.includes(this.uid)) {
            await this.attach(existing);
            return;
          }
        }
        const still = await getDocFromServer(inviteRef).catch(() => null);
        throw new Error(still?.exists() ? "ROOM_FULL" : "INVALID_CODE");
      }
      throw error;
    }
    try {
      await updateDoc(roomRef, { joinCode: "" });
    } catch {
      // joinCode 只是过渡字段，清理失败不影响已经完成的加入。
    }

    const after = await getDocFromServer(roomRef);
    if (!after.exists()) throw new Error("INVALID_CODE");
    const room = this.asRoom(roomId, after.data());
    if (!room) throw new Error("INVALID_CODE");
    await this.attach(room);
  }

  /** 移除对端设备，用于换机 / 重装后释放被占用的设备位。 */
  async removeDevice(targetUid: string): Promise<void> {
    const room = this.room;
    if (!room || !this.db || !this.uid || targetUid === this.uid) return;
    const patch: Record<string, unknown> = {
      members: arrayRemove(targetUid),
    };
    if (room.slots?.desktop === targetUid) patch["slots.desktop"] = "";
    if (room.slots?.mobile === targetUid) patch["slots.mobile"] = "";
    await updateDoc(doc(this.db, "rooms", room.roomId), patch);
  }

  async refreshInviteCode(): Promise<string> {    const room = this.room;
    if (!room || !this.db) return "";
    const nextCode = newInviteCode();
    const roomRef = doc(this.db, "rooms", room.roomId);
    await setDoc(doc(this.db, "invites", nextCode), {
      roomId: room.roomId,
      ownerUid: this.uid,
      createdAt: serverTimestamp(),
    });
    await updateDoc(roomRef, { inviteCode: nextCode });
    try {
      await deleteDoc(doc(this.db, "invites", room.inviteCode));
    } catch {
      // 旧配对码清理失败时，指向同一房间也仍然可用。
    }
    const next = { ...room, inviteCode: nextCode };
    this.room = next;
    await writePersistedRoom(next);
    setCrossDeviceState({ room: next });
    return nextCode;
  }

  async unbind(keepCloudData: boolean): Promise<void> {
    const room = this.room;
    if (!room || !this.db || !this.uid) {
      await this.forget();
      return;
    }
    const db = this.db;
    const lastMember = room.members.length <= 1;
    // 先停掉监听，避免删除过程中房间快照返回 permission-denied 把状态改成「被移除」。
    this.stop();
    try {
      await deleteDoc(doc(db, "rooms", room.roomId, "presence", this.uid));
    } catch {
      // presence 可能已经不存在。
    }
    if (lastMember) {
      if (!keepCloudData) {
        try {
          await deleteDoc(doc(db, "invites", room.inviteCode));
        } catch {
          // invite 可能已被清理。
        }
      }
      try {
        await deleteDoc(doc(db, "rooms", room.roomId));
      } catch {
        // 已被其他端删除。
      }
    } else {
      try {
        await updateDoc(doc(db, "rooms", room.roomId), {
          members: arrayRemove(this.uid),
          [`slots.${this.role}`]: "",
        });
      } catch {
        // 已被移除时保持幂等。
      }
    }
    await this.forget();
  }

  async forget(): Promise<void> {
    this.stop();
    this.room = null;
    this.remoteDay = null;
    this.presence.clear();
    this.uid = "";
    await writePersistedRoom(null);
    resetCrossDeviceState();
  }

  private async attach(room: CrossDeviceRoom): Promise<void> {
    this.room = room;
    await writePersistedRoom(room);
    setCrossDeviceState({
      room,
      status: room.members.length >= 2 ? "connected" : "waiting",
      devices: this.buildDevices(),
      error: null,
    });
    // 桌面设置页和托盘都会尝试恢复同一个房间，避免重复注册监听。
    if (this.unsubs.length) return;
    this.listenRoom();
    this.listenPresence();
    this.listenToday();
    await this.writePresence();
    this.startTimers();
    void this.uploadToday();
  }

  private listenRoom(): void {
    const room = this.room;
    if (!room || !this.db) return;
    this.unsubs.push(
      onSnapshot(
        doc(this.db, "rooms", room.roomId),
        (snapshot) => {
          if (!snapshot.exists()) {
            void this.forget().then(() => {
              setCrossDeviceState({ error: "REMOVED" });
            });
            return;
          }
          const next = this.asRoom(room.roomId, snapshot.data());
          if (!next) return;
          if (!next.members.includes(this.uid)) {
            void this.forget().then(() => {
              setCrossDeviceState({ error: "REMOVED" });
            });
            return;
          }
          this.room = next;
          void writePersistedRoom(next);
          setCrossDeviceState({
            room: next,
            status: next.members.length >= 2 ? "connected" : "waiting",
            devices: this.buildDevices(),
          });
        },
        (error) => this.handleListenerError(error)
      )
    );
  }

  private listenPresence(): void {
    const room = this.room;
    if (!room || !this.db) return;
    this.unsubs.push(
      onSnapshot(
        collection(this.db, "rooms", room.roomId, "presence"),
        (snapshot) => {
          this.presence.clear();
          snapshot.forEach((item) => {
            const data = item.data();
            this.presence.set(item.id, {
              role:
                data.role === "desktop" || data.role === "mobile"
                  ? data.role
                  : null,
              platform: typeof data.platform === "string" ? data.platform : "",
              lastSeen: toMillis(data.lastSeen),
              nextReminderAt:
                typeof data.nextReminderAt === "number"
                  ? data.nextReminderAt
                  : null,
            });
          });
          setCrossDeviceState({
            devices: this.buildDevices(),
            peerNextReminderAt: this.peerNextReminder(),
          });
        },
        (error) => this.handleListenerError(error)
      )
    );
  }

  private listenToday(): void {
    const room = this.room;
    if (!room || !this.db) return;
    this.unsubToday?.();
    const key = this.todayKey(room);
    if (!key) return;
    this.todayKeyValue = key;
    this.unsubToday = onSnapshot(
      doc(this.db, "rooms", room.roomId, "drink", key),
      (snapshot) => {
        this.remoteDay = this.asRemoteDay(key, snapshot.data());
        void this.recompute();
      },
      (error) => this.handleListenerError(error)
    );
  }

  private startTimers(): void {
    this.clearTimers();
    this.heartbeatTimer = setInterval(() => {
      void this.writePresence();
    }, 15 * 60 * 1000);
    this.tickTimer = setInterval(() => {
      const room = this.room;
      if (!room) return;
      const key = this.todayKey(room);
      if (key && key !== this.todayKeyValue) {
        this.listenToday();
        void this.uploadToday();
      }
    }, 45 * 1000);
    this.bindEvents();
  }

  private bindEvents(): void {
    if (this.eventsBound) return;
    this.eventsBound = true;
    void listen<string>("store://change", (event) => {
      if (String(event.payload ?? "").endsWith("drink_history_store.json")) {
        this.scheduleUpload();
      }
    });
    void listen("shui:drink-recorded", () => this.scheduleUpload());
    if (typeof window !== "undefined") {
      window.addEventListener("online", () => {
        void this.writePresence();
        void this.uploadToday();
      });
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible" && this.room) {
          void this.writePresence();
          void this.uploadToday();
        }
      });
    }
  }

  private scheduleUpload(): void {
    if (this.uploadTimer) clearTimeout(this.uploadTimer);
    this.uploadTimer = setTimeout(() => {
      this.uploadTimer = null;
      void this.uploadToday();
    }, 2000);
  }

  private async writePresence(): Promise<void> {
    const room = this.room;
    if (!room || !this.db || !this.uid) return;
    let nextReminderAt: number | null = null;
    if (this.role === "mobile") {
      try {
        const value = await invoke<number | null>("get_next_reminder");
        if (typeof value === "number" && value > 0) nextReminderAt = value;
      } catch {
        // 免费构建可能没有该命令，忽略即可。
      }
    }
    try {
      await setDoc(
        doc(this.db, "rooms", room.roomId, "presence", this.uid),
        {
          role: this.role,
          platform: detectPlatformLabel(),
          available: true,
          reason: "active",
          lastSeen: serverTimestamp(),
          nextReminderAt,
          writerUid: this.uid,
        }
      );
    } catch (error) {
      this.handleListenerError(error);
    }
  }

  private async uploadToday(): Promise<void> {
    const room = this.room;
    if (!room || !this.db || !this.uid || this.uploading) return;
    const key = this.todayKey(room);
    if (!key) return;
    this.uploading = true;
    try {
      const local = await readLocalToday(key, room.timezone);
      if (!local.entries.length && !local.goal) {
        setCrossDeviceState({ syncing: false });
        return;
      }
      const ref = doc(this.db, "rooms", room.roomId, "drink", key);
      const existingSnap = await getDocFromServer(ref).catch(() => null);
      const existing =
        existingSnap && existingSnap.exists()
          ? this.asRemoteDay(key, existingSnap.data())
          : null;
      const merged = new Map<string, CrossDeviceEntry>();
      const revoked = new Set([
        ...(existing?.revokedRequestIds ?? []),
        ...local.revokedRequestIds,
      ]);
      for (const entry of existing?.entries ?? []) {
        if (!revoked.has(entry.requestId)) merged.set(entry.requestId, entry);
      }
      for (const entry of local.entries) {
        if (!revoked.has(entry.requestId)) merged.set(entry.requestId, entry);
      }
      setCrossDeviceState({ syncing: true });
      await setDoc(ref, {
        entries: [...merged.values()],
        revokedRequestIds: [...revoked],
        goal: local.goal || existing?.goal || 0,
        legacyTotal: local.legacyTotal || existing?.legacyTotal || 0,
        updatedAt: serverTimestamp(),
        writerUid: this.uid,
      });
      setCrossDeviceState({
        syncing: false,
        lastSyncedAt: Date.now(),
        error: null,
      });
      await this.recompute();
    } catch (error) {
      setCrossDeviceState({ syncing: false, error: errorCode(error) });
    } finally {
      this.uploading = false;
    }
  }

  private async recompute(): Promise<void> {
    const room = this.room;
    if (!room) return;
    const key = this.todayKey(room);
    if (!key) return;
    const local = await readLocalToday(key, room.timezone);
    const remote = this.remoteDay?.dateKey === key ? this.remoteDay : null;
    const combined = combineToday(
      local.entries,
      local.goal,
      local.revokedRequestIds,
      remote
    );
    setCrossDeviceState({
      today: {
        dateKey: key,
        total: combined.total,
        goal: combined.goal,
        localAmount: combined.localAmount,
        remoteAmount: combined.remoteAmount,
      },
    });
  }

  private buildDevices(): CrossDeviceDevice[] {
    const room = this.room;
    if (!room) return [];
    const slotRole = (uid: string): CrossDeviceRole | null => {
      if (room.slots?.desktop === uid) return "desktop";
      if (room.slots?.mobile === uid) return "mobile";
      return null;
    };
    return room.members
      .map((uid) => {
        const snapshot = this.presence.get(uid);
        const lastSeen = snapshot?.lastSeen ?? 0;
        const isSelf = uid === this.uid;
        return {
          uid,
          role: snapshot?.role ?? slotRole(uid),
          platform: snapshot?.platform ?? "",
          isSelf,
          online:
            isSelf ||
            (lastSeen > 0 && Date.now() - lastSeen <= CROSS_DEVICE_STALE_MS),
          lastSeen,
        };
      })
      .sort(
        (left, right) =>
          Number(right.isSelf) - Number(left.isSelf) ||
          left.uid.localeCompare(right.uid)
      );
  }

  private peerNextReminder(): number | null {
    for (const [uid, snapshot] of this.presence) {
      if (uid === this.uid) continue;
      if (snapshot.nextReminderAt && snapshot.nextReminderAt > 0) {
        return snapshot.nextReminderAt;
      }
    }
    return null;
  }

  private todayKey(room: CrossDeviceRoom): string {
    return (
      dateKeyInZone(Date.now(), room.timezone) ??
      localDateKey(Date.now()) ??
      ""
    );
  }

  private asRoom(
    roomId: string,
    data: Record<string, unknown> | undefined
  ): CrossDeviceRoom | null {
    if (!data) return null;
    const members = asStringArray(data.members);
    if (!members.length) return null;
    const rawSlots =
      data.slots && typeof data.slots === "object"
        ? (data.slots as Record<string, unknown>)
        : null;
    return {
      roomId,
      inviteCode: typeof data.inviteCode === "string" ? data.inviteCode : "",
      members,
      timezone:
        typeof data.timezone === "string" && data.timezone
          ? data.timezone
          : roomTimezone(),
      slots: rawSlots
        ? {
            desktop:
              typeof rawSlots.desktop === "string" ? rawSlots.desktop : "",
            mobile: typeof rawSlots.mobile === "string" ? rawSlots.mobile : "",
          }
        : undefined,
    };
  }

  private asRemoteDay(
    dateKey: string,
    data: Record<string, unknown> | undefined
  ): CrossDeviceRemoteDay {
    if (!data) {
      return {
        dateKey,
        entries: [],
        revokedRequestIds: [],
        goal: 0,
        legacyTotal: 0,
      };
    }
    const entries = Array.isArray(data.entries)
      ? data.entries.flatMap((raw): CrossDeviceEntry[] => {
          if (!raw || typeof raw !== "object") return [];
          const item = raw as Record<string, unknown>;
          const amount = Number(item.amount);
          if (!Number.isFinite(amount) || amount <= 0) return [];
          if (typeof item.timestamp !== "string") return [];
          const requestId =
            typeof item.requestId === "string" ? item.requestId : "";
          if (!requestId) return [];
          return [
            {
              amount,
              timestamp: item.timestamp,
              requestId,
              type: typeof item.type === "string" ? item.type : "water",
              tzOffset:
                typeof item.tzOffset === "number" ? item.tzOffset : null,
            },
          ];
        })
      : [];
    return {
      dateKey,
      entries,
      revokedRequestIds: asStringArray(data.revokedRequestIds),
      goal: Number.isFinite(Number(data.goal)) ? Number(data.goal) : 0,
      legacyTotal: Number.isFinite(Number(data.legacyTotal))
        ? Number(data.legacyTotal)
        : 0,
    };
  }

  private handleListenerError(error: unknown): void {
    const code =
      error && typeof error === "object"
        ? String((error as { code?: unknown }).code ?? "")
        : "";
    if (code === "permission-denied") {
      void this.forget().then(() => {
        setCrossDeviceState({ error: "REMOVED" });
      });
      return;
    }
    setCrossDeviceState({
      status: this.room ? "offline" : "disabled",
      error: errorCode(error),
    });
  }

  private clearTimers(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.uploadTimer) clearTimeout(this.uploadTimer);
    this.heartbeatTimer = null;
    this.tickTimer = null;
    this.uploadTimer = null;
  }

  private stop(): void {
    for (const unsubscribe of this.unsubs) {
      try {
        unsubscribe();
      } catch {
        // 忽略重复注销。
      }
    }
    this.unsubs = [];
    this.unsubToday?.();
    this.unsubToday = null;
    this.clearTimers();
  }
}

export const crossDeviceSession = new CrossDeviceSession();

/** 供调试与测试读取当前快照。 */
export function currentCrossDeviceState() {
  return getCrossDeviceState();
}
