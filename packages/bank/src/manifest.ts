export const BANK_COMMIT = '70159b7536a2ceb55c478c8c9472da81d3627e59';
export const BANK_BUILT_AT = '2026-11-19T05:26:09.347356+00:00';
export const BANK_MODEL_COUNT = 75;
export const FINGERPRINT_CHALLENGE_IDS = ['query-01', 'query-02', 'query-03'] as const;
export const FINGERPRINT_DEFAULT_CHALLENGE_COUNT = 3;
export const FINGERPRINT_MAX_CHALLENGES = 50;
export const BANK_FILES = {
  bankBytes: 'unified_bank.json',
  detectorBytes: 'shared_detector.bin',
  suiteBytes: 'enrollment-suite.json',
  extensionBytes: 'fingerprint-challenges-extension.json',
} as const;
export const BANK_HASHES = Object.freeze({
  'unified_bank.json': 'a3b92e2857dbb5476ceadf6edc36c933c5acf1226ed081a777bb15947ed7da66',
  'shared_detector.bin': 'a55d4bb275b09b630d9deeeac5a119077869a40dc65132ffff0ab87e58b7c9e9',
  'enrollment-suite.json': 'fb9eabbf1c36048b94ad0507675bbc8f7d34f5b07a450f4d156cf27e4d6d655a',
  'fingerprint-challenges-extension.json': '436fc893a46f5bc96c0f9e47ecd6c9dc7bb53fbfc53da89773367a1837586132',
});
