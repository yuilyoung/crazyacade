export const SIGNALS = {
  tap: { label: '톡 치기', symbol: '●' },
  circle: { label: '빙글 돌기', symbol: '◎' },
  wave: { label: '손 흔들기', symbol: '〰' },
};

const GREETINGS = {
  'mist-otter': ['tap', 'tap', 'wave'],
  'sprout-snail': ['circle', 'wave', 'circle'],
  'star-ray': ['wave', 'circle', 'tap'],
};

export function createFriendPlay(id) {
  const sequence = GREETINGS[id];
  let phase = 'idle';
  let progress = 0;
  return {
    get phase() { return phase; },
    get progress() { return progress; },
    get clues() { return phase === 'preview' ? [...sequence] : []; },
    get length() { return sequence.length; },
    preview() {
      phase = 'preview';
      progress = 0;
    },
    recall() {
      if (phase !== 'preview' && phase !== 'mistake') return;
      phase = 'recall';
      progress = 0;
    },
    input(cue) {
      if (phase !== 'recall' || !Object.hasOwn(SIGNALS, cue)) return false;
      if (cue !== sequence[progress]) {
        phase = 'mistake';
        return false;
      }
      progress += 1;
      if (progress < sequence.length) return false;
      phase = 'success';
      return true;
    },
  };
}
