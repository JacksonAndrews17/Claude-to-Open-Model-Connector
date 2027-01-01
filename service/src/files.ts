/** The model files the page downloads, exactly as tested. The page checks each one and refuses anything else. */
export interface ModelFile { name: string; bytes: number; sha256: string }
export const MODELS = {
  ranker: { name: 'ranker.onnx', bytes: 23_143_499, sha256: 'e9d8ebf845c413e981c175bfe49a3bfa9b3dcce2a3ba54875ee5df5a58639fbe' },
  rankerWords: { name: 'ranker-words.json', bytes: 711_396, sha256: 'd241a60d5e8f04cc1b2b3e9ef7a4921b27bf526d9f6050ab90f9267a1f9e5c66' },
  details: { name: 'details.onnx', bytes: 83_652_716, sha256: '74ddd69e2a244f104de23b04a1629cbb77169217e028b6a4dbca88517508fb6d' },
  detailsWords: { name: 'details-words.json', bytes: 3_583_593, sha256: '84b3a9b18f04a0ccd03b72d9f871b7e0bec40fd7021ef50bc30a7c3693c11205' },
} as const satisfies Record<string, ModelFile>;
export const TOTAL = Object.values(MODELS).reduce((n, f) => n + f.bytes, 0);
