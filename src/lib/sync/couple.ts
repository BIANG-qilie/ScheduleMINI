import type {
  ActivityEvent,
  Anniversary,
  CoupleIdentity,
  DayMemory,
  ItemOwner,
  ScheduleItem,
} from "@/lib/config";
import {
  normalizeCoexistenceNodes,
  type CoexistenceNodes,
} from "@/lib/coexistence-nodes";
import { mergeActivity, packActivity, readSliceActivity } from "@/lib/activity";
import { normalizeAddress } from "@/lib/config";
import {
  applyDayMemoryTombstones,
  dayLabel,
  mergeDayMemoriesLww,
  mergeDayMemorySlice,
  prepareSyncMemories,
  type DayPhotoPort,
  type IncomingPhotoBlob,
  type PendingPhoto,
  type SyncedDayMemory,
} from "@/lib/day-memory";
import {
  decryptBytes,
  decryptPayload,
  digestBytes,
  digestJson,
  encryptBytes,
  encryptPayload,
  normalizeInviteCode,
} from "@/lib/sync/crypto";
import {
  fetchPhotoBlob,
  fetchPhotoHashes,
  fetchRoom,
  pushMemberSlice,
  pushPhotoBlob,
  relayPersonId,
  type RelayMember,
} from "@/lib/sync/relay";

/** 一个称呼：短标签 + 写入时间。空文本表示清掉 */
export type AddressStamp = { text: string; updatedAt: string };

/** 共处会话。current 为空表示已停，仍靠 updatedAt 做后写覆盖 */
export type SyncedCoexistence = {
  current: {
    id: string;
    startedAt: string;
    pauses: { pausedAt: string; resumedAt?: string }[];
    coexistenceNodes?: CoexistenceNodes;
  } | null;
  updatedAt: string;
};

/** 联合维护：每人槽位推送完整日程文档，拉取后按条目 id LWW 合并 */
export type PersonSlice = {
  items: ScheduleItem[];
  selfName: string;
  selfColor: string;
  /** shared-v2 = 全量共享文档 */
  doc?: "shared-v2";
  /** 删除墓碑：条目 id → 删除时间；晚于条目 updatedAt 则视为已删 */
  deletedItems?: Record<string, string>;
  /** 我给对方的称呼 */
  addressForThem?: AddressStamp;
  /** 正在进行的共处。记入之前不产生日程条目 */
  coexistence?: SyncedCoexistence;
  /** 缺省表示这台旧端还不同步纪念日，合并时保留本地 */
  anniversaries?: Anniversary[];
  deletedAnniversaries?: Tombstones;
  /** 缺省表示这台旧端还不同步「这一天」。照片只留哈希，字节在单独的加密块里。 */
  dayMemories?: SyncedDayMemory[];
  deletedDayMemories?: Tombstones;
  /**
   * 记录册。只追加元数据，不带照片字节。
   * 缺省表示旧端还没有这个字段，合并时保留本地，并让调用方提示这次没带上。
   */
  activity?: ActivityEvent[];
  /**
   * 本身份的绑定快照。同一人的其他设备靠它知道已经和谁配对；
   * 邀请码变了则跟着去新房间。不占第二个身份席位。
   */
  binding?: CoupleBinding;
};

/** 加密切片里的绑定。partnerMemberId 为空表示还没配对 */
export type CoupleBinding = {
  inviteCode: string;
  partnerMemberId: string | null;
  partnerName: string;
  partnerColor: string;
  pairedAt: string | null;
  updatedAt: string;
};

const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;

export function bindingFromCouple(couple: CoupleIdentity): CoupleBinding | null {
  if (!couple.bindingUpdatedAt) return null;
  const inviteCode = couple.inviteCode
    ? normalizeInviteCode(couple.inviteCode)
    : "";
  if (!inviteCode) return null;
  return {
    inviteCode,
    partnerMemberId: couple.partnerMemberId ?? null,
    partnerName: couple.partnerName,
    partnerColor: couple.partnerColor,
    pairedAt: couple.pairedAt ?? null,
    updatedAt: couple.bindingUpdatedAt,
  };
}

function sameBindingIdentity(a: CoupleIdentity, b: CoupleIdentity) {
  const roomA = a.inviteCode ? normalizeInviteCode(a.inviteCode) : "";
  const roomB = b.inviteCode ? normalizeInviteCode(b.inviteCode) : "";
  return (
    roomA === roomB &&
    (a.partnerMemberId ?? null) === (b.partnerMemberId ?? null) &&
    a.partnerName === b.partnerName &&
    a.partnerColor === b.partnerColor &&
    (a.pairedAt ?? null) === (b.pairedAt ?? null)
  );
}

/** 绑定内容变了才换时间戳，没变就沿用，明文指纹才不会每次都变 */
export function stampBinding(before: CoupleIdentity, after: CoupleIdentity): CoupleIdentity {
  if (sameBindingIdentity(before, after)) {
    return { ...after, bindingUpdatedAt: before.bindingUpdatedAt || "" };
  }
  return { ...after, bindingUpdatedAt: new Date().toISOString() };
}

