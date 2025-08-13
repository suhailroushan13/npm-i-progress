#!/usr/bin/env node
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import cliProgress from 'cli-progress';

/**
 * npm-i-progress
 * Shows real-ish progress by parsing npm --verbose output.
 * It tracks discovered packages (total) and extracted packages (done).
 * Pass-through any extra args to npm (e.g., --legacy-peer-deps, package names).
 *
 * Usage:
 *   npm-i-progress
 *   npi
 *   npm-i-progress --legacy-peer-deps
 */

const userArgs = process.argv.slice(2); // pass-through flags/packages

const bar = new cliProgress.SingleBar(
  { format: 'Downloading |{bar}| {percentage}%  {value}/{total} pkgs', hideCursor: true },
  cliProgress.Presets.shades_classic
);

let total = 0;
let done = 0;
let started = false;

// broader matches: try to catch resolution/fetch early, extraction later
const reFetchish = /\b(fetch|resolveWithNewModule|manifest|sill resolve|sill fetch|silly fetch|http fetch)\b/i;
const reExtractish = /\b(extract|tarball done|postinstall)\b/i;

// spawn npm with verbose so we can parse events
const npmArgs = ['install', '--verbose', ...userArgs];
const npm = spawn('npm', npmArgs, {
  shell: true,
  env: { ...process.env, npm_config_progress: 'true', npm_config_loglevel: 'verbose' }
});

const rlOut = readline.createInterface({ input: npm.stdout });
const rlErr = readline.createInterface({ input: npm.stderr });

const seenFetchKeys = new Set();
const seenDoneKeys = new Set();

const keyFromLine = (line) => {
  // Try to capture @scope/name@version or name@version
  const m = line.match(/(@?[\w.-]+\/?[\w.-]*@[\d]+\.[\d]+\.[\w.-]+)/);
  return m ? m[1] : line.trim();
};

function maybeStartBar() {
  if (!started && total > 0) {
    bar.start(Math.max(total, 1), done);
    started = true;
  }
}

function updateBar() {
  if (!started) {
    maybeStartBar();
  } else {
    bar.setTotal(Math.max(total, 1));
    bar.update(Math.min(done, total));
  }
}

function handleLine(line) {
  const l = line.toString();

  // about to fetch/resolve something
  if (reFetchish.test(l)) {
    const k = keyFromLine(l);
    if (!seenFetchKeys.has(k)) {
      seenFetchKeys.add(k);
      total += 1;
      updateBar();
    }
  }

  // finished extracting/installing something
  if (reExtractish.test(l)) {
    const k = keyFromLine(l);
    if (!seenDoneKeys.has(k)) {
      seenDoneKeys.add(k);
      done += 1;
      updateBar();
    }
  }

  // print warnings/errors without resetting the bar
  if (/^\s*(npm\s+warn|npm\s+err)/i.test(l)) {
    process.stdout.write(l + '\n');
  }
}

rlOut.on('line', handleLine);
rlErr.on('line', handleLine);

npm.on('close', (code) => {
  if (started) {
    bar.setTotal(Math.max(total, 1));
    bar.update(Math.max(done, total));
    bar.stop();
  }
  console.log(code === 0 ? '✅ Installation complete' : `❌ npm exited with code ${code}`);
  process.exit(code);
});
