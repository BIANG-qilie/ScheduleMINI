import { composeWeeklyScore, midiToFreq, type WeeklyScore } from "@/lib/weekly-report-score";
import type { WeekFacts } from "@/lib/weekly-report";

const MASTER_GAIN = 0.22;

export type WeeklyMusic = {
  stop: () => void;
  setMuted: (muted: boolean) => void;
};

type Stoppable = {
  stop: (when?: number) => void;
  onended: ((this: AudioScheduledSourceNode, ev: Event) => void) | null;
};

let sharedCtx: AudioContext | null = null;
let active: WeeklyMusic | null = null;

function audioContextCtor(): (new () => AudioContext) | null {
  if (typeof window === "undefined") return null;
  const legacy = window as Window & { webkitAudioContext?: new () => AudioContext };
  return window.AudioContext ?? legacy.webkitAudioContext ?? null;
}

/** 必须在点开那一周的同一次点击里调用。系统仍拦截时保持静音，不提示。 */
export function unlockWeeklyReportAudio() {
  const Ctor = audioContextCtor();
  if (!Ctor) return;
  try {
    if (!sharedCtx || sharedCtx.state === "closed") sharedCtx = new Ctor();
    if (sharedCtx.state === "suspended") {
      const pending = sharedCtx.resume();
      void pending.catch(() => undefined);
    }
  } catch {
    sharedCtx = null;
  }
}

export function resetWeeklyReportAudio() {
  active?.stop();
  active = null;
  const ctx = sharedCtx;
  sharedCtx = null;
  if (ctx && ctx.state !== "closed") {
    void ctx.close().catch(() => undefined);
  }
}

function blip(
  ctx: AudioContext,
  dest: AudioNode,
  type: OscillatorType,
  freq: number,
  when: number,
  duration: number,
  gain: number,
  live: Stoppable[],
) {
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  const level = Math.max(0.0001, gain);
  const end = when + Math.max(duration, 0.04);
  const attack = when + 0.01;
  const hold = Math.max(attack + 0.005, end - 0.02);
  osc.type = type;
  osc.frequency.setValueAtTime(freq, when);
  amp.gain.setValueAtTime(0.0001, when);
  amp.gain.exponentialRampToValueAtTime(level, attack);
  amp.gain.setValueAtTime(level, hold);
  amp.gain.exponentialRampToValueAtTime(0.0001, end);
  osc.connect(amp);
  amp.connect(dest);
  osc.start(when);
  osc.stop(end + 0.01);
  live.push(osc);
  osc.onended = () => {
    const index = live.indexOf(osc);
    if (index >= 0) live.splice(index, 1);
  };
}

export function playWeeklyScore(score: WeeklyScore, ctx: AudioContext): WeeklyMusic {
  const master = ctx.createGain();
  master.gain.setValueAtTime(MASTER_GAIN, ctx.currentTime);
  master.connect(ctx.destination);
  const eighth = 30 / score.tempo;
  const loop = score.melody.length * eighth;
  const live: Stoppable[] = [];
  let stopped = false;
  let muted = false;
  let next = ctx.currentTime + 0.06;

  const schedule = (origin: number) => {
    score.melody.forEach((midi, index) => {
      if (midi < 0) return;
      const swing = index % 2 === 1 ? eighth * score.swing : 0;
      blip(ctx, master, "square", midiToFreq(midi), origin + index * eighth + swing, eighth * 0.86, 0.34, live);
    });
    score.bass.forEach((midi, index) => {
      if (midi < 0) return;
      blip(ctx, master, "triangle", midiToFreq(midi), origin + index * eighth, eighth * 0.92, 0.26, live);
    });
    score.chords.forEach((triad, bar) => {
      for (const eighthIndex of [2, 6]) {
        const when = origin + (bar * 8 + eighthIndex) * eighth;
        for (const midi of triad) {
          blip(ctx, master, "square", midiToFreq(midi), when, 0.07, 0.07, live);
        }
      }
    });
    for (let index = 0; index < score.melody.length; index += 2) {
      blip(ctx, master, "square", 1760, origin + index * eighth, 0.03, 0.045, live);
    }
  };

  const pump = () => {
    if (stopped) return;
    const horizon = ctx.currentTime + 0.35;
    while (next < horizon) {
      schedule(next);
      next += loop;
    }
  };
  pump();
  const timer = setInterval(pump, 120);
  const nodeTimer = timer as unknown as { unref?: () => void };
  nodeTimer.unref?.();

  const applyGain = () => {
    master.gain.setValueAtTime(muted ? 0 : MASTER_GAIN, ctx.currentTime);
  };

  return {
    setMuted(value: boolean) {
      muted = value;
      if (!stopped) applyGain();
    },
    stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      const when = ctx.currentTime;
      try {
        master.gain.cancelScheduledValues(when);
        master.gain.setValueAtTime(0, when);
      } catch {
        /* 上下文已经关掉 */
      }
      for (const node of [...live]) {
        try {
          node.stop(when + 0.02);
        } catch {
          /* 这个音已经结束 */
        }
      }
      live.length = 0;
      try {
        master.disconnect();
      } catch {
        /* 已经断开 */
      }
    },
  };
}

export function startWeeklyReportMusic(facts: WeekFacts): WeeklyMusic {
  const previous = active;
  active = null;
  previous?.stop();
  const score = composeWeeklyScore(facts);
  const ctx = sharedCtx;
  let playback: WeeklyMusic | null = null;
  let stopped = false;
  let muted = false;
  let onState: (() => void) | null = null;

  const begin = () => {
    if (stopped || playback || !ctx || ctx.state !== "running") return;
    playback = playWeeklyScore(score, ctx);
    if (muted) playback.setMuted(true);
  };

  if (ctx && ctx.state !== "closed") {
    if (ctx.state === "running") begin();
    else {
      onState = () => {
        if (ctx.state === "running") {
          ctx.removeEventListener("statechange", onState!);
          onState = null;
          begin();
        }
      };
      ctx.addEventListener("statechange", onState);
    }
  }

  const handle: WeeklyMusic = {
    stop() {
      if (stopped) return;
      stopped = true;
      if (ctx && onState) ctx.removeEventListener("statechange", onState);
      onState = null;
      playback?.stop();
      playback = null;
      if (active === handle) active = null;
    },
    setMuted(value: boolean) {
      muted = value;
      playback?.setMuted(value);
    },
  };
  active = handle;
  return handle;
}