function applyBindingHint(couple: CoupleIdentity, binding?: CoupleBinding | null): CoupleIdentity {
  if (!binding?.updatedAt || !binding.partnerMemberId) return couple;
  if (couple.bindingUpdatedAt && couple.bindingUpdatedAt > binding.updatedAt) {
    return couple;
  }
  const color = HEX_COLOR.test(binding.partnerColor || "")
    ? binding.partnerColor
    : couple.partnerColor;
  return {
    ...couple,
    partnerMemberId: binding.partnerMemberId,
    partnerName: binding.partnerName || couple.partnerName,
    partnerColor: color,
    pairedAt: binding.pairedAt || couple.pairedAt,
    bindingUpdatedAt: binding.updatedAt,
  };
}

function roomCodeOf(raw: unknown) {
  if (typeof raw !== "string" || !raw.trim()) return "";
  const code = normalizeInviteCode(raw);
  return code.length >= 4 ? code : "";
}

/** 本身份要去的新房间。redirect 优先，它不会被后续日程推送擦掉 */
export function followRoomCode(
  current: string,
  redirect: unknown,
  binding?: CoupleBinding | null,
) {
  const here = roomCodeOf(current);
  const fromRedirect = roomCodeOf(redirect);
  if (fromRedirect && fromRedirect !== here) return fromRedirect;
  const fromBinding = roomCodeOf(binding?.inviteCode);
  if (fromBinding && fromBinding !== here) return fromBinding;
  return "";
}

function otherPersonId(members: RelayMember[] | undefined, selfId: string) {
  for (const member of members ?? []) {
    const id = relayPersonId(member);
    if (id && id !== selfId) return id;
  }
  return "";
}

export function addressStamp(
  text: string | undefined,
  updatedAt: string | undefined,
): AddressStamp | null {
  if (!updatedAt) return null;
  return { text: normalizeAddress(text ?? ""), updatedAt };
}

/** 称呼后写覆盖。没有时间戳的一侧不参与 */
export function mergeAddressLww(
  local: AddressStamp | null,
  remote: AddressStamp | null | undefined,
): AddressStamp | null {
  if (!remote?.updatedAt) return local;
  const next = {
    text: normalizeAddress(remote.text ?? ""),
    updatedAt: remote.updatedAt,
  };
  if (!local?.updatedAt || next.updatedAt > local.updatedAt) return next;
  return local;
}

export function mergeCoexistenceLww(
  local: SyncedCoexistence | null,
  remote: SyncedCoexistence | null | undefined,
): SyncedCoexistence | null {
  if (!remote?.updatedAt) return local;
  const current = remote.current;
  const nodes = current ? normalizeCoexistenceNodes(current.coexistenceNodes) : undefined;
  const next: SyncedCoexistence =
    current?.id && current.startedAt
      ? {
          updatedAt: remote.updatedAt,
          current: {
            id: current.id,
            startedAt: current.startedAt,
            pauses: (current.pauses ?? [])
              .filter((pause) => pause.pausedAt)
              .map((pause) => ({
                pausedAt: pause.pausedAt,
                ...(pause.resumedAt ? { resumedAt: pause.resumedAt } : {}),
              })),
            ...(nodes ? { coexistenceNodes: nodes } : {}),
          },
        }
      : { current: null, updatedAt: remote.updatedAt };
  if (!local?.updatedAt || next.updatedAt > local.updatedAt) return next;
  return local;
}

export type Tombstones = Record<string, string>;

const TOMBSTONE_TTL_MS = 90 * 24 * 60 * 60 * 1000;

export function mergeTombstones(...sources: (Tombstones | undefined)[]) {
  const out: Tombstones = {};
  const cutoff = new Date(Date.now() - TOMBSTONE_TTL_MS).toISOString();
  for (const src of sources) {
    for (const [id, at] of Object.entries(src ?? {})) {
      if (at < cutoff) continue;
      if (!out[id] || at > out[id]) out[id] = at;
    }
  }
  return out;
}

export function applyTombstones(items: ScheduleItem[], tombstones: Tombstones) {
  return items.filter((it) => {
    const at = tombstones[it.id];
    return !at || itemUpdatedAt(it) > at;
  });
}

/** 同步结果落盘前再并一次本地状态，避免拉取期间的删除被旧条目盖回。 */
export function reconcileSyncResult(
  latest: {
    items: ScheduleItem[];
    deletedItems?: Tombstones;
    anniversaries?: Anniversary[];
    deletedAnniversaries?: Tombstones;
    dayMemories?: DayMemory[];
    deletedDayMemories?: Tombstones;
    activity?: ActivityEvent[];
  },
  synced: {
    items: ScheduleItem[];
    deletedItems?: Tombstones;
    anniversaries?: Anniversary[];
    deletedAnniversaries?: Tombstones;
    dayMemories?: DayMemory[];
    deletedDayMemories?: Tombstones;
    activity?: ActivityEvent[];
  },
) {
  const deletedItems = mergeTombstones(synced.deletedItems, latest.deletedItems);
  const items = applyTombstones(
    mergeItemsLww(synced.items, latest.items),
    deletedItems,
  );
  const deletedAnniversaries = mergeTombstones(
    synced.deletedAnniversaries,
    latest.deletedAnniversaries,
  );
  const anniversaries = applyAnniversaryTombstones(
    mergeAnniversariesLww(synced.anniversaries ?? [], latest.anniversaries ?? []),
    deletedAnniversaries,
  );
  const deletedDayMemories = mergeTombstones(
    synced.deletedDayMemories,
    latest.deletedDayMemories,
  );
  const dayMemories = applyDayMemoryTombstones(
    mergeDayMemoriesLww(synced.dayMemories ?? [], latest.dayMemories ?? []),
    deletedDayMemories,
  );
  return {
    items,
    deletedItems,
    anniversaries,
    deletedAnniversaries,
    dayMemories,
    deletedDayMemories,
    activity: mergeActivity(latest.activity, synced.activity),
  };
}

