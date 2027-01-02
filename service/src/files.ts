/** The model files the page downloads, exactly as tested. The page checks each one and refuses anything else. */
export interface ModelFile { name: string; bytes: number; sha256: string }
/** Finds the lines a question is about. Every level uses it. */
export const RANKER = {
  ranker: { name: 'ranker.onnx', bytes: 23_143_499, sha256: 'e9d8ebf845c413e981c175bfe49a3bfa9b3dcce2a3ba54875ee5df5a58639fbe' },
  rankerWords: { name: 'ranker-words.json', bytes: 711_396, sha256: 'd241a60d5e8f04cc1b2b3e9ef7a4921b27bf526d9f6050ab90f9267a1f9e5c66' },
} as const satisfies Record<string, ModelFile>;
/** The word list that every finding model shares. */
export const WORDS: ModelFile = { name: 'finder-words.json', bytes: 2_132_967, sha256: '9fd55248d51d33976b324fc11592e28071da7d41e0e9401dfb7082e30574b7b1' };

export type Level = 'light' | 'standard' | 'strong';
/** What the person can choose between. Figures are in bench/MEASUREMENTS.md. */
export interface Choice {
  /** As the page calls it. */
  name: string;
  /** The finding model. One over 100 MB is in parts, because the free website takes files up to that size. */
  finder: readonly ModelFile[];
  /** The score from which this model's marks are hidden. */
  sure: number;
  /** It needs a graphics chip that the browser can use. Without one it is far too slow. */
  graphics: boolean;
  /** Seconds for a page of 3,000 characters, on one core of an ordinary computer, or on a graphics chip for the one that needs it. Only for a first guess: the page then measures. */
  seconds: number;
  /** What to tell the person about it. */
  about: string;
}
export const LEVELS: Readonly<Record<Level, Choice>> = {
  light: { name: 'Light', finder: [{ name: 'finder-light.onnx', bytes: 32_604_136, sha256: '1565e8c27548d88624c257beda35ab8d5df65e347155e93f8d674899d1f6bff9' }], sure: 0.6, graphics: false, seconds: 1, about: 'Smallest and quickest.' },
  standard: { name: 'Standard', finder: [{ name: 'finder-standard.onnx', bytes: 32_604_136, sha256: '1565e8c27548d88624c257beda35ab8d5df65e347155e93f8d674899d1f6bff9' }], sure: 0.6, graphics: false, seconds: 2, about: 'Right for most computers.' },
  strong: { name: 'Strong', finder: [{ name: 'finder-strong.onnx', bytes: 32_604_136, sha256: '1565e8c27548d88624c257beda35ab8d5df65e347155e93f8d674899d1f6bff9' }], sure: 0.6, graphics: true, seconds: 1, about: 'Misses the least. For computers with a good graphics chip.' },
};
export const START: Level = 'standard';
export const filesOf = (level: Level): readonly ModelFile[] => [RANKER.ranker, RANKER.rankerWords, WORDS, ...LEVELS[level].finder];
/** Bytes to download for a level. */
export const totalOf = (level: Level): number => filesOf(level).reduce((n, f) => n + f.bytes, 0);
/** Every file the website has to carry. */
export const ALL: readonly ModelFile[] = [...new Map((Object.keys(LEVELS) as Level[]).flatMap(filesOf).map(f => [f.name, f])).values()];
export const TOTAL = totalOf(START);

/** Characters in an ordinary page, for every time given per page. */
export const PAGE = 3000;
/** Slower than this for a page, and waiting is no longer fine. */
export const SLOW = 6;
/** What to offer somebody whose computer reads a page in this many seconds: a lighter level, the app when nothing is lighter, or nothing. Never changed without asking. */
export const lighter = (level: Level, pace: number | undefined): Level | 'app' | undefined =>
  pace === undefined || pace <= SLOW ? undefined : level === 'strong' ? 'standard' : level === 'standard' ? 'light' : 'app';
