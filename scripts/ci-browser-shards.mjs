import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, renameSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { assertSame, json, sealPath, sha256, site, validate, writeJson } from './release-artifact.mjs';

export const shards = [1, 2, 3, 4, 5];
export const digest = value => sha256(JSON.stringify(value));
const bindingKeys = ['schema', 'inventory', 'plan', 'build'];
const weights = json(new URL('./ci-browser-weights.json', import.meta.url)).files;
const fallbackMsPerCase = 60_000; // The configured test timeout per unmeasured case.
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

export function partition(cases) {
  const all = sorted(cases);
  const files = new Map();
  for (const test of all) {
    if (!files.has(test.file)) files.set(test.file, []);
    files.get(test.file).push(test);
  }
  assert.ok(files.size >= shards.length, 'Empty browser partition: too few test files');
  const groups = [...files].map(([file, tests]) => {
    const recorded = weights[file];
    if (!recorded) return { file, tests, ms: tests.length * fallbackMsPerCase };
    assert.ok(Number.isSafeInteger(recorded.ms) && recorded.ms > 0 &&
      Number.isSafeInteger(recorded.cases) && recorded.cases > 0, 'Invalid browser weight: ' + file);
    return { file, tests, ms: recorded.ms + Math.max(0, tests.length - recorded.cases) * fallbackMsPerCase };
  }).sort((a, b) => b.ms - a.ms || compare(a.file, b.file));
  const partitions = shards.map(() => ({ ms: 0, tests: [] }));
  for (const group of groups) {
    // The first minimum is the lowest-numbered shard on a tie.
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

export function runShard(cases, directory, cwd, env) {
  const filters = fileFilters(cases, cwd);
  assertSelection(cases, discover(join(directory, 'selection.json'), cwd, env, filters));
  const report = playwright(['--reporter=list,html,./scripts/ci-browser-reporter.cjs', ...filters],
    join(directory, 'browser.json'), cwd, env);
  return validateReport(cases, report);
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
    schema: 2, inventory: digest(plan.inventory.cases), plan: digest(plan), build: plan.build,
  };
}

export function prepareBuild(identity, directory) {
  const build = validateBuild(site, identity);
  assertSame(build, json(sealPath));
  const discovery = join(directory, 'discovery');
  mkdirSync(discovery, { recursive: true });
  const inventory = partition(discover(join(discovery, 'inventory-full.json')));
  const plan = { identity, build: build.checksum, inventory };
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
  assert.deepEqual(partition(plan.inventory.cases), plan.inventory, 'Invalid browser plan');
  assert.equal(validateBuild(location, expectedBuildIdentity).checksum, binding.build, 'Artifact bytes changed');
  return plan;
}

export function buildBinding(directory, identity) {
  const plan = json(join(directory, 'plan.json'));
  const binding = bindingFor(plan);
  readPlan(directory, identity, binding);
  return binding;
}

export function useBuild(directory, identity, binding) {
  const plan = readPlan(directory, identity, binding);
  mkdirSync(site); // Refuse a pre-existing site, even an empty one.
  renameSync(join(directory, 'site'), site);
  return plan;
}