/** @deprecated 用 PersonSlice */
export type PartnerSlice = PersonSlice;

export function itemUpdatedAt(item: ScheduleItem) {
  return item.updatedAt || "1970-01-01T00:00:00.000Z";
}

/** Last-write-wins by updatedAt (ISO string compare). */
export function mergeItemsLww(
  local: ScheduleItem[],
  incoming: ScheduleItem[],
): ScheduleItem[] {
  const map = new Map<string, ScheduleItem>();
  for (const it of local) map.set(it.id, it);
  for (const it of incoming) {
    const cur = map.get(it.id);
    if (!cur || itemUpdatedAt(it) >= itemUpdatedAt(cur)) {
      map.set(it.id, it);
    }
  }
  return [...map.values()];
}

function anniversaryUpdatedAt(item: Anniversary) {
  return item.updatedAt || "1970-01-01T00:00:00.000Z";
}

export function mergeAnniversariesLww(local: Anniversary[], incoming: Anniversary[]) {
  const map = new Map<string, Anniversary>();
  for (const it of local) map.set(it.id, it);
  for (const it of incoming) {
    const cur = map.get(it.id);
    if (!cur || anniversaryUpdatedAt(it) >= anniversaryUpdatedAt(cur)) {
      map.set(it.id, it);
    }
  }
  return [...map.values()];
}

export function applyAnniversaryTombstones(items: Anniversary[], tombstones: Tombstones) {
  return items.filter((it) => {
    const at = tombstones[it.id];
    return !at || anniversaryUpdatedAt(it) > at;
  });
}

/**
 * 切片没带纪念日时不动本地。带了就后写覆盖，墓碑删掉双方都认的条目。
 */
export function mergeAnniversarySlice(
  local: Anniversary[],
  localTombstones: Tombstones | undefined,
  slice: Pick<PersonSlice, "anniversaries" | "deletedAnniversaries"> | null | undefined,
) {
  if (!slice || (slice.anniversaries == null && slice.deletedAnniversaries == null)) {
    return {
      anniversaries: local,
      deletedAnniversaries: mergeTombstones(localTombstones),
    };
  }
  const deletedAnniversaries = mergeTombstones(localTombstones, slice.deletedAnniversaries);
  const merged = slice.anniversaries
    ? mergeAnniversariesLww(local, slice.anniversaries)
    : local;
  return {
    anniversaries: applyAnniversaryTombstones(merged, deletedAnniversaries),
    deletedAnniversaries,
  };
}

/** @deprecated 联合维护后推送全量；保留供多端 rekey */
export function authoredItems(items: ScheduleItem[], memberId: string) {
  return items.filter((it) => (it.ownerId || memberId) === memberId);
}

export function selfItems(items: ScheduleItem[], memberId: string) {
  return authoredItems(items, memberId);
}

export function partnerAuthoredItems(items: ScheduleItem[], memberId: string) {
  return items.filter((it) => (it.ownerId || memberId) !== memberId);
}

export function partnerItems(items: ScheduleItem[], memberId: string) {
  return partnerAuthoredItems(items, memberId);
}

/** 自己车道（含共同） */
export function laneSelfItems(items: ScheduleItem[]) {
  return items.filter((it) => {
    const o = it.owner ?? "self";
    return o === "self" || o === "shared";
  });
}

/** 对方车道（含共同） */
export function lanePartnerItems(items: ScheduleItem[]) {
  return items.filter((it) => {
    const o = it.owner ?? "self";
    return o === "partner" || o === "shared";
  });
}

/** 对方视角翻转：self↔partner；shared 不变 */
export function flipOwnerForLocal(owner: ItemOwner | undefined): ItemOwner {
  const o = owner ?? "self";
  if (o === "shared") return "shared";
  return o === "self" ? "partner" : "self";
}

export function maxUpdatedAt(items: ScheduleItem[]) {
  let max = "1970-01-01T00:00:00.000Z";
  for (const it of items) {
    const t = itemUpdatedAt(it);
    if (t > max) max = t;
  }
  return max;
}

export function rekeyAuthoredItems(
  items: ScheduleItem[],
  fromPersonId: string,
  toPersonId: string,
): ScheduleItem[] {
  if (fromPersonId === toPersonId) return items;
  return items.map((it) => {
    const author = it.ownerId || fromPersonId;
    if (author !== fromPersonId) return it;
    return { ...it, ownerId: toPersonId };
  });
}

