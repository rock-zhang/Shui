/**
 * 设备席位换绑：账号 uid 变了，但设备还是同一台。
 *
 * 匿名配对后登录账号（或退出账号回到新的匿名身份）会更换 uid，而房间的
 * owners 记的是配对时的旧 uid。规则原本只允许「删席位」或「加新设备」，
 * 于是同一台设备会被误判成「已被移出」，本地配对快照被清掉，用户只能重配。
 *
 * 这里凭 (deviceId, 配对码) 向规则证明「我就是那台设备」，把 owners 里
 * 自己这一项原地换成新 uid；席位、配对码、配置都不变，对端无感。
 */
import { deleteField, doc, updateDoc, type Firestore } from "firebase/firestore";

export interface RebindableRoom {
  roomId: string;
  inviteCode: string;
  members: string[];
  owners: Record<string, string>;
}

export interface RebindResult {
  members: string[];
  owners: Record<string, string>;
}

/**
 * 把本机席位从 `room.owners[deviceId]` 换绑到 `uid`。
 *
 * 返回 null 表示不需要 / 无法换绑（没配对码、本机不占席位、账号没变）。
 * 规则拒绝时直接抛错，由调用方按「不是换绑场景」处理。
 */
export async function rebindRoomSeat(
  db: Firestore,
  room: RebindableRoom,
  deviceId: string,
  uid: string
): Promise<RebindResult | null> {
  const oldUid = room.owners[deviceId];
  if (!oldUid || oldUid === uid || !room.inviteCode) return null;
  const owners = { ...room.owners, [deviceId]: uid };
  // 旧账号可能还有另一台设备留在房间里（同账号双端登录后其中一台退出），
  // 那就不能把它从 members 里清掉；只有一台都不剩时才替换成新账号。
  const oldStillThere = Object.values(owners).includes(oldUid);
  const members = oldStillThere
    ? room.members.slice()
    : room.members.filter((id) => id !== oldUid);
  if (!members.includes(uid)) members.push(uid);
  // 一个房间最多两个账号；超出说明本地快照已经脏了，交给正常移除流程。
  if (members.length > 2) return null;

  const ref = doc(db, "rooms", room.roomId);
  await updateDoc(ref, {
    [`owners.${deviceId}`]: uid,
    members,
    migrateCode: room.inviteCode,
    migrateDevice: deviceId,
    migrateFrom: oldUid,
  });
  // 临时字段只是这次换绑的凭据，成功后清掉；清不掉也不影响后续写入
  // （规则对这三个字段长期白名单）。
  void updateDoc(ref, {
    migrateCode: deleteField(),
    migrateDevice: deleteField(),
    migrateFrom: deleteField(),
  }).catch(() => undefined);
  return { members, owners };
}
