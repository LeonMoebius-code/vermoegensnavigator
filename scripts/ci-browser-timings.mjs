import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { json, sha256 } from './release-artifact.mjs';

const seed = json(new URL('./ci-browser-weights.json', import.meta.url));
const split = json(new URL('./ci-browser-split.json', import.meta.url));
const sha = /^[a-f0-9]{40}$/;
const checksum = /^[a-f0-9]{64}$/;
const windowMs = 30 * 24 * 60 * 60 * 1000;
const maxBytes = 512 * 1024;
const defaultMs = 5000;
const validMs = n => Number.isSafeInteger(n) && n >= 0 && n <= 120_000;
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
function median(values) {
  const ordered = [...values].sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  return values.length % 2 ? ordered[mid] : Math.round((ordered[mid - 1] + ordered[mid]) / 2);
}

export function fingerprints(commit = 'HEAD', cwd = process.cwd()) {
  const listing = execFileSync('git', ['ls-tree', '-rz', commit, '--', 'tests', 'playwright.config.ts', 'package-lock.json'],
    { cwd, encoding: 'utf8' });
  const files = {};
  const helpers = {};
  for (const entry of listing.split('\0').filter(Boolean)) {
    const [info, file] = entry.split('\t');
    const blob = info.split(' ')[2];
    if (file.startsWith('tests/browser/') && file.endsWith('.spec.ts')) files[file] = blob;
    else helpers[file] = blob;
  }
  return { files, helpers: sha256(JSON.stringify(helpers)) };
}

export function validTimingData(sample, now) {
  const date = Date.parse(sample?.origin?.date);
  return sample?.schema === 1 && date <= now && now - date <= windowMs &&
    checksum.test(sample.helpers ?? '') && sample.files && sample.durations &&
    Object.keys(sample.durations).length > 0 && Object.keys(sample.durations).length <= 10_000 &&
    Object.values(sample.durations).every(validMs) &&
    Object.values(sample.files).every(value => sha.test(value));
}

export function scheduleCases(cases, current, history, now = Date.now()) {
  const matching = history.filter(sample => validTimingData(sample, now) && sample.helpers === current.helpers);
  const durations = {};
  for (const test of cases) {
    const compatible = sample => current.files[test.file] && sample.files[test.file] === current.files[test.file];
    const prior = matching.filter(compatible).map(sample => sample.durations[test.id]).filter(validMs);
    if (!prior.length && seed.helpers === current.helpers && compatible(seed) && validMs(seed.durations[test.id])) {
      // Checked-in measurements of unchanged sources remain a deterministic starting estimate.
      prior.push(seed.durations[test.id]);
    }
    if (prior.length) durations[test.id] = clamp(median(prior), 20, 60_000);
  }
  // Estimate unknown tests conservatively from comparable observed browser runs.
  const typical = Object.values(durations);
  const fallback = typical.length ? clamp(3 * median(typical), defaultMs, 15_000) : defaultMs;
  for (const test of cases) durations[test.id] ??= fallback;
  return { durations, splitFiles: approvedSplitFiles(current) };
}

export function approvedSplitFiles(current) {
  return current.helpers === seed.helpers ? Object.keys(split).filter(file => current.files[file] === split[file]) : [];
}

export function seedHistory() {
  return seed;
}

function timingName(runId, attempt) {
  return 'gov08-browser-timings-' + runId + '-' + attempt;
}

export function timingFile(identity, binding, durations, sources, now = new Date()) {
  return {
    schema: 1,
    origin: {
      run: Number(identity.run.id), attempt: Number(identity.run.attempt),
      head: identity.feature_head ?? identity.actual_checkout, date: now.toISOString(),
    },
    identity, binding, ...sources, durations,
  };
}

export function acceptsTimingFile(sample, run, repository, sources, now) {
  const identity = sample?.identity;
  return validTimingData(sample, now) && sample.origin.run === run.id &&
    sample.origin.attempt === run.run_attempt && sample.origin.head === run.head_sha &&
    identity?.repository === repository && identity.workflow?.path === run.path &&
    identity.workflow?.job === (run.event === 'pull_request' ? 'integration' : 'prepare') &&
    identity.event?.classification === (run.event === 'pull_request' ? 'regular_pull_request' : 'release_candidate') &&
    identity.run?.id === String(run.id) && identity.run?.attempt === String(run.run_attempt) &&
    (identity.feature_head ?? identity.actual_checkout) === run.head_sha &&
    sha.test(identity.actual_checkout) && sha.test(identity.tree) &&
    sample.binding?.schema === 3 && ['build', 'plan', 'inventory'].every(key => checksum.test(sample.binding[key])) &&
    sample.helpers === sources.helpers && JSON.stringify(sample.files) === JSON.stringify(sources.files) &&
    Date.parse(sample.origin.date) >= Date.parse(run.run_started_at) &&
    Date.parse(sample.origin.date) <= Date.parse(run.updated_at) + 60_000;
}