export async function buildEncryptedSelfSlice(
  inviteCode: string,
  couple: CoupleIdentity,
  items: ScheduleItem[],
  deletedItems: Tombstones = {},
  coexistence: SyncedCoexistence | null = null,
  anniversaries?: Anniversary[] | null,
  deletedAnniversaries?: Tombstones | null,
  dayMemories?: SyncedDayMemory[] | null,
  deletedDayMemories?: Tombstones | null,
  activity?: ActivityEvent[] | null,
) {
  // 联合维护：推送完整日程（相对本机归属）
  const all = items.map((it) => ({
    ...it,
    owner: (it.owner ?? "self") as ItemOwner,
  }));
  const address = addressStamp(couple.addressForThem, couple.addressForThemAt);
  const binding = bindingFromCouple(couple);
  const slice: PersonSlice = {
    items: all,
    selfName: couple.selfName,
    selfColor: couple.selfColor,
    doc: "shared-v2",
    deletedItems,
    ...(address ? { addressForThem: address } : {}),
    ...(coexistence?.updatedAt ? { coexistence } : {}),
    ...(binding ? { binding } : {}),
    ...(anniversaries
      ? {
          anniversaries,
          deletedAnniversaries: deletedAnniversaries ?? {},
        }
      : {}),
    ...(dayMemories
      ? {
          dayMemories: dayMemories.map((memory) => ({
            ...memory,
            photos: memory.photos.map((photo) => {
              const { data, ...rest } = photo;
              void data;
              return rest;
            }),
          })),
          deletedDayMemories: deletedDayMemories ?? {},
        }
      : {}),
    ...(activity ? { activity: packActivity(activity) } : {}),
  };
  const payload = await encryptPayload(inviteCode, slice);
  return {
    payload,
    docRev: await digestJson(slice),
    // 槽位版本 = 推送时刻：删除不会抬高条目最大时间，用它会被中继判旧拒收
    updatedAt: new Date().toISOString(),
    itemCount: all.length,
  };
}

/**
 * 拉取并合并共享文档：
 * - 本人槽：不翻转，LWW
 * - 对方槽：翻转 self↔partner（shared 保留），再 LWW
 */
