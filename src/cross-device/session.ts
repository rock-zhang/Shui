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
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDocFromServer,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type DocumentSnapshot,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";
import { listen } from "@tauri-apps/api/event";
import { adoptDeviceId, ensureDeviceId } from "@/lib/device-id";
import { refreshNativeWidget } from "@/lib/mobile";
import {
  cloudAuth,
  cloudFirestore,
  ensureCloudUid,
} from "@/lib/firebase/identity";
import { isCrossDeviceConfigured } from "./firebase-config";
import { readPersistedRoom, writePersistedRoom } from "./pairing";
import { clearRelayKey, deleteRelayKeyDoc, ensureRelayKey } from "./relay-key";
import {
  getCrossDeviceState,
  resetCrossDeviceState,
  setCrossDeviceState,
} from "./state";
import { readLocalToday } from "./store";
import { combineToday } from "./aggregate";
import { clearCardSnapshot, clearTodayCache, writeCardSnapshot, writeTodayCache } from "./cache";
import {
  CROSS_DEVICE_STALE_MS,
  isCrossDevicePaired,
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

interface PresenceSnapshot {
  /** 设备归属的账号；同一账号的两台设备 uid 相同。 */
  uid: string;
  role: CrossDeviceRole | null;
  platform: string;
  lastSeen: number;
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
  private db: Firestore | null = null;
  private initPromise: Promise<void> | null = null;
  private uid = "";
  /** 本机设备标识：席位、presence 与写者归属都用它，不能用 uid 代替。 */
  private deviceId = "";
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
  /** restore 进行中标记：App 启动与卡片挂载会几乎同时触发恢复。 */
  private restoring = false;
  /** 定时补读今日文档的去重标记。 */
  private refreshingToday = false;

  nowMs(): number {
    return Date.now();
  }

  /** 本机是否占着房间里的一个席位。 */
  private ownsSeat(room: CrossDeviceRoom | null): boolean {
    return Boolean(room && room.owners[this.deviceId] === this.uid);
  }

  /**
   * 设备身份自愈：本机 deviceId 丢了，但本机角色对应的席位仍属于本机账号时，
   * 直接沿用席位上的旧 deviceId，避免把一台好设备误判成「已移除」。
   */
  private async adoptSeat(room: CrossDeviceRoom): Promise<boolean> {
    if (!this.uid || !room.members.includes(this.uid)) return false;
    const seat = this.role === "desktop" ? room.slots.desktop : room.slots.mobile;
    if (!seat || room.owners[seat] !== this.uid) return false;
    await adoptDeviceId(seat);
    this.deviceId = seat;
    return true;
  }

  private async init(): Promise<void> {
    if (!isCrossDeviceConfigured()) throw new Error("NOT_CONFIGURED");
    if (this.db && this.uid) return;
    if (!this.initPromise) {
      this.initPromise = (async () => {
        // 设备身份先就绪：下面所有席位写入与 presence 都依赖它。
        if (!this.deviceId) this.deviceId = await ensureDeviceId();
        // 与权益层、Pro 同步共用同一个 Firebase app，避免生成第二个匿名 uid。
        await ensureCloudUid();
        const auth = cloudAuth();
        const db = cloudFirestore();
        if (!auth?.currentUser || !db) throw new Error("NOT_CONFIGURED");
        this.uid = auth.currentUser.uid;
        this.db = db;
      })().finally(() => {
        this.initPromise = null;
      });
    }
    await this.initPromise;
  }

  async restore(role: CrossDeviceRole): Promise<void> {
    this.role = role;
    // 已挂着的房间不必重复恢复；监听被清空时仍允许重试接回。
    if (this.restoring || (this.room && this.unsubs.length)) return;
    this.restoring = true;
    try {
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
      // 席位归属表里没有本机 = 这台设备已被移除；但 deviceId 丢失（清缓存、
      // 换 WebView origin）也会落到这里，先用席位自愈再决定是否清残影。
      if (!room || (!this.ownsSeat(room) && !(await this.adoptSeat(room)))) {
        await this.forget();
        return;
      }
      await this.attach(room);
    } finally {
      this.restoring = false;
    }
  }

  async create(role: CrossDeviceRole): Promise<void> {
    // 角色决定本机占哪个席位。这里必须由调用方传入：首次配对不会走 restore，
    // 否则手机也会带着默认的 desktop 角色去抢已在使用的席位，被规则直接拒绝。
    this.role = role;
    await this.init();
    const db = this.db!;
    const roomId = newRoomId();
    const inviteCode = newInviteCode();
    const timezone = roomTimezone();
    const slots: CrossDeviceSlots = {
      desktop: this.role === "desktop" ? this.deviceId : "",
      mobile: this.role === "mobile" ? this.deviceId : "",
    };
    await setDoc(doc(db, "rooms", roomId), {
      roomId,
      inviteCode,
      members: [this.uid],
      primaryDevice: this.deviceId,
      primaryEpoch: 1,
      timezone,
      marketingOptIn: false,
      slots,
      owners: { [this.deviceId]: this.uid },
      version: 1,
      // 规则要求房间始终带共享配置字段（成员更新会校验它们存在）：
      // 免费层不写配置，但仍要给出空占位，否则后续加入 / 移除会被规则拒绝。
      config: {},
      configUpdatedAt: serverTimestamp(),
      configWriter: this.deviceId,
      // 免费房间显式标记，规则据此放行今日同步、拒绝 Pro 专属字段。
      tier: "free",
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
      owners: { [this.deviceId]: this.uid },
      primaryDevice: this.deviceId,
      tier: "free",
    });
  }

  async join(rawCode: string, role: CrossDeviceRole): Promise<void> {
    // 同 create：加入方也要先声明自己是桌面还是手机，才能占到空的那个席位。
    this.role = role;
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
    // 席位与归属表都按 deviceId 写：同一账号的另一台设备也能占掉另一个空席。
    const patch: Record<string, unknown> = {
      members: arrayUnion(this.uid),
      joinCode: inviteCode,
      joinDevice: this.deviceId,
    };
    patch[`slots.${this.role}`] = this.deviceId;
    patch[`owners.${this.deviceId}`] = this.uid;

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
        // 本机已经是房间设备时（重复输入同一配对码）直接恢复，不再报「房间已满」。
        const roomSnap = await getDocFromServer(roomRef).catch(() => null);
        if (roomSnap && roomSnap.exists()) {
          const existing = this.asRoom(roomId, roomSnap.data());
          if (existing?.owners[this.deviceId] === this.uid) {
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
      await updateDoc(roomRef, {
        joinCode: deleteField(),
        joinDevice: deleteField(),
      });
    } catch {
      // joinCode / joinDevice 只是过渡字段，清理失败不影响已经完成的加入。
    }

    const after = await getDocFromServer(roomRef);
    if (!after.exists()) throw new Error("INVALID_CODE");
    const room = this.asRoom(roomId, after.data());
    if (!room) throw new Error("INVALID_CODE");
    await this.attach(room);
  }

  /** 移除对端设备，用于换机 / 重装后释放被占用的设备位。 */
  async removeDevice(targetDeviceId: string): Promise<void> {
    const room = this.room;
    if (!room || !this.db || !this.uid || !targetDeviceId) return;
    if (targetDeviceId === this.deviceId) return;
    const targetUid = room.owners[targetDeviceId];
    if (!targetUid) return;
    const owners = { ...room.owners };
    delete owners[targetDeviceId];
    // 同一账号可能还有别的设备在房间里：只有一台不剩才把 uid 移出 members。
    const members = Object.values(owners).includes(targetUid)
      ? room.members
      : room.members.filter((id) => id !== targetUid);
    const slots: CrossDeviceSlots = {
      desktop: room.slots.desktop === targetDeviceId ? "" : room.slots.desktop,
      mobile: room.slots.mobile === targetDeviceId ? "" : room.slots.mobile,
    };
    await updateDoc(doc(this.db, "rooms", room.roomId), { members, slots, owners });
  }

  async refreshInviteCode(): Promise<string> {
    const room = this.room;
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
    const owners = { ...room.owners };
    delete owners[this.deviceId];
    const stillMine = Object.values(owners).includes(this.uid);
    // 同一账号的另一台设备还在房间里时只释放本机席位，不整间删除。
    const lastDevice = !stillMine && room.members.filter((id) => id !== this.uid).length === 0;
    // 先停掉监听，避免删除过程中房间快照返回 permission-denied 把状态改成「被移除」。
    this.stop();
    try {
      await deleteDoc(doc(db, "rooms", room.roomId, "presence", this.deviceId));
    } catch {
      // presence 可能已经不存在。
    }
    if (lastDevice) {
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
      const slots: CrossDeviceSlots = {
        desktop: room.slots.desktop === this.deviceId ? "" : room.slots.desktop,
        mobile: room.slots.mobile === this.deviceId ? "" : room.slots.mobile,
      };
      try {
        await updateDoc(doc(db, "rooms", room.roomId), {
          members: stillMine ? room.members : room.members.filter((id) => id !== this.uid),
          slots,
          owners,
        });
      } catch {
        // 已被移除时保持幂等。
      }
    }
    await this.forget();
  }

  async forget(): Promise<void> {
    const room = this.room;
    const db = this.db;
    const deviceId = this.deviceId;
    this.stop();
    this.room = null;
    this.remoteDay = null;
    this.presence.clear();
    this.uid = "";
    await writePersistedRoom(null);
    // 本机已经不在房间里：本机密钥与云端指纹都不能继续有效。被对端移除时
    // 规则会拒绝删除，忽略即可——owners 里没有这台设备，Worker 同样会拒绝。
    await clearRelayKey();
    void deleteRelayKeyDoc(db, room?.roomId ?? "", deviceId);
    void clearCardSnapshot();
    resetCrossDeviceState();
  }

  /**
   * Pro 层接管房间时让位：停掉本会话的监听、心跳与状态，
   * 但保留落盘房间——同一个房间由 Pro 层继续用，不需要重新配对。
   * 与 forget() 的区别：forget 是「解除绑定」（连落盘一起清）。
   */
  standDown(): void {
    this.stop();
    this.room = null;
    this.remoteDay = null;
    this.presence.clear();
    void clearCardSnapshot();
    resetCrossDeviceState();
  }

  private async attach(room: CrossDeviceRoom): Promise<void> {
    // 换房间（重新配对 / 冷启动恢复）必须先停掉旧房间的监听：
    // 否则 presence / drink 还挂在旧房间上，新房间既收不到对端数据，
    // 旧房间被删除时还会把当前状态重置成「未配对」。
    if (this.room?.roomId !== room.roomId) this.stop();
    this.room = room;
    await writePersistedRoom(room);
    setCrossDeviceState({
      room,
      status: isCrossDevicePaired(room) ? "connected" : "waiting",
      devices: this.buildDevices(),
      error: null,
    });
    // 桌面设置页和托盘都会尝试恢复同一个房间，避免重复注册监听。
    if (this.unsubs.length) return;
    this.listenRoom();
    this.listenPresence();
    this.listenToday();
    await this.writePresence();
    // 通知栏记水走原生 + Worker，不经过 WebView：这里保证本机密钥指纹已上报。
    // 失败不影响会话本身，pending 回灌链路照常工作。
    void ensureRelayKey(this.db!, room.roomId, this.deviceId);
    this.startTimers();
    void this.uploadToday();
  }

  private listenRoom(): void {
    const room = this.room;
    if (!room || !this.db) return;
    this.unsubs.push(
      onSnapshot(
        doc(this.db, "rooms", room.roomId),
        async (snapshot) => {
          if (!snapshot.exists()) {
            void this.forget().then(() => {
              setCrossDeviceState({ error: "REMOVED" });
            });
            return;
          }
          const next = this.asRoom(room.roomId, snapshot.data());
          if (!next) return;
          // 判定看席位归属表：同一账号的另一台设备还在时 members 仍含本账号。
          if (!this.ownsSeat(next) && !(await this.adoptSeat(next))) {
            void this.forget().then(() => {
              setCrossDeviceState({ error: "REMOVED" });
            });
            return;
          }
          this.room = next;
          void writePersistedRoom(next);
          setCrossDeviceState({
            room: next,
            status: isCrossDevicePaired(next) ? "connected" : "waiting",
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
            // 文档 id 是 deviceId，归属账号在 writerUid 里（同一账号可能有多台设备）。
            const uid = typeof data.writerUid === "string" ? data.writerUid : "";
            if (!uid) return;
            this.presence.set(item.id, {
              uid,
              role:
                data.role === "desktop" || data.role === "mobile"
                  ? data.role
                  : null,
              platform: typeof data.platform === "string" ? data.platform : "",
              lastSeen: toMillis(data.lastSeen),
            });
          });
          setCrossDeviceState({
            devices: this.buildDevices(),
          });
          this.persistSnapshot();
        },
        (error) => this.handleListenerError(error)
      )
    );
  }

  /**
   * 主动向服务器读一次今天的饮水文档。
   *
   * 与 Pro 层同理：WebView 里的实时监听在弱网/代理下会退化成轮询，
   * 用户点了水另一端要等很久。定时补读一次是确定性兜底。
   */
  private async refreshTodayFromServer(): Promise<void> {
    const room = this.room;
    if (!room || !this.db || this.refreshingToday) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    const key = this.todayKey(room);
    if (!key) return;
    this.refreshingToday = true;
    try {
      const snapshot = await getDocFromServer(
        doc(this.db, "rooms", room.roomId, "drink", key)
      );
      if (!snapshot.exists()) return;
      this.remoteDay = this.asRemoteDay(key, snapshot.data());
      await this.recompute();
    } catch {
      // 读失败（没网 / 被移出）不改状态，监听与下一次定时器会再试。
    } finally {
      this.refreshingToday = false;
    }
  }

  private listenToday(): void {    const room = this.room;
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
      // 实时监听在弱网 / 代理下会退化成轮询，靠这次补读保证对端记的水
      // 最迟 45 秒内出现在本机，而不是一直等推送。
      void this.refreshTodayFromServer();
    }, 45 * 1000);
    this.bindEvents();
  }

  private bindEvents(): void {
    if (this.eventsBound) return;
    this.eventsBound = true;
    // payload 是 plugin-store 发来的对象（{ path, key }），path 为解析后的
    // 绝对路径；早期按字符串比较永远匹配不上，记水后不会触发上传。
    void listen<{ path?: unknown; key?: unknown }>("store://change", (event) => {
      const path = typeof event.payload?.path === "string" ? event.payload.path : "";
      if (path.endsWith("drink_history_store.json")) {
        // 本地记水 / 撤销先就地重算：今日合计立刻变，上传云端仍走防抖，
        // 连点不会把写云端刷成风暴。
        console.info("[cd] 记水事件(store)");
        void this.recompute();
        this.scheduleUpload();
      } else if (path.endsWith("config_store.json")) {
        // 改了饮水目标 / 提醒配置后，今日合计右侧的目标值与进度条要立刻重算，
        // 不能等下一次记水或 45 秒补读才刷新。目标变更不涉及上传，
        // 对端各自展示本机配置的目标，云端文档在下一次记水时自然带上新值。
        console.info("[cd] 配置变更(store)");
        void this.recompute();
      }
    });
    void listen("shui:drink-recorded", () => {
      console.info("[cd] 记水事件(event)");
      void this.recompute();
      this.scheduleUpload();
    });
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
    console.info("[cd] 安排上传(防抖 600ms)");
    this.uploadTimer = setTimeout(() => {
      this.uploadTimer = null;
      void this.uploadToday();
    }, 600);
  }

  private async writePresence(): Promise<void> {
    const room = this.room;
    if (!room || !this.db || !this.uid) return;
    try {
      await setDoc(
        doc(this.db, "rooms", room.roomId, "presence", this.deviceId),
        {
          role: this.role,
          platform: detectPlatformLabel(),
          available: true,
          reason: "active",
          lastSeen: serverTimestamp(),
          writerUid: this.uid,
        }
      );
    } catch (error) {
      this.handleListenerError(error);
    }
  }

  private async uploadToday(): Promise<void> {
    const room = this.room;
    if (!room || !this.db || !this.uid || this.uploading) {
      console.warn("[cd] 上传跳过(前置条件)", {
        room: !!room,
        db: !!this.db,
        uid: !!this.uid,
        uploading: this.uploading,
      });
      return;
    }
    const key = this.todayKey(room);
    if (!key) {
      console.warn("[cd] 上传跳过(无今日 key)", { roomId: room.roomId });
      return;
    }
    const startedAt = Date.now();
    this.uploading = true;
    try {
      const local = await readLocalToday(key, room.timezone);
      // 只剩撤销墓碑时也必须上传：否则「删掉最后一笔」永远同步不到对端。
      if (
        !local.entries.length &&
        !local.goal &&
        !local.revokedRequestIds.length
      ) {
        console.warn("[cd] 上传跳过(本机今天无数据)", { key });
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
        writerDevice: this.deviceId,
      });
      setCrossDeviceState({
        syncing: false,
        lastSyncedAt: Date.now(),
        error: null,
      });
      console.info("[cd] 上传完成", {
        roomId: room.roomId,
        key,
        entries: merged.size,
        elapsed: Date.now() - startedAt,
      });
      await this.recompute();
    } catch (error) {
      console.warn("[cd] 上传失败", {
        code: errorCode(error),
        error: String(error),
      });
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
        entries: combined.remoteEntries,
      },
    });
    // 桌面小窗、菜单栏进度环在独立 WebView 里没有会话，用落盘缓存共享对端水量。
    void writeTodayCache(key, combined.remoteAmount).then((changed) => {
      if (changed) refreshNativeWidget();
    });
    this.persistSnapshot();
  }

  /**
   * 把界面当前看到的合计与设备落盘，供下次冷启动水合。
   *
   * 只在今天有数据、且设备列表已经建起来之后写：attach() 刚挂上监听时
   * devices 还是空的，这时候落盘会把上一次的快照（对端名称、在线状态）盖掉。
   */
  private persistSnapshot(): void {
    const state = getCrossDeviceState();
    if (!state.today || !state.devices.length) return;
    void writeCardSnapshot({ today: state.today, devices: state.devices });
  }

  private buildDevices(): CrossDeviceDevice[] {
    const room = this.room;
    if (!room) return [];
    // 设备列表按席位归属表生成：同一账号的两台设备 uid 相同，按 uid 归并会
    // 把两台设备合并成一行，也无法分别移除。
    return Object.entries(room.owners)
      .map(([deviceId, uid]) => {
        const snapshot = this.presence.get(deviceId);
        const lastSeen = snapshot?.lastSeen ?? 0;
        const isSelf = deviceId === this.deviceId;
        const slotRole: CrossDeviceRole | null =
          room.slots.desktop === deviceId
            ? "desktop"
            : room.slots.mobile === deviceId
              ? "mobile"
              : null;
        return {
          deviceId,
          uid,
          role: snapshot?.role ?? slotRole,
          platform: snapshot?.platform ?? "",
          isSelf,
          online:
            isSelf ||
            (lastSeen > 0 && Date.now() - lastSeen <= CROSS_DEVICE_STALE_MS),
          lastSeen,
        };
      })
      .sort((left, right) => Number(right.isSelf) - Number(left.isSelf));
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
    if (!rawSlots) return null;
    const rawOwners =
      data.owners && typeof data.owners === "object"
        ? (data.owners as Record<string, unknown>)
        : null;
    if (!rawOwners) return null;
    const owners: Record<string, string> = {};
    for (const [deviceId, uid] of Object.entries(rawOwners)) {
      if (deviceId && typeof uid === "string" && uid) owners[deviceId] = uid;
    }
    if (!Object.keys(owners).length) return null;
    return {
      roomId,
      inviteCode: typeof data.inviteCode === "string" ? data.inviteCode : "",
      members,
      timezone:
        typeof data.timezone === "string" && data.timezone
          ? data.timezone
          : roomTimezone(),
      slots: {
        desktop: typeof rawSlots.desktop === "string" ? rawSlots.desktop : "",
        mobile: typeof rawSlots.mobile === "string" ? rawSlots.mobile : "",
      },
      owners,
      primaryDevice:
        typeof data.primaryDevice === "string"
          ? data.primaryDevice
          : typeof rawSlots.desktop === "string"
            ? rawSlots.desktop
            : "",
      tier: data.tier === "pro" ? "pro" : "free",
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
    console.warn("[cd] 同步监听错误", { code, error: String(error) });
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
    // 解绑 / 换房间 / 交给 Pro 层时同步清掉小窗缓存，避免继续累加旧房间的水量。
    void clearTodayCache();
  }
}

export const crossDeviceSession = new CrossDeviceSession();

/** 供调试与测试读取当前快照。 */
export function currentCrossDeviceState() {
  return getCrossDeviceState();
}
