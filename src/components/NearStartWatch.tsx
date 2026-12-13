import { useEffect, useRef, useState } from "react";
import { NearStartDialog } from "@/components/NearStartDialog";
import { isPaired, partnerFacingName } from "@/lib/config";
import {
  NEAR_POLL_MS,
  acceptProximity,
  awaySession,
  declineProximity,
  isNearReading,
  nearBeaconToken,
  parseNearSnapshot,
  readNearAutoConfirm,
  tickProximity,
  writeNearAutoConfirm,
  type NearSession,
} from "@/lib/near";
import { nearBridge } from "@/lib/near-native";
import { useConfigStore } from "@/store/config-store";

function prefStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * 手机壳才有蓝牙桥。桌面没有这座桥，共处仍只走手动的「开启共处」。
 * 另一台靠现有同步进入；这边如果框还开着，共处一开始就关掉，不再开一次。
 */
export function NearStartWatch() {
  const inviteCode = useConfigStore((s) => s.config.couple.inviteCode ?? "");
  const partnerMemberId = useConfigStore(
    (s) => s.config.couple.partnerMemberId ?? "",
  );
  const soloMode = useConfigStore((s) => s.config.soloMode);
  const selfName = useConfigStore((s) => s.config.couple.selfName);
  const partnerName = useConfigStore((s) => partnerFacingName(s.config.couple));
  const selfColor = useConfigStore((s) => s.config.couple.selfColor);
  const partnerColor = useConfigStore((s) => s.config.couple.partnerColor);
  const inCoexistence = useConfigStore((s) => s.config.coexistence.current != null);
  const [open, setOpen] = useState(false);
  const sessionRef = useRef<NearSession>(awaySession());

  useEffect(() => {
    if (!inCoexistence) return;
    setOpen(false);
  }, [inCoexistence]);

  useEffect(() => {
    const bridge = nearBridge();
    if (!bridge) return;
    let cancel = false;
    let token: string | null = null;

    const poll = () => {
      if (cancel || !token) return;
      const state = useConfigStore.getState();
      const couple = state.config.couple;
      const paired = isPaired(couple) && !state.config.soloMode;
      let raw = "";
      try {
        raw = bridge.snapshot();
      } catch {
        raw = "";
      }
      const snap = parseNearSnapshot(raw);
      const eligible = paired && snap.bluetooth;
      const together = state.config.coexistence.current != null;
      const result = tickProximity(sessionRef.current, {
        now: Date.now(),
        near: eligible && isNearReading(snap.rssi),
        eligible,
        inCoexistence: together,
        autoConfirm: readNearAutoConfirm(prefStorage()),
      });
      if (cancel) return;
      sessionRef.current = result.session;
      if (result.action === "prompt") {
        setOpen(true);
        return;
      }
      if (result.action === "start") {
        setOpen(false);
        if (!together) void state.startCoexistence();
        return;
      }
      if (result.session.phase !== "prompted") setOpen(false);
    };

    const timer = window.setInterval(poll, NEAR_POLL_MS);
    const paired = Boolean(inviteCode && partnerMemberId) && !soloMode;
    void (async () => {
      const next = paired ? await nearBeaconToken(inviteCode) : null;
      if (cancel) return;
      token = next;
      if (!next) {
        bridge.stop();
        sessionRef.current = awaySession();
        setOpen(false);
        return;
      }
      bridge.start(next);
      poll();
    })();

    return () => {
      cancel = true;
      window.clearInterval(timer);
      bridge.stop();
    };
  }, [inviteCode, partnerMemberId, soloMode]);

  function decline() {
    sessionRef.current = declineProximity(sessionRef.current);
    setOpen(false);
  }

  function confirm(remember: boolean) {
    sessionRef.current = acceptProximity(sessionRef.current);
    if (remember) writeNearAutoConfirm(prefStorage(), true);
    setOpen(false);
    const state = useConfigStore.getState();
    if (!state.config.coexistence.current) void state.startCoexistence();
  }

  return (
    <NearStartDialog
      open={open}
      selfName={selfName}
      partnerName={partnerName}
      selfColor={selfColor}
      partnerColor={partnerColor}
      onConfirm={confirm}
      onDecline={decline}
    />
  );
}