export async function pullAndMergePartner(args: {
  inviteCode: string;
  couple: CoupleIdentity;
  items: ScheduleItem[];
  deletedItems?: Tombstones;
  anniversaries?: Anniversary[];
  deletedAnniversaries?: Tombstones;
  dayMemories?: DayMemory[];
  deletedDayMemories?: Tombstones;
  coexistence?: SyncedCoexistence | null;
  activity?: ActivityEvent[];
  baseUrl?: string | null;
}): Promise<{
  items: ScheduleItem[];
  deletedItems: Tombstones;
  anniversaries: Anniversary[];
  deletedAnniversaries: Tombstones;
  dayMemories: DayMemory[];
  deletedDayMemories: Tombstones;
  memoryBlobs: IncomingPhotoBlob[];
  memoryPending: PendingPhoto[];
  memoryErrors: string[];
  activity: ActivityEvent[];
  /** 对方的切片没有记录册字段。内容仍合并，调用方要明说。 */
  activityMissing: boolean;
  couple: CoupleIdentity;
  coexistence: SyncedCoexistence | null;
  partnerOnline: boolean;
  selfSliceMerged: boolean;
  /** 本身份已经换到这间房。调用方应改去同步它，不要再把旧切片推回原房间 */
  followInviteCode?: string;
  error?: string;
}> {
  const untouchedMemories = () => ({
    dayMemories: args.dayMemories ?? [],
    deletedDayMemories: mergeTombstones(args.deletedDayMemories),
    memoryBlobs: [] as IncomingPhotoBlob[],
    memoryPending: [] as PendingPhoto[],
    memoryErrors: [] as string[],
  });
  const code = normalizeInviteCode(args.inviteCode);
  const selfId = args.couple.memberId;
  const room = await fetchRoom(code, args.baseUrl);
  if (!room.ok) {
    return {
      items: args.items,
      deletedItems: args.deletedItems ?? {},
      anniversaries: args.anniversaries ?? [],
      deletedAnniversaries: mergeTombstones(args.deletedAnniversaries),
      ...untouchedMemories(),
      couple: args.couple,
      coexistence: args.coexistence ?? null,
      activity: packActivity(args.activity ?? []),
      activityMissing: false,
      partnerOnline: false,
      selfSliceMerged: false,
      error: room.error,
    };
  }

  const members = room.data.members ?? [];
  const selfEntry = members.find((m) => relayPersonId(m) === selfId);
  const others = members.filter((m) => {
    const id = relayPersonId(m);
    return Boolean(id) && id !== selfId;
  });

  let merged = [...args.items];
  let tombstones = mergeTombstones(args.deletedItems);
  let anniversaries = [...(args.anniversaries ?? [])];
  let deletedAnniversaries = mergeTombstones(args.deletedAnniversaries);
  let dayMemories = [...(args.dayMemories ?? [])];
  let deletedDayMemories = mergeTombstones(args.deletedDayMemories);
  let memoryBlobs: IncomingPhotoBlob[] = [];
  let memoryPending: PendingPhoto[] = [];
  let memoryErrors: string[] = [];
  let selfSliceMerged = false;
  let addressForThem = addressStamp(
    args.couple.addressForThem,
    args.couple.addressForThemAt,
  );
  let addressForMe = addressStamp(
    args.couple.addressForMe,
    args.couple.addressForMeAt,
  );
  let coexistence = args.coexistence ?? null;
  let activity = [...(args.activity ?? [])];
  let activityMissing = false;
  let selfBinding: CoupleBinding | null = null;
  let nextCouple: CoupleIdentity = {
    ...args.couple,
    inviteCode: code,
  };

  const applySliceMeta = (slice: PersonSlice, mine: boolean) => {
    if (mine) {
      addressForThem = mergeAddressLww(addressForThem, slice.addressForThem);
      if (slice.binding?.updatedAt) selfBinding = slice.binding;
    }
    coexistence = mergeCoexistenceLww(coexistence, slice.coexistence);
    const nextAnniversaries = mergeAnniversarySlice(
      anniversaries,
      deletedAnniversaries,
      slice,
    );
    anniversaries = nextAnniversaries.anniversaries;
    deletedAnniversaries = nextAnniversaries.deletedAnniversaries;
    const nextMemories = mergeDayMemorySlice(dayMemories, deletedDayMemories, slice);
    dayMemories = nextMemories.dayMemories;
    deletedDayMemories = mergeTombstones(nextMemories.deletedDayMemories);
    const live = new Set(
      dayMemories.flatMap((memory) =>
        memory.photos.map((photo) => `${memory.date}/${photo.file}`),
      ),
    );
    memoryBlobs = [
      ...memoryBlobs.filter((blob) => live.has(`${blob.date}/${blob.file}`)),
      ...nextMemories.blobs,
    ];
    memoryPending = [
      ...memoryPending.filter((photo) => live.has(`${photo.date}/${photo.file}`)),
      ...nextMemories.pending,
    ];
    memoryErrors = [...memoryErrors, ...nextMemories.errors];
    const read = readSliceActivity(
      slice,
      mine,
      Object.prototype.hasOwnProperty.call(slice, "activity"),
    );
    if (read.missing) activityMissing = true;
    activity = mergeActivity(activity, read.events);
  };

  const memoryState = () => ({
    dayMemories,
    deletedDayMemories,
    memoryBlobs,
    memoryPending,
    memoryErrors,
  });

  if (selfEntry?.payload) {
    try {
      const slice = await decryptPayload<PersonSlice>(code, selfEntry.payload);
      const remote = (slice.items ?? []).map((it) => ({
        ...it,
        owner: (it.owner ?? "self") as ItemOwner,
      }));
      merged = mergeItemsLww(merged, remote);
      tombstones = mergeTombstones(tombstones, slice.deletedItems);
      applySliceMeta(slice, true);
      selfSliceMerged = true;
    } catch {
      // keep local
    }
  }

  nextCouple = applyBindingHint(nextCouple, selfBinding);
  const followInviteCode = followRoomCode(
    code,
    selfEntry?.redirect,
    selfBinding,
  );

  const withAddress = (couple: CoupleIdentity): CoupleIdentity => ({
    ...couple,
    addressForThem: addressForThem?.text ?? "",
    addressForThemAt: addressForThem?.updatedAt ?? "",
    addressForMe: addressForMe?.text ?? "",
    addressForMeAt: addressForMe?.updatedAt ?? "",
  });

  if (followInviteCode) {
    return {
      items: applyTombstones(merged, tombstones),
      deletedItems: tombstones,
      anniversaries,
      deletedAnniversaries,
      ...memoryState(),
      couple: withAddress(stampBinding(args.couple, nextCouple)),
      coexistence,
      activity,
      activityMissing,
      partnerOnline: Boolean(nextCouple.partnerMemberId),
      selfSliceMerged,
      followInviteCode,
    };
  }

  if (others.length === 0) {
    const keepHint = Boolean(nextCouple.partnerMemberId);
    const alone: CoupleIdentity = keepHint
      ? nextCouple
      : {
          ...nextCouple,
          partnerMemberId: null,
          pairedAt: args.couple.pairedAt,
        };
    return {
      items: applyTombstones(merged, tombstones),
      deletedItems: tombstones,
      anniversaries,
      deletedAnniversaries,
      ...memoryState(),
      couple: withAddress(stampBinding(args.couple, alone)),
      coexistence,
      activity,
      activityMissing,
      partnerOnline: false,
      selfSliceMerged,
    };
  }

  const partner = others[0];
  const partnerId = relayPersonId(partner);
  let slice: PersonSlice;
  try {
    slice = await decryptPayload<PersonSlice>(code, partner.payload);
  } catch {
    return {
      items: applyTombstones(merged, tombstones),
      deletedItems: tombstones,
      anniversaries,
      deletedAnniversaries,
      ...memoryState(),
      couple: withAddress(nextCouple),
      coexistence,
      activity,
      activityMissing,
      partnerOnline: false,
      selfSliceMerged,
      error: "解密对方日程失败，请确认邀请码一致",
    };
  }

  const fromPartner = (slice.items ?? []).map((it) => ({
    ...it,
    owner: flipOwnerForLocal(it.owner),
    ownerId: it.ownerId || partnerId,
  }));
  merged = mergeItemsLww(merged, fromPartner);
  tombstones = mergeTombstones(tombstones, slice.deletedItems);
  if (
    args.couple.partnerMemberId &&
    args.couple.partnerMemberId !== partnerId
  ) {
    addressForThem = { text: "", updatedAt: new Date().toISOString() };
    addressForMe = null;
  }
  addressForMe = mergeAddressLww(addressForMe, slice.addressForThem);
  applySliceMeta(slice, false);

  return {
    items: applyTombstones(merged, tombstones),
    deletedItems: tombstones,
    couple: withAddress(
      stampBinding(args.couple, {
        ...nextCouple,
        partnerMemberId: partnerId,
        partnerName: slice.selfName || partner.name || args.couple.partnerName,
        partnerColor: slice.selfColor || partner.color || args.couple.partnerColor,
        pairedAt: args.couple.pairedAt || nextCouple.pairedAt || new Date().toISOString(),
      }),
    ),
    coexistence,
    anniversaries,
    deletedAnniversaries,
    ...memoryState(),
    activity,
    activityMissing,
    partnerOnline: true,
    selfSliceMerged,
  };
}

