import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { assertSame, json, sealPath, sha256, site, validate, writeJson } from './release-artifact.mjs';

import { approvedSplitFiles, fingerprints, scheduleCases, timingHistory } from './ci-browser-timings.mjs';

export const shards = Array.from({ length: 12 }, (_, i) => i + 1);
export const digest = value => sha256(JSON.stringify(value));
const bindingKeys = ['schema', 'inventory', 'plan', 'build'];
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;

function sorted(cases) {
  assert.ok(Array.isArray(cases) && cases.length > 0, 'Empty browser inventory');
  const ids = new Set();
  for (const test of cases) {
    assert.ok(typeof test.id === 'string' && test.id && !ids.has(test.id), 'Invalid or duplicate browser identity');
    assert.ok(typeof test.project === 'string' && test.project && typeof test.file === 'string' &&
      test.file.startsWith('tests/browser/') && posix.normalize(test.file) === test.file &&
      Array.isArray(test.title) && test.title.length > 0 && test.title.every(title => typeof title === 'string'),
    'Browser identity must name its project, file and title path');
    assert.equal(test.expected, 'passed', 'Only tests expected to pass may enter the inventory');
    ids.add(test.id);
  }
  return [...cases].sort((a, b) => a.id.localeCompare(b.id, 'en'));
}

export function partition(cases, schedule, count = shards.length) {
  const all = sorted(cases);
  const groups = new Map();
  assert.ok(Array.isArray(schedule.splitFiles) && new Set(schedule.splitFiles).size === schedule.splitFiles.length,
    'Invalid split-file policy');
  const split = new Set(schedule.splitFiles);
  assert.deepEqual(Object.keys(schedule.durations).sort(), all.map(test => test.id).sort(), 'Invalid timing inventory');
  for (const test of all) {
    const ms = schedule.durations[test.id];
    assert.ok(Number.isSafeInteger(ms) && ms > 0 && ms <= 60_000, 'Invalid browser weight');
    const key = test.file + (split.has(test.file) ? ':' + test.id : '');
    if (!groups.has(key)) groups.set(key, { key, tests: [], ms: 0 });
    const group = groups.get(key);
    group.tests.push(test);
    group.ms += ms;
  }
  assert.ok(Number.isSafeInteger(count) && count > 0 && groups.size >= count, 'Empty browser partition: too few test groups');
  const units = [...groups.values()].sort((a, b) => b.ms - a.ms || compare(a.key, b.key));
  const partitions = Array.from({ length: count }, () => ({ ms: 0, tests: [] }));
  for (const group of units) {
    const target = partitions.reduce((best, shard) => shard.ms < best.ms ? shard : best);
    target.tests.push(...group.tests);
    target.ms += group.ms;
  }
  return {
    cases: all,
    shardIds: partitions.map(shard => sorted(shard.tests).map(test => test.id)),
    estimatedMs: partitions.map(shard => shard.ms),
  };
}

export function assertSelection(expected, actual) {
  assert.deepEqual(sorted(actual), sorted(expected), 'Playwright selected unexpected tests');
}

export function validateReport(expected, report) {
  assert.equal(report.status, 'passed', 'Playwright did not complete successfully');
  const cases = sorted(expected);
  assertSelection(cases, report.cases);
  assert.ok(Array.isArray(report.results), 'Missing browser results');
  const passed = report.results.map(result => {
    assert.equal(result.expected, 'passed', 'Unexpected browser test expectation');
    assert.equal(result.status, 'passed', 'Browser test did not pass');
    return result.id;
  }).sort((a, b) => a.localeCompare(b, 'en'));
  assert.deepEqual(passed, cases.map(test => test.id), 'Browser results did not pass the expected cases exactly once');
  return passed;
}

