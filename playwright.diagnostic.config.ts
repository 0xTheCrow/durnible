import { defineConfig } from '@playwright/test';
import mainConfig, { DIAGNOSTIC_SPECS } from './playwright.config';

type TestIgnore = NonNullable<typeof mainConfig.projects>[number]['testIgnore'];

const withoutDiagnosticSpecs = (testIgnore: TestIgnore): TestIgnore => {
  if (testIgnore === undefined) return undefined;
  const patterns = Array.isArray(testIgnore) ? testIgnore : [testIgnore];
  return patterns.filter((pattern) => pattern !== DIAGNOSTIC_SPECS);
};

export default defineConfig({
  ...mainConfig,
  testDir: './e2e/diagnostic',
  testIgnore: [],
  projects: mainConfig.projects?.map((project) => ({
    ...project,
    testIgnore: withoutDiagnosticSpecs(project.testIgnore),
  })),
});
