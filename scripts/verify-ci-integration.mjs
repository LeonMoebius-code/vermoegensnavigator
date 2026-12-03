import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertDurations, browserDurations, buildBinding, prepareBuild, readPlan, runShard, shardCases, shards, useBuild, validateReport } from './ci-browser-shards.mjs';
import { json, sealPath, site, validate, writeJson } from './release-artifact.mjs';
import { historicalGateArchive } from './historical-ci-gate.mjs';
import { fingerprints, timingFile } from './ci-browser-timings.mjs';
import { recordReleaseEvidence } from './verify-release-artifact.mjs';
import { inspectCheckout, verifyIdentity } from './verify-ci-checkout-identity.mjs';

const common = {
  checkout: 'Repository auschecken',
  identity: 'Checkout-Identität verpflichtend prüfen',
  node: 'Node.js einrichten',
  dependencies: 'Abhängigkeiten installieren',
};
const receiptName = 'Pflichtschritte und Identität bestätigen';
export const requiredSteps = {
  build: {
    ...common,
    evidence: 'Checkout-Identitätsnachweis bereitstellen',
    build: 'Kanonischen Pages-Build erstellen',
    r1: 'R1-Artefaktvalidierung',
    r1_tests: 'R1-Operationalregressionen',
    inventory: 'Browserinventar und Build für Shards vorbereiten',
    upload: 'Geprüften Build und Browserplan bereitstellen',
  },
  core: {
    ...common,
    ci_regressions: 'CI-Sicherheitsregressionen',
    verify_core: 'Vollständige Fachtests und Typecheck',
    diff: 'Diff auf Whitespace-Fehler prüfen',
  },
  browser: {
    ...common,
    download: 'Build dieses Versuchs laden',
    build_check: 'Build und Browserplan prüfen',
    chromium: 'Playwright Chromium vorbereiten',
    browser: 'Browser-Shard ausführen',
    build_after: 'Buildbytes nach Browserprüfung bestätigen',
  },
  integration: {
    checkout: common.checkout,
    identity: common.identity,
    needs: 'Erfolgreiche Pflichtjobs voraussetzen',
    download: 'Build dieses Versuchs laden',
    shard_download: 'Browsernachweise dieses Versuchs laden',
  },
};
const pipelineName = 'Prüfpipeline / ';
const shardUpload = 'Browsernachweis bereitstellen';
const jobName = {
  build: 'Build, Browserinventar und R1',
  core: 'Fachtests und Typecheck',
  browser: shard => 'Browser-Shard ' + shard,
};

export function assertSteps(role, steps) {
  return Object.fromEntries(Object.keys(requiredSteps[role]).map(id => {
    const { outcome, conclusion } = steps[id] ?? {};
    assert.equal(outcome, 'success', 'Mandatory step did not succeed: ' + id);
    assert.equal(conclusion, 'success', 'Mandatory step conclusion is not success: ' + id);
    return [id, { outcome, conclusion }];
  }));
}

function jobIdentity(identity, role) {
  return { ...identity, workflow: { ...identity.workflow, job: role } };
}

function assertReceipt(receipt, identity, role) {
  assert.equal(receipt?.schema, 1, 'Missing or invalid job receipt: ' + role);
  assert.deepEqual(receipt.identity, jobIdentity(identity, role), 'Wrong job checkout, role or run/attempt: ' + role);
  assert.deepEqual(receipt.steps, assertSteps(role, receipt.steps), 'Unexpected mandatory step set: ' + role);
}

export function coreCommands(verify) {
  const commands = verify.split(' && ').map(command => {
    const match = /^npm run ([a-z0-9:-]+)$/.exec(command);
    assert.ok(match, 'Unexpected command in canonical npm verify');
    return match[1];
  });
  assert.deepEqual(commands.slice(-2), ['build', 'test:browser'], 'Canonical verify must finish with the build and browser suite');
  const core = commands.slice(0, -2);
  assert.ok(core.length && core.includes('typecheck') && !core.includes('build') && !core.includes('test:browser'),
    'Invalid canonical core gate');
  return core;
}

export function assertNeeds(needs) {
  assert.equal(needs.checks?.result, 'success', 'Mandatory job did not succeed: checks');
}