export function fileFilters(cases, cwd) {
  return [...new Set(cases.map(test => test.file))].sort(compare).map(file => {
    const literal = resolve(cwd, file).replace(/[.*+?^\x24{}()|[\]\\/\r\n\u2028\u2029]/g,
      char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'));
    // Playwright's /.../ form is case-sensitive and avoids its file:line parser.
    return '/^' + literal + '(?![\\s\\S])/';
  });
}

function playwright(args, report, cwd, env) {
  execFileSync('node_modules/.bin/playwright', [
    'test', ...args,
  ], { cwd, env: { ...env, CI_BROWSER_REPORT: report }, stdio: 'inherit' });
  return json(report);
}

export function discover(report, cwd = process.cwd(), env = process.env, filters = []) {
  const discovery = playwright(['--list', '--reporter=./scripts/ci-browser-reporter.cjs', ...filters], report, cwd, env);
  assert.equal(discovery.status, 'passed', 'Browser discovery failed');
  assert.deepEqual(discovery.results, [], 'Inventory must come from discovery only');
  return discovery.cases;
}

export function shardCases(inventory, shard) {
  assert.ok(shards.includes(shard), 'Unexpected shard number');
  const ids = new Set(inventory.shardIds[shard - 1]);
  return inventory.cases.filter(test => ids.has(test.id));
}

export function shardFilters(cases, directory, cwd, splitFiles) {
  const split = new Set(splitFiles);
  const filters = fileFilters(cases, cwd);
  const selectors = [];
  if (cases.some(test => split.has(test.file))) {
    // Whole files use one selector. Only isolation-reviewed files use full title paths.
    const entries = new Set(cases.map(test => {
      // Playwright's test-list paths are relative to its configured testDir.
      const file = test.file.slice('tests/browser/'.length);
      return split.has(test.file) ? '[' + test.project + '] › ' + file + ' › ' + test.title.join(' › ') : file;
    }));
    const list = join(directory, 'selection.txt');
    writeFileSync(list, [...entries].join('\n') + '\n', { flag: 'wx' });
    selectors.push('--test-list', list);
  }
  return [...selectors, ...filters];
}

export function runShard(cases, directory, cwd, env, splitFiles) {
  const selection = shardFilters(cases, directory, cwd, splitFiles);
  assertSelection(cases, discover(join(directory, 'selection.json'), cwd, env, selection));
  const report = playwright(['--reporter=list,html,./scripts/ci-browser-reporter.cjs', ...selection],
    join(directory, 'browser.json'), cwd, env);
  return validateReport(cases, report);
}

export function browserDurations(passed, report) {
  const entries = Object.fromEntries(report.results.map(result => [result.id, result.durationMs]));
  assertDurations(passed, entries);
  return entries;
}

export function assertDurations(passed, durations) {
  assert.deepEqual(Object.keys(durations ?? {}).sort(), [...passed].sort(), 'Wrong browser duration identities');
  assert.ok(Object.values(durations).every(ms => Number.isSafeInteger(ms) && ms >= 0 && ms <= 120_000),
    'Invalid browser durations');
}

function validateBuild(location, identity) {
  const build = validate(location, identity.actual_checkout);
  const { workflow, runId, runAttempt } = build.provenance;
  assert.equal(workflow, identity.workflow.name, 'Wrong build workflow');
  assert.equal(runId, identity.run.id, 'Wrong build run');
  assert.equal(runAttempt, identity.run.attempt, 'Wrong build attempt');
  return build;
}

function bindingFor(plan) {
  return {
    schema: 3, inventory: digest(plan.inventory.cases), plan: digest(plan), build: plan.build,
  };
}

export async function prepareBuild(identity, directory, env, cwd) {
  const build = validateBuild(site, identity);
  assertSame(build, json(sealPath));
  const discovery = join(directory, 'discovery');
  mkdirSync(discovery, { recursive: true });
  const history = timingHistory(identity, env, cwd);
  const cases = discover(join(discovery, 'inventory-full.json'), cwd, env);
  const schedule = scheduleCases(cases, fingerprints('HEAD', cwd), await history);
  const inventory = partition(cases, schedule);
  const plan = { identity, build: build.checksum, schedule, inventory };
  const artifact = join(directory, 'build');
  cpSync(site, join(artifact, 'site'), { recursive: true, errorOnExist: true, force: false });
  writeJson(join(artifact, 'plan.json'), plan);
  for (const shard of shards) {
    const ids = inventory.shardIds[shard - 1];
    console.log('Browser shard ' + shard + ': ' + ids.length + ' cases, ' +
      inventory.estimatedMs[shard - 1] + ' ms estimated test time');
  }
  return plan;
}

export function readPlan(directory, expectedBuildIdentity, binding, location = join(directory, 'site')) {
  const plan = json(join(directory, 'plan.json'));
  assert.deepEqual(plan.identity, expectedBuildIdentity, 'Build produced by another checkout or run');
  assert.deepEqual(Object.keys(binding).sort(), [...bindingKeys].sort(), 'Invalid build receipt');
  assert.deepEqual(bindingFor(plan), binding, 'Wrong build or browser plan digest');
  const permitted = new Set(approvedSplitFiles(fingerprints()));
  assert.ok(Array.isArray(plan.schedule.splitFiles) && plan.schedule.splitFiles.every(file => permitted.has(file)),
    'Invalid unreviewed browser split');
  assert.deepEqual(partition(plan.inventory.cases, plan.schedule), plan.inventory, 'Invalid browser plan');
  assert.equal(validateBuild(location, expectedBuildIdentity).checksum, binding.build, 'Artifact bytes changed');
  return plan;
}

export function buildBinding(directory, identity) {
  const plan = json(join(directory, 'plan.json'));
  const binding = bindingFor(plan);
  readPlan(directory, identity, binding);
  return binding;
}

export function useBuild(directory, identity, binding, destination = site) {
  const plan = readPlan(directory, identity, binding);
  const source = join(directory, 'site');
  mkdirSync(destination); // Refuse a pre-existing site, even an empty one.
  try {
    try {
      renameSync(source, destination);
    } catch (error) {
      if (error.code !== 'EXDEV') throw error;
      // The Actions container mounts its scratch directory and workspace separately.
      for (const name of readdirSync(source)) {
        cpSync(join(source, name), join(destination, name), { recursive: true, errorOnExist: true, force: false });
      }
      assert.equal(validateBuild(destination, identity).checksum, binding.build, 'Copied browser artifact bytes changed');
    }
  } catch (error) {
    rmSync(destination, { recursive: true, force: true });
    throw error;
  }
  return plan;
}
