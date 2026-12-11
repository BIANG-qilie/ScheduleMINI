import type { WeekFacts } from "@/lib/weekly-report";

export const WEEKLY_MODES = ["ionian", "dorian", "mixolydian", "aeolian"] as const;
export type WeeklyMode = (typeof WEEKLY_MODES)[number];

const STEPS: Record<WeeklyMode, readonly number[]> = {
  ionian: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
};

const ROOTS = [53, 55, 57, 58, 60, 62, 64, 65];
const PROGRESSIONS: readonly (readonly number[])[] = [
  [1, 4, 0, 5],
  [0, 5, 1, 4],
  [0, 3, 4, 0],
  [5, 1, 4, 0],
];

export type WeeklyScore = {
  tempo: number;
  mode: WeeklyMode;
  root: number;
  swing: number;
  melody: number[];
  bass: number[];
  chords: number[][];
};

export function weeklyScoreKey(facts: WeekFacts) {
  const tags = ["call", "game", "work"] as const;
  const tagPart = tags.map((tag) => `${tag}=${facts.sharedByTag[tag] ?? 0}`).join(",");
  const blocks = facts.blocks
    .map((block) =>
      [block.date, block.start, block.end, block.tag, block.minutes, block.title].join(","),
    )
    .join("|");
  return [
    facts.span.id,
    facts.span.start,
    facts.span.end,
    facts.selfMinutes,
    facts.partnerMinutes,
    facts.sharedMinutes,
    facts.totalMinutes,
    tagPart,
    blocks,
  ].join(";");
}

function fnv1a(text: string) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function midiAt(root: number, steps: readonly number[], degree: number) {
  const index = ((degree % 7) + 7) % 7;
  const octave = Math.floor(degree / 7);
  return root + octave * 12 + steps[index];
}

function modeFor(facts: WeekFacts): WeeklyMode {
  const call = facts.sharedByTag.call ?? 0;
  const game = facts.sharedByTag.game ?? 0;
  const work = facts.sharedByTag.work ?? 0;
  const top = Math.max(call, game, work);
  if (top <= 0) return "ionian";
  const winners = [call, game, work].filter((minutes) => minutes === top).length;
  if (winners !== 1) return "ionian";
  if (call === top) return "dorian";
  if (game === top) return "mixolydian";
  return "aeolian";
}

function tempoFor(facts: WeekFacts) {
  const busyness = facts.totalMinutes + facts.sharedMinutes;
  const step = Math.min(7, Math.floor(busyness / 240));
  const nudge = Number(facts.span.id.slice(-2)) % 3;
  return 72 + step * 8 + nudge * 4;
}

function swingFor(facts: WeekFacts) {
  if (facts.totalMinutes <= 0) return 0.08;
  const ratio = facts.sharedMinutes / facts.totalMinutes;
  if (ratio > 0.5) return 0.22;
  if (ratio > 0.2) return 0.14;
  return 0.08;
}

/** 同一份定稿得到同一首。速度看这一周有多满，调式看共同时间里通话、游戏、工作谁占上风。 */
export function composeWeeklyScore(facts: WeekFacts): WeeklyScore {
  const mode = modeFor(facts);
  const steps = STEPS[mode];
  const rand = mulberry32(fnv1a(weeklyScoreKey(facts)));
  const root = ROOTS[Math.floor(rand() * ROOTS.length)];
  const progression = PROGRESSIONS[Math.floor(rand() * PROGRESSIONS.length)];
  const melody: number[] = [];
  let degree = 7;
  for (let i = 0; i < 32; i += 1) {
    const gate = rand();
    const step = Math.floor(rand() * 5) - 2;
    degree = Math.max(3, Math.min(16, degree + step));
    melody.push(gate < 0.14 ? -1 : midiAt(root, steps, degree));
  }
  const bass: number[] = [];
  const chords: number[][] = [];
  for (let bar = 0; bar < 4; bar += 1) {
    const chordDegree = progression[bar];
    chords.push([0, 2, 4].map((offset) => midiAt(root, steps, chordDegree + offset)));
    const walk = [0, 1, 2, 1, 0, 2, 4, 2];
    for (let eighth = 0; eighth < 8; eighth += 1) {
      const choice = rand();
      const offset = choice < 0.8 ? walk[eighth] : walk[eighth] + (choice < 0.9 ? 1 : -1);
      bass.push(midiAt(root - 12, steps, chordDegree + offset));
    }
  }
  return {
    tempo: tempoFor(facts),
    mode,
    root,
    swing: swingFor(facts),
    melody,
    bass,
    chords,
  };
}

export function midiToFreq(midi: number) {
  return 440 * 2 ** ((midi - 69) / 12);
}
