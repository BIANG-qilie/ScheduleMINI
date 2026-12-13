import { describe, expect, it } from "vitest";
import {
  NEAR_AUTO_CONFIRM_KEY,
  NEAR_DROPOUT_MS,
  NEAR_HOLD_MS,
  NEAR_LOST_MS,
  NEAR_RSSI_MIN,
  acceptProximity,
  awaySession,
  declineProximity,
  isNearReading,
  laneGlyph,
  nearBeaconToken,
  parseNearSnapshot,
  readNearAutoConfirm,
  tickProximity,
  writeNearAutoConfirm,
  type NearSession,
} from "@/lib/near";

const eligible = {
  eligible: true,
  inCoexistence: false,
  autoConfirm: false,
};

function step(
  session: NearSession,
  now: number,
  near: boolean,
  extra?: Partial<typeof eligible>,
) {
  return tickProximity(session, { now, near, ...eligible, ...extra });
}

/** 按一秒一拍靠近，和手机上的轮询一致。 */
function hold(
  session: NearSession,
  start: number,
  end: number,
  extra?: Partial<typeof eligible>,
) {
  let result = step(session, start, true, extra);
  let now = start;
  while (now + 1_000 < end) {
    now += 1_000;
    result = step(result.session, now, true, extra);
  }
  if (end > start) result = step(result.session, end, true, extra);
  return result;
}

describe("nearBeaconToken", () => {
  it("同一邀请码推出同一个短标识，而且标识本身不是邀请码", async () => {
    const token = await nearBeaconToken("AB12CD");
    expect(token).toMatch(/^[0-9a-f]{8}$/);
    expect(token).not.toBe("ab12cd");
    expect(token).not.toContain("ab12cd");
    expect(await nearBeaconToken(" ab-12cd ")).toBe(token);
  });

  it("邀请码不同则短标识不同", async () => {
    const a = await nearBeaconToken("AB12CD");
    const b = await nearBeaconToken("AB12CE");
    expect(a).not.toBe(b);
  });

  it("没有可用邀请码时不发标识", async () => {
    expect(await nearBeaconToken(null)).toBeNull();
    expect(await nearBeaconToken("")).toBeNull();
    expect(await nearBeaconToken("abc")).toBeNull();
  });
});

describe("tickProximity", () => {
  it("条件不齐时不提示也不开始", () => {
    const result = step(awaySession(), 0, true, { eligible: false });
    expect(result.action).toBe("none");
    expect(result.session.phase).toBe("away");
  });

  it("靠近不够久不弹", () => {
    const result = hold(awaySession(), 0, NEAR_HOLD_MS - 1);
    expect(result.action).toBe("none");
    expect(result.session.phase).toBe("approaching");
  });

  it("保持足够久只弹一次", () => {
    const prompted = hold(awaySession(), 1_000, 1_000 + NEAR_HOLD_MS);
    expect(prompted.action).toBe("prompt");
    const again = step(prompted.session, 1_000 + NEAR_HOLD_MS + 1_000, true);
    expect(again.action).toBe("none");
    expect(again.session.phase).toBe("prompted");
  });

  it("这次不要之后，同一次靠近不再弹", () => {
    const prompted = hold(awaySession(), 0, NEAR_HOLD_MS);
    const declined = declineProximity(prompted.session);
    const again = step(declined, NEAR_HOLD_MS + 5_000, true);
    expect(again.action).toBe("none");
    expect(again.session.phase).toBe("dismissed");
  });

  it("离开后再靠近会再问", () => {
    const prompted = hold(awaySession(), 0, NEAR_HOLD_MS);
    let session = declineProximity(prompted.session);
    session = step(session, NEAR_HOLD_MS + NEAR_LOST_MS, false).session;
    expect(session.phase).toBe("away");
    const next = hold(
      session,
      NEAR_HOLD_MS + NEAR_LOST_MS,
      NEAR_HOLD_MS + NEAR_LOST_MS + NEAR_HOLD_MS,
    );
    expect(next.action).toBe("prompt");
  });

  it("信号短掉线不把这次靠近的计时清掉", () => {
    let session = step(awaySession(), 0, true).session;
    session = step(session, 2_000, true).session;
    session = step(session, 2_500, false).session;
    const result = step(session, NEAR_HOLD_MS, true);
    expect(result.action).toBe("prompt");
  });

  it("掉线超过窗口就重新计时", () => {
    let session = step(awaySession(), 0, true).session;
    session = step(session, NEAR_DROPOUT_MS + 1, true).session;
    expect(session.nearSince).toBe(NEAR_DROPOUT_MS + 1);
    const result = step(session, NEAR_DROPOUT_MS + 1 + 1_000, true);
    expect(result.action).toBe("none");
    expect(result.session.phase).toBe("approaching");
    expect(result.session.nearSince).toBe(NEAR_DROPOUT_MS + 1);
  });

  it("记住自动确认后直接开始，而且同一次靠近只开始一次", () => {
    const started = hold(awaySession(), 0, NEAR_HOLD_MS, { autoConfirm: true });
    expect(started.action).toBe("start");
    const again = step(started.session, NEAR_HOLD_MS + 1_000, true, {
      autoConfirm: true,
    });
    expect(again.action).toBe("none");
    expect(again.session.phase).toBe("started");
  });

  it("已经在共处中时不弹框也不再开始", () => {
    let session = awaySession();
    session = step(session, 0, true, {
      inCoexistence: true,
      autoConfirm: true,
    }).session;
    const result = step(session, NEAR_HOLD_MS + 5_000, true, {
      inCoexistence: true,
      autoConfirm: true,
    });
    expect(result.action).toBe("none");
    expect(result.session.phase).toBe("started");
  });

  it("共处从同步开始后，这次靠近不再开一次", () => {
    const prompted = hold(awaySession(), 0, NEAR_HOLD_MS);
    expect(prompted.session.phase).toBe("prompted");
    const closed = step(prompted.session, NEAR_HOLD_MS + 500, true, {
      inCoexistence: true,
      autoConfirm: true,
    });
    expect(closed.action).toBe("none");
    expect(closed.session.phase).toBe("started");
    const after = step(closed.session, NEAR_HOLD_MS + 1_500, true, {
      inCoexistence: false,
      autoConfirm: true,
    });
    expect(after.action).toBe("none");
  });
});

