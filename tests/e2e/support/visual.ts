import fs from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { E2E_ROOT } from './world.ts';

const BASELINE_DIR = path.join(E2E_ROOT, 'screenshots', 'baseline');
const ACTUAL_DIR = path.join(E2E_ROOT, 'screenshots', 'actual');
const DIFF_DIR = path.join(E2E_ROOT, 'screenshots', 'diff');

export async function assertMatchesBaselineScreenshot(
  page: Page,
  name: string,
  maxDiffRatio = 0.005,
): Promise<void> {
  // Let layout and ECharts canvas settle deterministically
  await page.waitForTimeout(250);

  fs.mkdirSync(BASELINE_DIR, { recursive: true });
  const baselinePath = path.join(BASELINE_DIR, `${name}.png`);
  const actualBuf = await page.screenshot({ fullPage: true, animations: 'disabled' });

  const updateMode = process.env.UPDATE_SNAPSHOTS === '1';
  if (updateMode || !fs.existsSync(baselinePath)) {
    fs.writeFileSync(baselinePath, actualBuf);
    return;
  }

  const baselineImg = PNG.sync.read(fs.readFileSync(baselinePath));
  const actualImg = PNG.sync.read(actualBuf);

  if (baselineImg.width !== actualImg.width || baselineImg.height !== actualImg.height) {
    fs.mkdirSync(ACTUAL_DIR, { recursive: true });
    const actualPath = path.join(ACTUAL_DIR, `${name}.png`);
    fs.writeFileSync(actualPath, actualBuf);
    throw new Error(
      `Screenshot dimension mismatch for "${name}": baseline ${baselineImg.width}x${baselineImg.height} vs actual ${actualImg.width}x${actualImg.height}. Saved actual to ${actualPath}`,
    );
  }

  const diffImg = new PNG({ width: baselineImg.width, height: baselineImg.height });
  const numDiffPixels = pixelmatch(
    baselineImg.data,
    actualImg.data,
    diffImg.data,
    baselineImg.width,
    baselineImg.height,
    { threshold: 0.15 },
  );

  const totalPixels = baselineImg.width * baselineImg.height;
  const diffRatio = numDiffPixels / totalPixels;

  if (diffRatio > maxDiffRatio) {
    fs.mkdirSync(ACTUAL_DIR, { recursive: true });
    fs.mkdirSync(DIFF_DIR, { recursive: true });
    const actualPath = path.join(ACTUAL_DIR, `${name}.png`);
    const diffPath = path.join(DIFF_DIR, `${name}.png`);
    fs.writeFileSync(actualPath, actualBuf);
    fs.writeFileSync(diffPath, PNG.sync.write(diffImg));
    throw new Error(
      `Visual regression detected for "${name}": ${(diffRatio * 100).toFixed(3)}% pixels differ (${numDiffPixels}/${totalPixels}, max ${(maxDiffRatio * 100).toFixed(2)}%).\nActual: ${actualPath}\nDiff:   ${diffPath}`,
    );
  }
}