export function assertJobResults(jobs, identity) {
  const expected = [
    ['build', pipelineName + jobName.build], ['core', pipelineName + jobName.core],
    ...shards.map(shard => ['browser', pipelineName + jobName.browser(shard)]),
  ];
  assert.ok(Array.isArray(jobs), 'Missing Actions job data');
  assert.equal(jobs.filter(job => job.name.startsWith(pipelineName + 'Browser-Shard ')).length,
    shards.length, 'Wrong number of Actions browser jobs');
  const ids = new Set();
  for (const [role, name] of expected) {
    const matching = jobs.filter(job => job.name === name);
    assert.equal(matching.length, 1, 'Missing or duplicate Actions job: ' + name);
    const [job] = matching;
    assert.ok(Number.isSafeInteger(job.id) && job.id > 0 && !ids.has(job.id), 'Missing or duplicate Actions job ID');
    ids.add(job.id);
    assert.equal(String(job.run_id), identity.run.id, 'Actions job from another run');
    assert.equal(String(job.run_attempt), identity.run.attempt, 'Actions job from another attempt');
    assert.equal(job.workflow_name, identity.workflow.name, 'Actions job from another workflow');
    // Actions REST describes the PR head; the receipt separately proves the actual synthetic merge.
    assert.equal(job.head_sha, identity.feature_head ?? identity.actual_checkout, 'Actions job from another source head');
    assert.equal(job.status, 'completed', 'Actions job did not finish: ' + name);
    assert.equal(job.conclusion, 'success', 'Actions job did not succeed: ' + name);
    const steps = [...Object.values(requiredSteps[role]), receiptName];
    if (role === 'browser') steps.push(shardUpload);
    for (const step of steps) {
      const matches = job.steps?.filter(item => item.name === step) ?? [];
      assert.equal(matches.length, 1, 'Missing or duplicate Actions step: ' + name + ' / ' + step);
      assert.equal(matches[0].status, 'completed', 'Actions step did not finish: ' + step);
      assert.equal(matches[0].conclusion, 'success', 'Actions step did not succeed: ' + step);
    }
  }
}

export function assertShardReceipts(receipts, identity, binding, inventory) {
  assert.equal(receipts.length, shards.length, 'Wrong number of browser receipts');
  const seen = new Set();
  for (const receipt of receipts) {
    assertReceipt(receipt, identity, 'browser');
    assert.ok(shards.includes(receipt.shard) && !seen.has(receipt.shard), 'Unexpected or duplicate browser shard');
    seen.add(receipt.shard);
    assert.equal(receipt.total, shards.length, 'Wrong browser shard total');
    assert.deepEqual(receipt.binding, binding, 'Browser receipt from another build or plan');
    assert.deepEqual(receipt.passed, inventory.shardIds[receipt.shard - 1], 'Missing, duplicate or foreign browser result');
    assertDurations(receipt.passed, receipt.durations);
  }
  return inventory.shardIds.map(ids => ids.length);
}

export function assertCurrentRefs(identity, refs) {
  for (const [ref, expected] of [
    ['refs/heads/main', identity.base],
    ['refs/pull/' + identity.pr_number + '/head', identity.feature_head],
    ['refs/pull/' + identity.pr_number + '/merge', identity.actual_checkout],
  ]) {
    assert.equal(refs[ref], expected, 'Integration identity changed or missing: ' + ref);
  }
}

function checkCurrentRefs(identity, cwd) {
  const classification = identity.event.classification;
  if (classification === 'release_candidate') return; // A later merge cannot change a dispatched release candidate.
  const expected = classification === 'release_probe' ? [identity.event.ref] : [
    'refs/heads/main', 'refs/pull/' + identity.pr_number + '/head', 'refs/pull/' + identity.pr_number + '/merge',
  ];
  const lines = execFileSync('git', ['ls-remote', '--refs', 'origin', ...expected], {
    cwd, encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'],
  }).trim().split('\n');
  const refs = {};
  for (const line of lines) {
    const [sha, ref] = line.split(/\s+/);
    assert.match(sha, /^[0-9a-f]{40}$/, 'Invalid remote SHA');
    assert.ok(ref && !Object.hasOwn(refs, ref), 'Missing or duplicate remote ref');
    refs[ref] = sha;
  }
  if (classification === 'release_probe') {
    assert.equal(refs[identity.event.ref], identity.actual_checkout, 'Release probe source advanced or disappeared');
  } else assertCurrentRefs(identity, refs);
}

const gateRole = { regular_pull_request: 'integration', release_candidate: 'prepare', release_probe: 'probe' };

