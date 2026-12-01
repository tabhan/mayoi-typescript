import * as path from 'node:path';
import { defineConfig } from '@playwright/test';
import { defineBddConfig } from 'playwright-bdd';

const ROOT = path.resolve(__dirname, '../../../../..');
const fromRoot = (glob: string): string => path.join(ROOT, glob);

const testDir = defineBddConfig({
  outputDir: 'var/bdd',
  features: [
    fromRoot('src/Acme/*/Tests/E2e/Features/**/*.feature'),
    '../../../../../extra/**/*.feature',
  ],
  steps: [
    fromRoot('src/Acme/HarnessBundle/Resources/e2e/support/**/*.ts'),
    fromRoot('src/Acme/*/Tests/E2e/Steps/**/*.ts'),
    fromRoot('lib/odd/**/*.ts'),
    `${ROOT}/never/**/*.ts`,
  ],
});

export default defineConfig({ testDir });
