import fs from 'node:fs';
import path from 'node:path';
import type { FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { PNG } from 'pngjs';

// Writes test-results/visual-summary.json and one review image for each changed screenshot.
// Each review image shows one changed region three times, side by side or stacked:
// baseline, current, and the current image with changed pixels in magenta.

const resultsDir = path.resolve('test-results');
const reviewDir = path.join(resultsDir, 'visual-review');
const summaryPath = path.join(resultsDir, 'visual-summary.json');
const baselineInfoPath = path.resolve('.visual-baseline', 'baseline.json');
const channelTolerance = 24;
const margin = 48;
const maxCropHeight = 900;
const gap = 12;
// Changed rows separated by at least this many unchanged rows form separate regions.
const regionGap = 64;
const maxRegions = 6;

interface Bounds { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

interface ScreenshotEntry {
  readonly test: string;
  readonly project: string;
  readonly previewUrl: string | null;
  readonly snapshot: string;
  readonly status: 'changed' | 'missing-baseline';
  readonly baselineSize: { readonly width: number; readonly height: number } | null;
  readonly currentSize: { readonly width: number; readonly height: number };
  readonly changedPixels: number | null;
  readonly changedPercent: number | null;
  readonly changedBounds: Bounds | null;
  readonly regions: ReadonlyArray<{ readonly bounds: Bounds; readonly reviewImage: string; readonly truncated: boolean }>;
  readonly note: string | null;
  readonly baseline: string | null;
  readonly current: string;
}

interface ErrorEntry {
  readonly test: string;
  readonly project: string;
  readonly previewUrl: string | null;
  readonly status: 'error';
  readonly message: string;
}

function readPng(file: string) {
  return PNG.sync.read(fs.readFileSync(file));
}

function pixel(image: PNG, x: number, y: number) {
  if (x >= image.width || y >= image.height) return null;
  const index = (image.width * y + x) * 4;
  return image.data.subarray(index, index + 4);
}

function compare(before: PNG, after: PNG) {
  const width = Math.max(before.width, after.width);
  const height = Math.max(before.height, after.height);
  const changed = new Uint8Array(width * height);
  let count = 0;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = pixel(before, x, y);
      const b = pixel(after, x, y);
      const differs = !a || !b || [0, 1, 2, 3].some(channel => Math.abs(a[channel]! - b[channel]!) > channelTolerance);
      if (!differs) continue;
      changed[y * width + x] = 1;
      count++;
      minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    }
  }
  const bounds = count ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 } : null;
  return { width, height, changed, count, bounds };
}

// Splits the changed pixels into vertical regions, so that separate changes get separate review images.
function regionsOf(result: ReturnType<typeof compare>) {
  const regions: Bounds[] = [];
  let current: { minX: number; maxX: number; top: number; bottom: number } | null = null;
  for (let y = 0; y < result.height; y++) {
    let minX = -1, maxX = -1;
    for (let x = 0; x < result.width; x++) {
      if (!result.changed[y * result.width + x]) continue;
      if (minX < 0) minX = x;
      maxX = x;
    }
    if (minX < 0) continue;
    if (current && y - current.bottom <= regionGap) {
      current.minX = Math.min(current.minX, minX); current.maxX = Math.max(current.maxX, maxX); current.bottom = y;
    } else {
      if (current) regions.push({ x: current.minX, y: current.top, width: current.maxX - current.minX + 1, height: current.bottom - current.top + 1 });
      current = { minX, maxX, top: y, bottom: y };
    }
  }
  if (current) regions.push({ x: current.minX, y: current.top, width: current.maxX - current.minX + 1, height: current.bottom - current.top + 1 });
  return regions;
}

// Copies a region of `source` into `target` at (left, top). Pixels outside `source` stay grey.
function blit(target: PNG, source: PNG, crop: Bounds, left: number, top: number, mark?: { changed: Uint8Array; width: number }) {
  for (let y = 0; y < crop.height; y++) {
    for (let x = 0; x < crop.width; x++) {
      const sx = crop.x + x, sy = crop.y + y;
      const from = pixel(source, sx, sy);
      const to = (target.width * (top + y) + left + x) * 4;
      if (mark && mark.changed[sy * mark.width + sx]) {
        target.data.set([255, 0, 255, 255], to);
      } else if (from) {
        target.data.set(mark ? [from[0]!, from[1]!, from[2]!, 90] : from, to);
      } else {
        target.data.set([200, 200, 200, 255], to);
      }
    }
  }
}

function reviewImage(before: PNG, after: PNG, result: ReturnType<typeof compare>, bounds: Bounds, file: string) {
  const x = Math.max(0, bounds.x - margin);
  const y = Math.max(0, bounds.y - margin);
  const width = Math.min(result.width, bounds.x + bounds.width + margin) - x;
  const fullHeight = Math.min(result.height, bounds.y + bounds.height + margin) - y;
  const height = Math.min(fullHeight, maxCropHeight);
  const crop = { x, y, width, height };
  const sideBySide = width * 3 + gap * 2 <= 2400;
  const image = new PNG({
    width: sideBySide ? width * 3 + gap * 2 : width,
    height: sideBySide ? height : height * 3 + gap * 2,
  });
  image.data.fill(255);
  const left = (panel: number) => sideBySide ? panel * (width + gap) : 0;
  const top = (panel: number) => sideBySide ? 0 : panel * (height + gap);
  blit(image, before, crop, left(0), top(0));
  blit(image, after, crop, left(1), top(1));
  blit(image, after, crop, left(2), top(2), { changed: result.changed, width: result.width });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, PNG.sync.write(image));
  return { truncated: height < fullHeight };
}