export async function pushSelfSlice(args: {
  inviteCode: string;
  couple: CoupleIdentity;
  items: ScheduleItem[];
  deletedItems?: Tombstones;
  anniversaries?: Anniversary[] | null;
  deletedAnniversaries?: Tombstones | null;
  dayMemories?: SyncedDayMemory[] | null;
  deletedDayMemories?: Tombstones | null;
  coexistence?: SyncedCoexistence | null;
  activity?: ActivityEvent[] | null;
  baseUrl?: string | null;
}) {
  const code = normalizeInviteCode(args.inviteCode);
  const { payload, docRev, updatedAt } = await buildEncryptedSelfSlice(
    code,
    args.couple,
    args.items,
    args.deletedItems,
    args.coexistence ?? null,
    args.anniversaries,
    args.deletedAnniversaries,
    args.dayMemories,
    args.deletedDayMemories,
    args.activity,
  );
  return pushMemberSlice({
    inviteCode: code,
    memberId: args.couple.memberId,
    name: args.couple.selfName,
    color: args.couple.selfColor,
    payload,
    docRev,
    updatedAt,
    baseUrl: args.baseUrl,
  });
}

export type SyncOnceResult = {
  items: ScheduleItem[];
  deletedItems: Tombstones;
  anniversaries: Anniversary[];
  deletedAnniversaries: Tombstones;
  dayMemories: DayMemory[];
  deletedDayMemories: Tombstones;
  /** 照片没能按上限传出去或没能落盘。日程同步仍可能成功。 */
  memoryErrors: string[];
  activity: ActivityEvent[];
  activityMissing: boolean;
  couple: CoupleIdentity;
  coexistence: SyncedCoexistence | null;
  partnerOnline: boolean;
  selfSliceMerged: boolean;
  /** 中继房间代数。长轮询用它判断有没有新写入 */
  roomRev?: number;
  error?: string;
};

export type SyncLatest = {
  items: ScheduleItem[];
  deletedItems: Tombstones;
  anniversaries?: Anniversary[];
  deletedAnniversaries?: Tombstones;
  dayMemories?: DayMemory[];
  deletedDayMemories?: Tombstones;
  activity?: ActivityEvent[];
  couple?: CoupleIdentity;
  coexistence?: SyncedCoexistence | null;
};

export type SyncRoomArgs = {
  inviteCode: string;
  couple: CoupleIdentity;
  items: ScheduleItem[];
  deletedItems: Tombstones;
  anniversaries?: Anniversary[];
  deletedAnniversaries?: Tombstones;
  dayMemories?: DayMemory[];
  deletedDayMemories?: Tombstones;
  activity?: ActivityEvent[];
  photos?: DayPhotoPort;
  coexistence?: SyncedCoexistence | null;
  baseUrl?: string | null;
  latest?: () => SyncLatest;
  /**
   * 测试用：拉取之后、推送之前。用来把「对方这时才加入」插进同一次同步。
   */
  afterPull?: () => Promise<void> | void;
};

/**
 * 一次完整同步：拉取 → 合并 → 推送。
 * latest() 返回推送前的最新本地状态，避免覆盖同步期间的本地编辑。
 * 若这次拉取时对方还没进房间，推送返回的成员列表里已经有对方，会再合并一次。
 * 若本身份留了换房间标记，则改去新房间同步，不再把旧切片推回原房间。
 */
async function materializePhotoRefs(args: {
  inviteCode: string;
  refs: readonly PendingPhoto[];
  photos?: DayPhotoPort;
  baseUrl?: string | null;
  local: readonly DayMemory[];
}): Promise<{ writeError: string | null; errors: string[] }> {
  if (args.refs.length === 0) return { writeError: null, errors: [] };
  if (!args.photos) return { writeError: "照片没有保存下来", errors: [] };
  const photos = args.photos;
  const byHash = new Map<string, Uint8Array>();
  for (const memory of args.local) {
    for (const photo of memory.photos) {
      const bytes = await photos.read(memory.date, photo.file);
      if (!bytes || bytes.byteLength === 0) continue;
      const hash = await digestBytes(bytes);
      if (!byHash.has(hash)) byHash.set(hash, bytes);
    }
  }
  const errors: string[] = [];
  for (const ref of args.refs) {
    const atPath = await photos.read(ref.date, ref.file);
    if (
      atPath &&
      atPath.byteLength === ref.bytes &&
      (await digestBytes(atPath)) === ref.hash
    ) {
      if (!byHash.has(ref.hash)) byHash.set(ref.hash, atPath);
      continue;
    }
    let plain = byHash.get(ref.hash) ?? null;
    if (plain && plain.byteLength !== ref.bytes) plain = null;
    if (!plain) {
      const got = await fetchPhotoBlob(args.inviteCode, ref.hash, args.baseUrl);
      if (!got.ok) {
        errors.push(`「${dayLabel(ref.date)}」有照片没有传过来`);
        continue;
      }
      try {
        plain = await decryptBytes(args.inviteCode, got.data.payload);
      } catch {
        errors.push(`「${dayLabel(ref.date)}」有照片没有传过来`);
        continue;
      }
      if (
        plain.byteLength !== ref.bytes ||
        (await digestBytes(plain)) !== ref.hash
      ) {
        errors.push(`「${dayLabel(ref.date)}」有照片没有传过来`);
        continue;
      }
      byHash.set(ref.hash, plain);
    }
    try {
      await photos.write(ref.date, ref.file, plain);
    } catch {
      return { writeError: "照片没有保存下来", errors };
    }
  }
  return { writeError: null, errors };
}

