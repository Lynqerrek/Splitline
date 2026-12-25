export type DrillMode = 'off' | 'math' | 'stroop' | 'recall';

export interface DrillPrompt {
  id: number;
  kind: Exclude<DrillMode, 'off'>;
  text: string;
  subLabel: string;
  leftLabel: string;
  rightLabel: string;
  /** Which answer is correct: 'left' (No / Different) or 'right' (Yes / Same) */
  expected: 'left' | 'right';
  /** Optional text color strictly for Stroop ink-conflict training */
  inkColor?: string;
  shownAt: number;
  /** Recall first-item warm-up does not count as wrong/right */
  isBaseline?: boolean;
}

export interface DrillStats {
  answered: number;
  correct: number;
  streak: number;
  totalReactionMs: number;
  lastResult: 'correct' | 'wrong' | null;
}

export const INITIAL_DRILL_STATS: DrillStats = {
  answered: 0,
  correct: 0,
  streak: 0,
  totalReactionMs: 0,
  lastResult: null,
};

const STROOP_COLORS = [
  { name: 'RED', hex: '#DC2626' },
  { name: 'BLUE', hex: '#2563EB' },
  { name: 'GREEN', hex: '#16A34A' },
  { name: 'AMBER', hex: '#D97706' },
];

const RECALL_SYMBOLS = ['2', '4', '6', '7', '9', '▲', '■', '◆'];

function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function createNextPrompt(
  mode: Exclude<DrillMode, 'off'>,
  id: number,
  streak: number,
  previousSymbol: string | null,
): { prompt: DrillPrompt; nextSymbol: string | null } {
  const now = performance.now();

  if (mode === 'math') {
    const level = Math.min(3, Math.floor(streak / 4));
    let a = 0;
    let b = 0;
    let op: '+' | '-' | '×' = '+';
    let trueAnswer = 0;

    if (level === 0) {
      a = randInt(4, 15);
      b = randInt(3, 12);
      op = Math.random() < 0.5 ? '+' : '-';
      if (op === '-' && b > a) [a, b] = [b, a];
      trueAnswer = op === '+' ? a + b : a - b;
    } else if (level === 1) {
      if (Math.random() < 0.35) {
        a = randInt(3, 9);
        b = randInt(3, 9);
        op = '×';
        trueAnswer = a * b;
      } else {
        a = randInt(12, 34);
        b = randInt(6, 19);
        op = Math.random() < 0.5 ? '+' : '-';
        if (op === '-' && b > a) [a, b] = [b, a];
        trueAnswer = op === '+' ? a + b : a - b;
      }
    } else {
      if (Math.random() < 0.45) {
        a = randInt(4, 12);
        b = randInt(3, 9);
        op = '×';
        trueAnswer = a * b;
      } else {
        a = randInt(19, 58);
        b = randInt(12, 37);
        op = Math.random() < 0.5 ? '+' : '-';
        if (op === '-' && b > a) [a, b] = [b, a];
        trueAnswer = op === '+' ? a + b : a - b;
      }
    }

    const isTrue = Math.random() < 0.5;
    let shown = trueAnswer;
    if (!isTrue) {
      const offsets = [-3, -2, -1, 1, 2, 3, 10, -10];
      let delta = pick(offsets);
      if (trueAnswer + delta < 0) delta = Math.abs(delta);
      shown = trueAnswer + delta;
    }

    return {
      prompt: {
        id,
        kind: 'math',
        text: `${a} ${op} ${b} = ${shown}`,
        subLabel: 'True?',
        leftLabel: 'No',
        rightLabel: 'Yes',
        expected: isTrue ? 'right' : 'left',
        shownAt: now,
      },
      nextSymbol: null,
    };
  }

  if (mode === 'stroop') {
    const wordColor = pick(STROOP_COLORS);
    const isMatch = Math.random() < 0.45;
    const inkColor = isMatch
      ? wordColor
      : pick(STROOP_COLORS.filter((c) => c.name !== wordColor.name));

    return {
      prompt: {
        id,
        kind: 'stroop',
        text: wordColor.name,
        subLabel: 'Ink matches word?',
        leftLabel: 'No',
        rightLabel: 'Yes',
        expected: isMatch ? 'right' : 'left',
        inkColor: inkColor.hex,
        shownAt: now,
      },
      nextSymbol: null,
    };
  }

  // Recall (1-Back working memory updating)
  if (!previousSymbol) {
    const first = pick(RECALL_SYMBOLS);
    return {
      prompt: {
        id,
        kind: 'recall',
        text: first,
        subLabel: 'Remember this symbol',
        leftLabel: 'Next',
        rightLabel: 'Next',
        expected: 'right',
        shownAt: now,
        isBaseline: true,
      },
      nextSymbol: first,
    };
  }

  const isSame = Math.random() < 0.45;
  const symbol = isSame
    ? previousSymbol
    : pick(RECALL_SYMBOLS.filter((s) => s !== previousSymbol));

  return {
    prompt: {
      id,
      kind: 'recall',
      text: symbol,
      subLabel: 'Same as previous?',
      leftLabel: 'Diff',
      rightLabel: 'Same',
      expected: isSame ? 'right' : 'left',
      shownAt: now,
    },
    nextSymbol: symbol,
  };
}