const relative = (file: string) => path.relative(process.cwd(), file);

class VisualSummaryReporter implements Reporter {
  private passed = 0;
  private skipped = 0;
  private readonly entries: Array<ScreenshotEntry | ErrorEntry> = [];

  onBegin() {
    fs.rmSync(reviewDir, { recursive: true, force: true });
  }

  onTestEnd(test: TestCase, result: TestResult) {
    if (result.status === 'skipped') { this.skipped++; return; }
    if (result.status === 'passed') { this.passed++; return; }
    const project = test.parent.project()?.name ?? '';
    const annotations = [...test.annotations, ...(result.annotations ?? [])];
    const previewUrl = annotations.find(item => item.type === 'preview-url')?.description ?? null;
    const name = test.titlePath().slice(-1)[0]!;
    const shots = new Map<string, { expected?: string; actual?: string }>();
    for (const attachment of result.attachments) {
      const match = /^(.*)-(expected|actual)\.png$/.exec(attachment.name);
      if (!match || !attachment.path) continue;
      const shot = shots.get(match[1]!) ?? {};
      shot[match[2] as 'expected' | 'actual'] = attachment.path;
      shots.set(match[1]!, shot);
    }
    if (!shots.size) {
      this.entries.push({ test: name, project, previewUrl, status: 'error', message: (result.error?.message ?? 'Unknown error').split('\n')[0]! });
      return;
    }
    for (const [snapshot, shot] of shots) {
      if (!shot.actual) continue;
      const after = readPng(shot.actual);
      const currentSize = { width: after.width, height: after.height };
      if (!shot.expected || !fs.existsSync(shot.expected)) {
        this.entries.push({
          test: name, project, previewUrl, snapshot, status: 'missing-baseline', baselineSize: null, currentSize,
          changedPixels: null, changedPercent: null, changedBounds: null, regions: [],
          note: 'No baseline screenshot. Run npm run test:visual:baseline -- <ref>.',
          baseline: null, current: relative(shot.actual),
        });
        continue;
      }
      const before = readPng(shot.expected);
      const result = compare(before, after);
      const found = regionsOf(result);
      const regions = found.slice(0, maxRegions).map((bounds, index) => {
        const file = path.join(reviewDir, project, `${snapshot}--region-${index + 1}.png`);
        const { truncated } = reviewImage(before, after, result, bounds, file);
        return { bounds, reviewImage: relative(file), truncated };
      });
      const heightChanged = before.height !== after.height;
      const notes = [
        heightChanged ? `Page height changed from ${before.height} to ${after.height} px; content below y=${result.bounds?.y ?? 0} may be shifted, not changed.` : null,
        regions.some(region => region.truncated) ? `A truncated region image shows only the first ${maxCropHeight} px of its region.` : null,
        found.length > maxRegions ? `${found.length} regions changed; review images cover the first ${maxRegions}.` : null,
        result.count === 0 ? 'No pixel exceeds the summary tolerance; the change is below the visible threshold.' : null,
      ].filter(Boolean);
      this.entries.push({
        test: name, project, previewUrl, snapshot, status: 'changed',
        baselineSize: { width: before.width, height: before.height }, currentSize,
        changedPixels: result.count,
        changedPercent: Number((result.count / (result.width * result.height) * 100).toFixed(3)),
        changedBounds: result.bounds,
        regions,
        note: notes.length ? notes.join(' ') : null,
        baseline: relative(shot.expected), current: relative(shot.actual),
      });
    }
  }

  onEnd(result: FullResult) {
    const baseline = fs.existsSync(baselineInfoPath) ? JSON.parse(fs.readFileSync(baselineInfoPath, 'utf8')) : null;
    const summary = {
      status: result.status,
      baseline,
      passed: this.passed,
      skipped: this.skipped,
      failed: this.entries.length,
      reviewImageLayout: 'Each region review image shows the baseline, the current screenshot, and the changed pixels in magenta, side by side or stacked.',
      results: this.entries,
    };
    fs.mkdirSync(resultsDir, { recursive: true });
    fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2) + '\n');
    console.log(`\nVisual summary: ${relative(summaryPath)} (${this.passed} passed, ${this.entries.length} to review, ${this.skipped} skipped)`);
    if (!baseline && !process.env.VISUAL_BASELINE_RUN) console.log('No baseline record. Run npm run test:visual:baseline -- <ref>.');
    for (const entry of this.entries) {
      console.log(entry.status === 'error'
        ? `  error    ${entry.project} ${entry.test}: ${entry.message}`
        : `  ${entry.status.padEnd(8)} ${entry.project} ${entry.snapshot} ${entry.changedPercent ?? '-'}% ${entry.regions.length} region(s) ${entry.regions[0]?.reviewImage ?? entry.current}`);
    }
  }

  printsToStdio() {
    return false;
  }
}

export default VisualSummaryReporter;
