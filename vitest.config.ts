import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
    env: {
      // A separate MongoDB database; its name must end in _test (the tests refuse to wipe anything else).
      MONGODB_URI: process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017',
      MONGODB_DB: process.env.TEST_MONGODB_DB || 'ezentix_test',
      UPLOAD_DIR: './var/test-uploads',
      RATE_LIMIT_PER_MINUTE: '100000',
    },
  },
});
