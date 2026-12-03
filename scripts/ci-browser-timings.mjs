import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { json, sha256 } from './release-artifact.mjs';
import { acceptsArchivedTiming, checkedHistoricalPlan, historicalArtifact, historyApi, loadHistoricalGate, readHistoricalJson } from './historical-ci-gate.mjs';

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

export function acceptsTimingFile(sample, run, repository, sources, now, plan) {
  try {
    const { identity, binding, ids } = checkedHistoricalPlan(plan, run, repository);
    return validTimingData(sample, now) && sample.origin.run === run.id &&
      sample.origin.attempt === run.run_attempt && sample.origin.head === run.head_sha &&
      isDeepStrictEqual(sample.identity, identity) && isDeepStrictEqual(sample.binding, binding) &&
      isDeepStrictEqual(Object.keys(sample.durations).sort(), ids.sort()) &&
      sample.helpers === sources.helpers && isDeepStrictEqual(sample.files, sources.files) &&
      Date.parse(sample.origin.date) >= Date.parse(run.run_started_at) &&
      Date.parse(sample.origin.date) <= Date.parse(run.updated_at) + 60_000;
  } catch {
    return false;
  }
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

export async function timingHistory(identity, env, cwd, now = Date.now()) {
  const { repository } = identity;
  if (!env.GOV08_TIMING_TOKEN) return [seed];
  const get = historyApi(repository, env.GOV08_TIMING_TOKEN, AbortSignal.timeout(6000));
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
    const archive = await loadHistoricalGate(get, run, repository, artifacts, true);
    if (!archive) return null;
    const timing = historicalArtifact(artifacts, run, timingName(run.id, run.run_attempt), maxBytes);
    const sample = await readHistoricalJson(get, timing, 'timings.json');
    if (!acceptsArchivedTiming(archive, sample)) return null;
    const { plan } = archive;
    // The feature-head SHA is not necessarily the synthetic checkout SHA used for testing.
    const { actual_checkout: checkout, tree } = plan.identity;
    let fingerprintCommit = checkout;
    try {
      git(['cat-file', '-e', checkout + '^{tree}']);
    } catch {
      if (git(['rev-parse', run.head_sha + '^{tree}']) !== tree) return null;
      fingerprintCommit = run.head_sha;
    }
    return acceptsTimingFile(sample, run, repository, fingerprints(fingerprintCommit, cwd), now, plan) ? sample : null;
  }));
  const valid = samples.flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : []);
  console.log('Browser timing sources: ' + (valid.map(sample => sample.origin.run + '/' + sample.origin.attempt).join(', ') || 'baseline/fallback'));
  return valid.length ? valid.slice(0, 3) : [seed];
}