export function currentIdentity(env, cwd) {
  const identity = verifyIdentity(env, json(env.GITHUB_EVENT_PATH), inspectCheckout(cwd));
  const gate = gateRole[identity.event.classification];
  assert.ok(gate && [gate, 'build', 'core', 'browser'].includes(env.GITHUB_JOB), 'Unexpected full gate context');
  return identity;
}

function assertBuildReceipt(receipt, identity) {
  assertReceipt(receipt, identity, 'build');
  return receipt.binding;
}

async function actionsData(identity, env, path, key) {
  const url = 'https://api.github.com/repos/' + identity.repository + '/actions/runs/' +
    identity.run.id + '/' + path + '?per_page=100';
  const response = await fetch(url, {
    headers: { Authorization: 'Bearer ' + env.GOV05_ACTIONS_TOKEN, Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(30_000),
  });
  assert.ok(response.ok, 'Could not read current Actions data: HTTP ' + response.status);
  const data = await response.json();
  assert.equal(data[key].length, data.total_count, 'Incomplete Actions ' + key + ' data');
  return data[key];
}

export function assertArtifactProvenance(artifacts, identity) {
  const suffix = identity.run.id + '-' + identity.run.attempt;
  const names = ['gov05-build-' + suffix, ...shards.map(shard => 'gov05-shard-' + suffix + '-' + shard)];
  const ids = new Set();
  return Object.fromEntries(names.map(name => {
    const matches = artifacts.filter(artifact => artifact.name === name);
    assert.equal(matches.length, 1, 'Missing or duplicate Actions artifact: ' + name);
    const [artifact] = matches;
    assert.ok(Number.isSafeInteger(artifact.id) && artifact.id > 0 && !ids.has(artifact.id) && artifact.expired === false &&
      /^sha256:[a-f0-9]{64}$/.test(artifact.digest ?? ''), 'Invalid Actions artifact: ' + name);
    assert.equal(String(artifact.workflow_run?.id), identity.run.id, 'Foreign artifact run');
    assert.equal(artifact.workflow_run?.head_sha, identity.feature_head ?? identity.actual_checkout, 'Foreign artifact source');
    ids.add(artifact.id);
    return [name, { id: artifact.id, digest: artifact.digest }];
  }));
}

function readShardReceipts(directory, identity) {
  const prefix = 'gov05-shard-' + identity.run.id + '-' + identity.run.attempt + '-';
  const names = shards.map(shard => prefix + shard);
  assert.deepEqual(readdirSync(directory).sort(), [...names].sort(), 'Missing, duplicate or foreign browser receipt artifact');
  return names.map((name, i) => {
    const path = join(directory, name);
    assert.deepEqual(readdirSync(path), ['receipt.json'], 'Unexpected browser artifact contents');
    const receipt = json(join(path, 'receipt.json'));
    assert.equal(receipt.shard, shards[i], 'Receipt was published under the wrong shard name');
    return receipt;
  });
}

export async function run(mode, env = process.env, cwd = process.cwd()) {
  const identity = currentIdentity(env, cwd);
  const role = identity.workflow.job;
  const directory = join(env.RUNNER_TEMP, 'gov05');
  const buildDirectory = join(directory, 'build');
  const browserReport = join(directory, 'browser.json');
  assert.deepEqual(json(join(env.RUNNER_TEMP, 'ci-checkout-identity/identity.json')), identity, 'Original checkout evidence changed');
  if (mode === 'needs') {
    assert.equal(role, gateRole[identity.event.classification], 'Unexpected job for gate preflight');
    assertNeeds(JSON.parse(env.GOV05_NEEDS));
    return;
  }
  if (mode === 'gate') {
    assert.equal(role, gateRole[identity.event.classification], 'Unexpected job for final gate');
    assertSteps('integration', JSON.parse(env.GOV05_STEP_RESULTS));
    const needs = JSON.parse(env.GOV05_NEEDS);
    assertNeeds(needs);
    const [jobs, artifacts] = await Promise.all([
      actionsData(identity, env, 'attempts/' + identity.run.attempt + '/jobs', 'jobs'),
      actionsData(identity, env, 'artifacts', 'artifacts'),
    ]);
    assertJobResults(jobs, identity);
    const provenance = assertArtifactProvenance(artifacts, identity);
    const buildReceipt = JSON.parse(needs.checks.outputs.build_receipt || 'null');
    const binding = assertBuildReceipt(buildReceipt, identity);
    assertReceipt(JSON.parse(needs.checks.outputs.core_receipt || 'null'), identity, 'core');
    const plan = readPlan(buildDirectory, buildReceipt.identity, binding);
    const receipts = readShardReceipts(join(directory, 'shards'), identity);
    const counts = assertShardReceipts(receipts, identity, binding, plan.inventory);
    checkCurrentRefs(identity, cwd);
    const result = { complete: true, identity, ...binding, shard_counts: counts, artifacts: provenance };
    const durations = Object.assign({}, ...receipts.map(receipt => receipt.durations));
    const timing = timingFile(identity, binding, durations, fingerprints('HEAD', cwd));
    writeJson(join(directory, 'historical-gate.json'), historicalGateArchive(plan, result, timing));
    writeJson(join(directory, 'timings.json'), timing);
    if (role === 'prepare') {
      useBuild(buildDirectory, buildReceipt.identity, binding);
      const manifest = validate(site, identity.actual_checkout);
      recordReleaseEvidence(result, manifest, env);
      writeJson(sealPath, manifest);
    } else if (role === 'probe') {
      writeJson(join(directory, 'release-probe.json'), { ...result, kind: 'gov08-release-probe', publishable: false });
    }
    const shardTimes = receipts.map(receipt => Object.values(receipt.durations).reduce((sum, ms) => sum + ms, 0));
    appendFileSync(env.GITHUB_STEP_SUMMARY, '\nFull gate passed. All browser cases passed exactly once.\n\n```json\n' +
      JSON.stringify({ ...result, estimated_ms: plan.inventory.estimatedMs, measured_test_ms: shardTimes }, null, 2) + '\n```\n');
    console.log('Full gate passed: browser cases by shard ' + counts.join(', '));
    return result;
  }

  if (mode === 'core') {
    assert.equal(role, 'core', 'Unexpected job for core verification');
    for (const command of coreCommands(json(join(cwd, 'package.json')).scripts.verify)) {
      execFileSync('npm', ['run', command], { cwd, env, stdio: 'inherit' });
    }
    return;
  }
  if (mode === 'prepare') {
    assert.equal(role, 'build', 'Unexpected job for build preparation');
    return prepareBuild(identity, directory, env, cwd);
  }
  if (role === 'browser' && ['use-build', 'browser', 'check-build', 'receipt'].includes(mode)) {
    const buildReceipt = JSON.parse(env.GOV05_BUILD_RECEIPT || 'null');
    const binding = assertBuildReceipt(buildReceipt, identity);
    if (mode === 'use-build') return useBuild(buildDirectory, buildReceipt.identity, binding);
    const plan = readPlan(buildDirectory, buildReceipt.identity, binding, site);
    if (mode === 'check-build') return plan;
    const shard = Number(env.GOV05_SHARD);
    assert.ok(shards.includes(shard) && env.GOV05_SHARD === String(shard), 'Unexpected shard number');
    const cases = shardCases(plan.inventory, shard);
    if (mode === 'browser') return runShard(cases, directory, cwd, env, plan.schedule.splitFiles);
    const report = json(browserReport);
    const passed = validateReport(cases, report);
    const durations = browserDurations(passed, report);
    const steps = assertSteps(role, JSON.parse(env.GOV05_STEP_RESULTS));
    checkCurrentRefs(identity, cwd);
    const receipt = { schema: 1, identity, steps, binding, shard, total: shards.length, passed, durations };
    writeJson(join(directory, 'receipt.json'), receipt);
    return receipt;
  }

  assert.ok(mode === 'receipt' && ['build', 'core'].includes(role), 'Unexpected job or integration check mode');
  const steps = assertSteps(role, JSON.parse(env.GOV05_STEP_RESULTS));
  checkCurrentRefs(identity, cwd);
  const receipt = { schema: 1, identity, steps };
  if (role === 'build') {
    receipt.binding = buildBinding(buildDirectory, identity);
    appendFileSync(env.GITHUB_OUTPUT, 'matrix=' + JSON.stringify({ shard: shards }) + '\n');
  }
  appendFileSync(env.GITHUB_OUTPUT, 'receipt=' + JSON.stringify(receipt) + '\n');
  return receipt;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(process.argv[2]).catch(error => {
    console.error('CI integration check failed: ' + error.message);
    process.exitCode = 1;
  });
}