export async function syncRoomOnce(args: SyncRoomArgs): Promise<SyncOnceResult> {
  return syncRoomOnceAt(args, 0);
}

async function syncRoomOnceAt(
  args: SyncRoomArgs,
  depth: number,
): Promise<SyncOnceResult> {
  const pulled = await pullAndMergePartner(args);
  if (pulled.followInviteCode && depth < 2) {
    return syncRoomOnceAt(
      {
        ...args,
        afterPull: undefined,
        inviteCode: pulled.followInviteCode,
        couple: { ...pulled.couple, inviteCode: pulled.followInviteCode },
        items: pulled.items,
        deletedItems: pulled.deletedItems,
        anniversaries: pulled.anniversaries,
        deletedAnniversaries: pulled.deletedAnniversaries,
        dayMemories: pulled.dayMemories,
        deletedDayMemories: pulled.deletedDayMemories,
        activity: pulled.activity,
        coexistence: pulled.coexistence,
      },
      depth + 1,
    );
  }
  if (pulled.error && !pulled.selfSliceMerged && !pulled.partnerOnline) {
    return {
      ...pulled,
      items: args.items,
      deletedItems: args.deletedItems,
      anniversaries: args.anniversaries ?? pulled.anniversaries,
      deletedAnniversaries:
        args.deletedAnniversaries ?? pulled.deletedAnniversaries,
      dayMemories: args.dayMemories ?? pulled.dayMemories,
      deletedDayMemories:
        args.deletedDayMemories ?? pulled.deletedDayMemories,
      memoryErrors: pulled.memoryErrors,
      coexistence: args.coexistence ?? null,
    };
  }

  let memoryWriteError: string | null = null;
  const photoErrors: string[] = [];
  if (pulled.memoryBlobs.length > 0) {
    if (!args.photos) {
      memoryWriteError = "照片没有保存下来";
    } else {
      try {
        for (const blob of pulled.memoryBlobs) {
          await args.photos.write(blob.date, blob.file, blob.bytes);
        }
      } catch {
        memoryWriteError = "照片没有保存下来";
      }
    }
  }
  if (!memoryWriteError && pulled.memoryPending.length > 0) {
    const saved = await materializePhotoRefs({
      inviteCode: args.inviteCode,
      refs: pulled.memoryPending,
      photos: args.photos,
      baseUrl: args.baseUrl,
      local: args.dayMemories ?? [],
    });
    if (saved.writeError) memoryWriteError = saved.writeError;
    photoErrors.push(...saved.errors);
  }

  if (args.afterPull) await args.afterPull();

  const now = args.latest?.() ?? {
    items: args.items,
    deletedItems: args.deletedItems,
    anniversaries: args.anniversaries,
    deletedAnniversaries: args.deletedAnniversaries,
    dayMemories: args.dayMemories,
    deletedDayMemories: args.deletedDayMemories,
    couple: args.couple,
    coexistence: args.coexistence ?? null,
  };
  const deletedItems = mergeTombstones(pulled.deletedItems, now.deletedItems);
  const items = applyTombstones(
    mergeItemsLww(pulled.items, now.items),
    deletedItems,
  );
  const deletedAnniversaries = mergeTombstones(
    pulled.deletedAnniversaries,
    now.deletedAnniversaries,
  );
  const anniversaries = applyAnniversaryTombstones(
    mergeAnniversariesLww(
      pulled.anniversaries,
      now.anniversaries ?? pulled.anniversaries,
    ),
    deletedAnniversaries,
  );
  const deletedDayMemories = mergeTombstones(
    pulled.deletedDayMemories,
    now.deletedDayMemories,
  );
  let dayMemories = applyDayMemoryTombstones(
    mergeDayMemoriesLww(
      pulled.dayMemories,
      now.dayMemories ?? pulled.dayMemories,
    ),
    deletedDayMemories,
  );
  const memoryErrors = [...pulled.memoryErrors, ...photoErrors];
  let packedMemories: SyncedDayMemory[] | null = null;
  if (memoryWriteError) {
    dayMemories = now.dayMemories ?? args.dayMemories ?? [];
    memoryErrors.push(memoryWriteError);
  } else if (args.dayMemories !== undefined) {
    const listed = await fetchPhotoHashes(args.inviteCode, args.baseUrl);
    const stored = new Set(
      listed.ok && Array.isArray(listed.data.hashes) ? listed.data.hashes : [],
    );
    const prepared = await prepareSyncMemories(
      dayMemories,
      (date, file) => (args.photos ? args.photos.read(date, file) : null),
      stored,
    );
    const failed = new Set<string>();
    for (const upload of prepared.uploads) {
      const payload = await encryptBytes(args.inviteCode, upload.bytes);
      const put = await pushPhotoBlob({
        inviteCode: args.inviteCode,
        hash: upload.hash,
        payload,
        baseUrl: args.baseUrl,
      });
      if (!put.ok) failed.add(upload.hash);
    }
    packedMemories = prepared.memories.map((memory) => ({
      ...memory,
      photos: memory.photos.map((photo) => {
        if (!photo.hash || !failed.has(photo.hash)) return photo;
        const { hash, ...rest } = photo;
        void hash;
        return rest;
      }),
    }));
    memoryErrors.push(...prepared.errors);
    if (failed.size > 0) memoryErrors.push("有照片没有传出去");
  }
  const addressForThem = mergeAddressLww(
    addressStamp(pulled.couple.addressForThem, pulled.couple.addressForThemAt),
    addressStamp(now.couple?.addressForThem, now.couple?.addressForThemAt),
  );
  const addressForMe = mergeAddressLww(
    addressStamp(pulled.couple.addressForMe, pulled.couple.addressForMeAt),
    addressStamp(now.couple?.addressForMe, now.couple?.addressForMeAt),
  );
  const coexistence = mergeCoexistenceLww(
    pulled.coexistence,
    now.coexistence,
  );
  const activity = mergeActivity(pulled.activity, now.activity ?? args.activity ?? []);
  const couple: CoupleIdentity = {
    ...pulled.couple,
    selfName: now.couple?.selfName || pulled.couple.selfName,
    selfColor: now.couple?.selfColor || pulled.couple.selfColor,
    addressForThem: addressForThem?.text ?? "",
    addressForThemAt: addressForThem?.updatedAt ?? "",
    addressForMe: addressForMe?.text ?? "",
    addressForMeAt: addressForMe?.updatedAt ?? "",
  };

  const pushed = await pushSelfSlice({
    inviteCode: args.inviteCode,
    couple,
    items,
    deletedItems,
    anniversaries,
    deletedAnniversaries,
    dayMemories:
      memoryWriteError || args.dayMemories === undefined ? null : packedMemories,
    deletedDayMemories:
      memoryWriteError || args.dayMemories === undefined
        ? null
        : deletedDayMemories,
    coexistence,
    activity,
    baseUrl: args.baseUrl,
  });
  const error = !pushed.ok
    ? pushed.error
    : pushed.data.rejected
      ? "中继拒收，稍后重试"
      : pulled.error;
  const result: SyncOnceResult = {
    ...pulled,
    items,
    deletedItems,
    anniversaries,
    deletedAnniversaries,
    dayMemories,
    deletedDayMemories,
    memoryErrors,
    couple,
    coexistence,
    activity,
    error,
    roomRev: pushed.ok ? pushed.data.rev : undefined,
  };
  if (!pushed.ok || depth >= 2) return result;

  const redirect = followRoomCode(
    args.inviteCode,
    pushed.data.members.find((m) => relayPersonId(m) === couple.memberId)?.redirect,
    null,
  );
  if (redirect) {
    return syncRoomOnceAt(
      {
        ...args,
        afterPull: undefined,
        inviteCode: redirect,
        couple: { ...couple, inviteCode: redirect },
        items,
        deletedItems,
        anniversaries,
        deletedAnniversaries,
        dayMemories,
        deletedDayMemories,
        activity,
        coexistence,
      },
      depth + 1,
    );
  }
  const other = otherPersonId(pushed.data.members, couple.memberId);
  if (other && other !== (couple.partnerMemberId || "")) {
    return syncRoomOnceAt(
      {
        ...args,
        afterPull: undefined,
        couple,
        items,
        deletedItems,
        anniversaries,
        deletedAnniversaries,
        dayMemories,
        deletedDayMemories,
        activity,
        coexistence,
      },
      depth + 1,
    );
  }
  return result;
}