describe("near reading", () => {
  it("够近的负信号才算靠近", () => {
    expect(isNearReading(NEAR_RSSI_MIN)).toBe(true);
    expect(isNearReading(NEAR_RSSI_MIN - 1)).toBe(false);
    expect(isNearReading(-40)).toBe(true);
    expect(isNearReading(0)).toBe(false);
    expect(isNearReading(127)).toBe(false);
    expect(isNearReading(null)).toBe(false);
  });

  it("快照坏了就当成没看见", () => {
    expect(parseNearSnapshot("")).toEqual({ bluetooth: false, rssi: null });
    expect(parseNearSnapshot("{")).toEqual({ bluetooth: false, rssi: null });
    expect(parseNearSnapshot('{"bluetooth":true,"rssi":-60}')).toEqual({
      bluetooth: true,
      rssi: -60,
    });
    expect(parseNearSnapshot('{"bluetooth":false,"rssi":null}')).toEqual({
      bluetooth: false,
      rssi: null,
    });
  });
});

describe("以后自动确认", () => {
  it("只写本机这一个键", () => {
    const mem = new Map<string, string>();
    const storage = {
      getItem: (key: string) => mem.get(key) ?? null,
      setItem: (key: string, value: string) => void mem.set(key, value),
      removeItem: (key: string) => void mem.delete(key),
    };
    expect(readNearAutoConfirm(storage)).toBe(false);
    writeNearAutoConfirm(storage, true);
    expect([...mem.keys()]).toEqual([NEAR_AUTO_CONFIRM_KEY]);
    expect(mem.get(NEAR_AUTO_CONFIRM_KEY)).toBe("1");
    expect(readNearAutoConfirm(storage)).toBe(true);
    expect(NEAR_AUTO_CONFIRM_KEY).not.toMatch(/invite/i);
  });
});

describe("laneGlyph", () => {
  it("两个字的中文名用最后一个字", () => {
    expect(laneGlyph("小北")).toBe("北");
    expect(laneGlyph("阿南")).toBe("南");
  });

  it("一个字就用这个字，英文用首字母", () => {
    expect(laneGlyph("南")).toBe("南");
    expect(laneGlyph("alex")).toBe("A");
  });
});

describe("acceptProximity", () => {
  it("确认后记成这次已经开始", () => {
    const session = acceptProximity({
      phase: "prompted",
      nearSince: 0,
      lastNearAt: 10,
    });
    expect(session.phase).toBe("started");
    expect(session.lastNearAt).toBe(10);
  });
});
