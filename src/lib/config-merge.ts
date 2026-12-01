import {
  parseAppConfig,
  type AppConfig,
  type ScheduleItem,
} from "@/lib/config";
import {
  applyAnniversaryTombstones,
  applyTombstones,
  mergeAnniversariesLww,
  mergeItemsLww,
  mergeTombstones,
} from "@/lib/sync/couple";

/**
 * 界面保存前并上磁盘上的配置。
 * CLI 新加的条目只在磁盘上，这里会留下来；墓碑和后写的 updatedAt 仍按同步规则。
 */
export function mergeDiskAndOutgoing(disk: AppConfig, outgoing: AppConfig): AppConfig {
  const deletedItems = mergeTombstones(disk.deletedItems, outgoing.deletedItems);
  const deletedAnniversaries = mergeTombstones(
    disk.deletedAnniversaries,
    outgoing.deletedAnniversaries,
  );
  const mergedItems = applyTombstones(
    mergeItemsLww(disk.items, outgoing.items),
    deletedItems,
  );
  const byId = new Map(mergedItems.map((item) => [item.id, item]));
  const items: ScheduleItem[] = [];
  const seen = new Set<string>();
  for (const source of [outgoing.items, disk.items]) {
    for (const item of source) {
      const next = byId.get(item.id);
      if (!next || seen.has(item.id)) continue;
      items.push(next);
      seen.add(item.id);
    }
  }
  const anniversaries = applyAnniversaryTombstones(
    mergeAnniversariesLww(disk.anniversaries, outgoing.anniversaries),
    deletedAnniversaries,
  );
  const coexistence =
    (outgoing.coexistence.updatedAt || "") >= (disk.coexistence.updatedAt || "")
      ? outgoing.coexistence
      : disk.coexistence;
  return parseAppConfig({
    ...disk,
    ...outgoing,
    items,
    deletedItems,
    anniversaries,
    deletedAnniversaries,
    coexistence,
  });
}