export function trustedTimingRun(run, path, repository, ancestor) {
  const feature = path === 'ci.yml';
  return run.path === '.github/workflows/' + path && run.status === 'completed' &&
    run.conclusion === 'success' && run.event === (feature ? 'pull_request' : 'workflow_dispatch') &&
    (feature || (run.head_branch === 'main' && run.run_attempt === 1)) &&
    run.head_repository?.full_name === repository && run.repository?.full_name === repository &&
    Number.isSafeInteger(run.id) && run.id > 0 && Number.isSafeInteger(run.run_attempt) && run.run_attempt > 0 &&
    sha.test(run.head_sha) && ancestor(run.head_sha);
}

function decodeArchive(buffer) {
  const directory = mkdtempSync(join(tmpdir(), 'gov08-timing-'));
  try {
    const zip = join(directory, 'timing.zip');
    writeFileSync(zip, buffer);
    const options = { encoding: 'utf8', maxBuffer: maxBytes, timeout: 2000, stdio: ['ignore', 'pipe', 'pipe'] };
    if (execFileSync('unzip', ['-Z1', zip], options).trim() !== 'timings.json') throw Error('Unexpected timing archive');
    return JSON.parse(execFileSync('unzip', ['-p', zip, 'timings.json'], options));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

export async function timingHistory(identity, env, cwd, now = Date.now()) {
  const { repository } = identity;
  if (!env.GOV08_TIMING_TOKEN) return [seed];
  const base = 'https://api.github.com/repos/' + repository;
  const signal = AbortSignal.timeout(6000);
  const get = async (path, binary = false) => {
    const response = await fetch(base + path, {
      headers: { Authorization: 'Bearer ' + env.GOV08_TIMING_TOKEN, Accept: 'application/vnd.github+json' }, signal,
    });
    if (!response.ok) throw Error('Timing source HTTP ' + response.status);
    if (!binary) return response.json();
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value: chunk } = await reader.read();
      if (done) break;
      size += chunk.length;
      if (size > maxBytes) {
        await reader.cancel();
        throw Error('Oversized timing archive');
      }
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  };
  const git = args => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const ancestor = head => {
    try {
      git(['merge-base', '--is-ancestor', head, identity.base ?? identity.actual_checkout]);
      return true;
    } catch { return false; }
  };
  const paths = ['ci.yml', 'release-pages.yml'];
  const candidates = await Promise.allSettled(paths.map(async path => {
    const query = '/actions/workflows/' + path + '/runs?status=success&per_page=20';
    const { workflow_runs: runs } = await get(query);
    return runs.filter(run => now - Date.parse(run.updated_at) <= windowMs &&
      trustedTimingRun(run, path, repository, ancestor)).slice(0, 3);
  }));
  const runs = candidates.flatMap(result => result.status === 'fulfilled' ? result.value : [])
    .sort((a, b) => b.id - a.id).slice(0, 4);
  const samples = await Promise.allSettled(runs.map(async run => {
    const { artifacts, total_count: total } = await get('/actions/runs/' + run.id + '/artifacts?per_page=100');
    if (artifacts.length !== total) return null;
    const matches = artifacts.filter(artifact => artifact.name === timingName(run.id, run.run_attempt));
    if (matches.length !== 1) return null;
    const [artifact] = matches;
    if (artifact.expired || Date.parse(artifact.expires_at) <= now || artifact.workflow_run?.id !== run.id ||
      artifact.workflow_run?.head_sha !== run.head_sha || artifact.size_in_bytes > maxBytes ||
      !Number.isSafeInteger(artifact.id) || !/^sha256:[a-f0-9]{64}$/.test(artifact.digest ?? '')) return null;
    const buffer = await get('/actions/artifacts/' + artifact.id + '/zip', true);
    if (artifact.digest !== 'sha256:' + sha256(buffer)) return null;
    const sample = decodeArchive(buffer);
    return acceptsTimingFile(sample, run, repository, fingerprints(run.head_sha, cwd), now) ? sample : null;
  }));
  const valid = samples.flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : []);
  console.log('Browser timing sources: ' + (valid.map(sample => sample.origin.run + '/' + sample.origin.attempt).join(', ') || 'baseline/fallback'));
  return valid.length ? valid.slice(0, 3) : [seed];
}
