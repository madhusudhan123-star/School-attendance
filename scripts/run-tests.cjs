const { spawnSync } = require('node:child_process');
const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl) {
  console.error('Set TEST_DATABASE_URL to a dedicated PostgreSQL database ending in _test before running the integration tests.');
  process.exit(1);
}
if (!/(?:^|\/)[^/?]*_test(?:\?|$)/.test(testUrl)) {
  console.error('Refusing to run tests: TEST_DATABASE_URL must name a dedicated database ending in _test.');
  process.exit(1);
}
process.env.DATABASE_URL = testUrl;
const migrate = spawnSync('npx', ['prisma', 'migrate', 'deploy', '--schema', 'server/prisma/schema.prisma'], { stdio: 'inherit', env: process.env, shell: process.platform === 'win32' });
if (migrate.status !== 0) process.exit(migrate.status ?? 1);
const jest = spawnSync('npx', ['jest', '--runInBand'], { stdio: 'inherit', env: process.env, shell: process.platform === 'win32' });
process.exit(jest.status ?? 1);