/** 把「这个身份去了新房间」写进旧房间。日程推送不会清掉 redirect */
export async function publishRoomRedirect(args: {
  fromCode: string;
  toCode: string;
  couple: CoupleIdentity;
  items: ScheduleItem[];
  deletedItems?: Tombstones;
  anniversaries?: Anniversary[] | null;
  deletedAnniversaries?: Tombstones | null;
  coexistence?: SyncedCoexistence | null;
  activity?: ActivityEvent[] | null;
  baseUrl?: string | null;
}) {
  const fromCode = normalizeInviteCode(args.fromCode);
  const toCode = normalizeInviteCode(args.toCode);
  const couple: CoupleIdentity = {
    ...args.couple,
    inviteCode: toCode,
    bindingUpdatedAt: new Date().toISOString(),
  };
  const { payload, docRev, updatedAt } = await buildEncryptedSelfSlice(
    fromCode,
    couple,
    args.items,
    args.deletedItems,
    args.coexistence ?? null,
    args.anniversaries,
    args.deletedAnniversaries,
    null,
    null,
    args.activity,
  );
  return pushMemberSlice({
    inviteCode: fromCode,
    memberId: args.couple.memberId,
    name: args.couple.selfName,
    color: args.couple.selfColor,
    payload,
    docRev,
    updatedAt,
    redirect: toCode,
    baseUrl: args.baseUrl,
  });
}
