// Tiny shared harness so each security suite prints PASS/FAIL lines and exits non-zero on any failure.
export type TestCase = { name: string; run: () => void | Promise<void> };

export async function runSuite(title: string, tests: TestCase[]) {
  let failed = 0;
  for (const test of tests) {
    try {
      await test.run();
      console.log(`PASS ${test.name}`);
    } catch (error) {
      failed += 1;
      console.error(`FAIL ${test.name}\n  ${error instanceof Error ? error.stack || error.message : String(error)}`);
    }
  }
  console.log(`${title}: ${tests.length - failed}/${tests.length} passed`);
  if (failed) process.exit(1);
}
