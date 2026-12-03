import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, statSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectCheckout, verifyIdentity } from './verify-ci-checkout-identity.mjs';
import { requiredSteps, coreCommands, assertSteps, assertNeeds, assertJobResults, assertShardReceipts, assertCurrentRefs, assertArtifactProvenance, run } from './verify-ci-integration.mjs';
import { assertSelection, buildBinding, digest, fileFilters, partition, readPlan, shardCases, shards, useBuild, validateReport } from './ci-browser-shards.mjs';
import { fingerprints, scheduleCases, seedHistory, timingFile, acceptsTimingFile, timingHistory, trustedTimingRun } from './ci-browser-timings.mjs';
import { acceptsArchivedTiming, checkHistoricalJobs, historicalGateArchive, loadHistoricalGate } from './historical-ci-gate.mjs';
import { buildHash, files, validate, writeJson } from './release-artifact.mjs';

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'ci-integration-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('init', '-b', 'main'); git('config', 'user.name', 'Synthetic CI'); git('config', 'user.email', 'ci@example.invalid');
  writeFileSync(join(cwd, 'base'), 'base'); git('add', '.'); git('commit', '-m', 'base');
  const base = git('rev-parse', 'HEAD');
  git('switch', '-c', 'work/test'); writeFileSync(join(cwd, 'feature'), 'feature'); git('add', '.'); git('commit', '-m', 'head');
  const head = git('rev-parse', 'HEAD');
  const merge = git('commit-tree', git('rev-parse', 'HEAD^{tree}'), '-p', base, '-p', head, '-m', 'synthetic merge');
  git('checkout', '--detach', merge);
  git('update-ref', 'refs/pull/9/head', head); git('update-ref', 'refs/pull/9/merge', merge); git('remote', 'add', 'origin', cwd);
  const temp = join(cwd, 'temp'); mkdirSync(join(temp, 'ci-checkout-identity'), { recursive: true });
  const repository = 'LeonMoebius-code/vermoegensnavigator';
  const env = { GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: repository, GITHUB_EVENT_NAME: 'pull_request',
    GITHUB_WORKFLOW: 'Feature CI', GITHUB_JOB: 'core', GITHUB_WORKFLOW_SHA: merge,
    GITHUB_WORKFLOW_REF: `${repository}/.github/workflows/ci.yml@refs/pull/9/merge`,
    GITHUB_REF: 'refs/pull/9/merge', GITHUB_SHA: merge, GITHUB_BASE_REF: 'main', GITHUB_HEAD_REF: 'work/test',
    GITHUB_RUN_ID: '234', GITHUB_RUN_ATTEMPT: '1', GITHUB_EVENT_PATH: join(temp, 'event.json'),
    RUNNER_TEMP: temp, GITHUB_OUTPUT: join(temp, 'output'), GITHUB_STEP_SUMMARY: join(temp, 'summary') };
  const event = { repository: { full_name: repository }, action: 'synchronize', number: 9,
    pull_request: { number: 9, state: 'open', base: { sha: base, ref: 'main', repo: { full_name: repository } }, head: { sha: head, ref: 'work/test' } } };
  writeFileSync(env.GITHUB_EVENT_PATH, JSON.stringify(event));
  const identity = verifyIdentity(env, event, inspectCheckout(cwd));
  writeFileSync(join(temp, 'ci-checkout-identity/identity.json'), JSON.stringify(identity));
  const steps = passingSteps('core');
  env.GOV05_STEP_RESULTS = JSON.stringify(steps);
  const refs = { 'refs/heads/main': base, 'refs/pull/9/head': head, 'refs/pull/9/merge': merge };
  return { cwd, git, env, steps, refs, identity };
}

function passingSteps(role) {
  return Object.fromEntries(Object.keys(requiredSteps[role]).map(id => [id, { outcome: 'success', conclusion: 'success' }]));
}

const allSuccessful = { checks: { result: 'success', outputs: {} } };
const planCases = (cases, schedule = scheduleCases(cases, { files: {} }, [])) => partition(cases, schedule);

function browserFixture(identity) {
  const cases = shards.map(shard => ({
    id: 'chromium-case-' + shard, project: 'chromium', file: 'tests/browser/case-' + shard + '.spec.ts',
    title: ['parameter group', 'age ' + shard], expected: 'passed',
  }));
  const schedule = scheduleCases(cases, { files: {} }, []);
  const inventory = planCases(cases, schedule);
  const binding = { schema: 3, inventory: 'inventory digest', plan: 'plan digest', build: 'build digest' };
  const receipts = shards.map(shard => ({
    schema: 1, identity: { ...identity, workflow: { ...identity.workflow, job: 'browser' } },
    steps: passingSteps('browser'), binding, shard, total: shards.length, passed: inventory.shardIds[shard - 1],
    durations: Object.fromEntries(inventory.shardIds[shard - 1].map(id => [id, 100])),
  }));
  return { cases, schedule, inventory, binding, receipts };
}

test('the core receipt proves real checkout, required steps and current remote refs', async t => {
  const f = fixture(t);
  const receipt = await run('receipt', f.env, f.cwd);
  assert.deepEqual(receipt, { schema: 1, identity: f.identity, steps: f.steps });
  assert.equal(readFileSync(f.env.GITHUB_OUTPUT, 'utf8'), 'receipt=' + JSON.stringify(receipt) + '\n');
  writeFileSync(join(f.env.RUNNER_TEMP, 'ci-checkout-identity/identity.json'), '{}');
  await assert.rejects(run('receipt', f.env, f.cwd), /Original checkout evidence changed/);
});

test('failed, skipped, missing, neutral and cancelled jobs cannot release the gate', () => {
  assert.doesNotThrow(() => assertNeeds(allSuccessful));
  for (const job of Object.keys(allSuccessful)) {
    for (const state of ['failure', 'skipped', 'cancelled', 'neutral', '', undefined]) {
      assert.throws(() => assertNeeds({ ...allSuccessful, [job]: { result: state } }), /Mandatory job/);
    }
    assert.throws(() => assertNeeds({ ...allSuccessful, [job]: undefined }), /Mandatory job/);
  }
});

test('every required step rejects missing, masked and non-successful results', () => {
  for (const role of Object.keys(requiredSteps)) {
    assert.deepEqual(assertSteps(role, passingSteps(role)), passingSteps(role));
    for (const step of Object.keys(requiredSteps[role])) {
      for (const state of ['failure', 'skipped', 'cancelled', 'neutral', undefined]) {
        assert.throws(() => assertSteps(role, { ...passingSteps(role), [step]: { outcome: state, conclusion: 'success' } }), /did not succeed/);
        assert.throws(() => assertSteps(role, { ...passingSteps(role), [step]: { outcome: 'success', conclusion: state } }), /conclusion/);
      }
      const missing = passingSteps(role);
      delete missing[step];
      assert.throws(() => assertSteps(role, missing), /did not succeed/);
    }
  }
});

function passingJobs(identity) {
  return [
    ['build', 'Build, Browserinventar und R1'], ['core', 'Fachtests und Typecheck'],
    ...shards.map(shard => ['browser', 'Browser-Shard ' + shard]),
  ].map(([role, name], i) => ({
    id: i + 1, name: 'Prüfpipeline / ' + name, run_id: Number(identity.run.id), run_attempt: Number(identity.run.attempt),
    workflow_name: 'Feature CI', head_sha: identity.feature_head, status: 'completed', conclusion: 'success',
    steps: [...Object.values(requiredSteps[role]), 'Pflichtschritte und Identität bestätigen',
      ...(role === 'browser' ? ['Browsernachweis bereitstellen'] : [])]
      .map(step => ({ name: step, status: 'completed', conclusion: 'success' })),
  }));
}

test('separate actual Actions jobs and steps are required for all shards in the same attempt', t => {
  const { identity } = fixture(t);
  const jobs = passingJobs(identity);
  assert.doesNotThrow(() => assertJobResults(jobs, identity));
  const mutations = [
    job => { job.run_id++; }, job => { job.run_attempt++; },
    job => { job.head_sha = identity.base; }, job => { job.status = 'queued'; },
    ...['failure', 'skipped', 'cancelled', 'neutral'].map(status => job => { job.conclusion = status; }),
    job => { job.steps.pop(); }, job => { job.steps[0].conclusion = 'skipped'; },
    job => { job.steps[0].status = 'queued'; }, job => { job.name = jobs[0].name; },
    job => { job.id = jobs[0].id; },
  ];
  for (const mutate of mutations) {
    const wrong = structuredClone(jobs);
    mutate(wrong.at(-1));
    assert.throws(() => assertJobResults(wrong, identity));
  }
  assert.throws(() => assertJobResults(jobs.slice(1), identity), /Missing or duplicate/);
  assert.throws(() => assertJobResults(jobs.slice(0, -1), identity), /number of Actions browser jobs/);
  assert.throws(() => assertJobResults([...jobs, { name: 'Prüfpipeline / Browser-Shard 13' }], identity), /number of Actions browser jobs/);
});

test('the discovery inventory and actual Playwright results match exact parameterized identities', t => {
  const { cases } = browserFixture(fixture(t).identity);
  assert.throws(() => planCases([cases[0], ...cases]), /duplicate/);
  assert.throws(() => planCases(cases.slice(1)), /Empty/);
  assert.throws(() => planCases(cases.map(item => ({ ...item, file: cases[0].file }))), /Empty/);
  assert.throws(() => planCases([{ ...cases[0], file: 'tests/browser/../../other.spec.ts' }, ...cases.slice(1)]), /identity/);
  assert.throws(() => assertSelection(cases, cases.slice(1)), /unexpected tests/);
  assert.throws(() => assertSelection(cases, [{ ...cases[0], title: ['wrong'] }, ...cases.slice(1)]), /unexpected tests/);
  const report = { status: 'passed', cases, results: cases.map(item => ({ id: item.id, expected: 'passed', status: 'passed' })) };
  assert.deepEqual(validateReport(cases, report), cases.map(item => item.id).sort());
  const changes = [
    r => { r.status = 'interrupted'; }, r => { r.results = undefined; },
    r => { r.results.pop(); }, r => { r.results.push(r.results[0]); },
    r => { r.results[0].id = 'foreign'; }, r => { r.results[0].expected = 'failed'; },
    ...['skipped', 'timedOut', 'failed', 'interrupted'].map(status => r => { r.results[0].status = status; }),
    r => { r.cases[0].file = 'tests/browser/other.spec.ts'; },
    r => { r.cases[0].project = 'foreign'; }, r => { r.cases[0].title = ['wrong parameter']; },
    r => { r.cases[0].expected = 'skipped'; },
  ];
  for (const mutate of changes) {
    const wrong = structuredClone(report); mutate(wrong);
    assert.throws(() => validateReport(cases, wrong));
  }
});

test('gate verifies all receipts, shard assignment, successful cases and bound identities', t => {
  const { identity } = fixture(t);
  const { inventory, binding, receipts } = browserFixture(identity);
  assert.deepEqual(assertShardReceipts(receipts, identity, binding, inventory), shards.map(() => 1));
  for (const bad of [[], receipts.slice(1), [...receipts.slice(1), receipts.at(-1)]]) {
    assert.throws(() => assertShardReceipts(bad, identity, binding, inventory));
  }
  const changes = [
    r => { r.shard = 13; }, r => { r.total = 4; }, r => { r.schema = 2; },
    r => { r.binding.build = 'wrong build'; }, r => { r.binding.inventory = 'foreign plan'; },
    r => { r.binding.plan = 'wrong plan'; },
    r => { r.identity.run.id = '999'; }, r => { r.identity.run.attempt = '2'; },
    r => { r.identity.tree = 'f'.repeat(40); }, r => { r.identity.actual_checkout = identity.base; },
    r => { r.passed = []; }, r => { r.passed.push(r.passed[0]); },
    r => { r.passed = receipts[1].passed; }, r => { r.steps.browser.outcome = 'failure'; },
  ];
  for (const mutate of changes) {
    const wrong = structuredClone(receipts); mutate(wrong[0]);
    assert.throws(() => assertShardReceipts(wrong, identity, binding, inventory));
  }
});

test('runtime balancing is deterministic and protects new or changed files and the complete case set', () => {
  const seed = seedHistory();
  const file = 'tests/browser/ap05a-retirement.spec.ts';
  const cases = Array.from({ length: 16 }, (_, i) => ({
    id: 'case-' + i, expected: 'passed', project: i % 2 ? 'chromium' : 'other',
    file: i < 3 ? file : 'tests/browser/spec-' + i + '.spec.ts', title: ['case ' + i],
  }));
  const current = { ...seed, files: { ...seed.files } };
  const now = Date.parse(seed.origin.date) + 60_000;
  const sample = durations => ({ ...seed, durations });
  const samples = [sample({ 'case-0': 3999, 'case-1': 8000 }), sample({ 'case-0': 4101 }),
    sample({ 'case-0': 100_000 }), sample({ 'case-0': -100 })];
  const schedule = scheduleCases(cases, current, samples, now);
  assert.equal(schedule.durations['case-0'], 4101);
  assert.equal(schedule.durations['case-1'], 8000);
  assert.equal(schedule.durations['case-2'], 15_000);
  assert.ok(schedule.splitFiles.includes(file));
  assert.deepEqual(planCases(cases, schedule), planCases([...cases].reverse(), schedule));
  const inventory = planCases(cases, schedule);
  assert.deepEqual(shards.flatMap(shard => shardCases(inventory, shard)).map(item => item.id).sort(), cases.map(item => item.id).sort());

  for (const changed of [{ ...current, files: { ...current.files, [file]: 'a'.repeat(40) } }, { ...current, helpers: 'a'.repeat(64) }]) {
    const fallback = scheduleCases(cases, changed, samples, now);
    assert.ok(!fallback.splitFiles.includes(file));
    assert.equal(fallback.durations['case-0'], 5000);
    const plan = planCases(cases, fallback);
    assert.equal(plan.shardIds.filter(ids => ids.some(id => ['case-0', 'case-1', 'case-2'].includes(id))).length, 1);
  }
  assert.equal(scheduleCases(cases, current, samples, now + 31 * 86400_000).durations['case-0'], 5000);
  const reduced = partition(cases, schedule, 8);
  assert.deepEqual(reduced.shardIds.flat().sort(), inventory.shardIds.flat().sort());
  assert.throws(() => partition(cases, { ...schedule, durations: { 'case-0': 123 } }), /Invalid timing inventory/);
});

test('file selectors are literal, absolute and case-sensitive even with Playwright location delimiters', () => {
  const file = 'tests/browser/[x].(a)+$;:42';
  const [filter] = fileFilters([{ file }, { file }], '/checkout [root]');
  assert.equal(fileFilters([{ file }, { file }], '/checkout [root]').length, 1);
  const regex = new RegExp(filter.slice(1, -1));
  assert.ok(regex.test('/checkout [root]/' + file));
  for (const other of [file.toUpperCase(), file + '\n', file + '.spec.ts', file.replace('[x]', 'x')]) {
    assert.ok(!regex.test('/checkout [root]/' + other));
  }
  assert.ok(!regex.test('/other/' + file));
});

function passingArtifacts(identity) {
  const suffix = identity.run.id + '-' + identity.run.attempt;
  return ['gov05-build-' + suffix, ...shards.map(shard => 'gov05-shard-' + suffix + '-' + shard)]
    .map((name, i) => ({ name, id: i + 1, expired: false, digest: 'sha256:' + 'a'.repeat(64),
      workflow_run: { id: Number(identity.run.id), head_sha: identity.feature_head ?? identity.actual_checkout },
    }));
}

test('the gate rejects missing, stale, duplicate and foreign release/PR input artifacts', t => {
  const { identity } = fixture(t);
  const artifacts = passingArtifacts(identity);
  assert.equal(Object.keys(assertArtifactProvenance(artifacts, identity)).length, shards.length + 1);
  assert.throws(() => assertArtifactProvenance(artifacts.slice(1), identity));
  assert.throws(() => assertArtifactProvenance([...artifacts, artifacts[0]], identity));
  for (const change of [
    a => { a.expired = true; }, a => { a.digest = ''; },
    a => { a.id = artifacts[1].id; }, a => { a.workflow_run.id++; },
    a => { a.workflow_run.head_sha = identity.base; }, a => { a.name = 'gov05-build-234-2'; },
  ]) {
    const wrong = structuredClone(artifacts); change(wrong[0]);
    assert.throws(() => assertArtifactProvenance(wrong, identity));
  }
});

test('timing history only consumes complete ancestor-run samples with exact source and attempt', t => {
  const { cwd, identity } = fixture(t);
  const { inventory, schedule } = browserFixture(identity);
  identity.workflow.job = 'integration';
  const date = '2026-12-03T11:00:00Z';
  const now = Date.parse(date);
  const source = fingerprints('HEAD', cwd);
  const run = { id: 234, run_attempt: 1, path: '.github/workflows/ci.yml', status: 'completed', conclusion: 'success',
    event: 'pull_request', head_sha: identity.feature_head, repository: { full_name: identity.repository },
    head_repository: { full_name: identity.repository }, run_started_at: date, updated_at: date,
  };
  const plan = { identity: { ...identity, workflow: { ...identity.workflow, job: 'build' } },
    build: 'a'.repeat(64), inventory, schedule };
  const binding = { schema: 3, build: plan.build, plan: digest(plan), inventory: digest(inventory.cases) };
  const durations = Object.fromEntries(inventory.cases.map(test => [test.id, 123]));
  const sample = timingFile(identity, binding, durations, source, new Date(date));
  const accept = value => acceptsTimingFile(value, run, identity.repository, source, now, plan);
  assert.ok(trustedTimingRun(run, 'ci.yml', identity.repository, () => true));
  assert.ok(!trustedTimingRun(run, 'ci.yml', identity.repository, () => false));
  assert.ok(!trustedTimingRun({ ...run, conclusion: 'failure' }, 'ci.yml', identity.repository, () => true));
  assert.ok(!trustedTimingRun({ ...run, head_repository: {} }, 'ci.yml', identity.repository, () => true));
  assert.ok(accept(sample));
  const archive = historicalGateArchive(plan, {}, sample);
  assert.ok(acceptsArchivedTiming(archive, sample));
  assert.ok(!acceptsArchivedTiming({ plan }, sample));
  assert.ok(!acceptsArchivedTiming({ ...archive, timingDigest: undefined }, sample));
  assert.ok(!acceptsArchivedTiming({ ...archive, schema: 2 }, sample));
  const modified = structuredClone(sample);
  modified.durations[Object.keys(durations)[0]]++;
  assert.ok(!acceptsArchivedTiming(archive, modified));
  const [first, second] = Object.keys(durations);
  for (const change of [
    s => { s.origin.attempt = 2; }, s => { s.identity.run.id = '100'; }, s => { s.origin.head = 'f'.repeat(40); },
    s => { s.origin.date = new Date(now - 31 * 86400_000).toISOString(); },
    s => { s.binding.inventory = 'invalid'; }, s => { s.identity.event.classification = 'release_probe'; },
    s => { s.durations[first] = 999_999; }, s => { s.files.foreign = 'f'.repeat(40); },
    s => { s.durations = { [first]: 123 }; },
    s => { s.durations = { 'nonexistent-test-id': 1 }; },
    s => { delete s.durations[second]; s.durations['nonexistent-test-id'] = 1; },
    s => { s.binding.inventory = '0'.repeat(64); s.binding.build = '1'.repeat(64);
      s.identity.expected_commit = '2'.repeat(40); s.identity.identity_check = 'failed'; },
    s => { s.binding.plan = '0'.repeat(64); }, s => { s.binding.build = '0'.repeat(64); },
    s => { s.identity.actual_checkout = s.identity.base; }, s => { s.identity.tree = '0'.repeat(40); },
    s => { s.identity.identity_check = 'failed'; }, s => { s.identity.workflow.sha = s.identity.base; },
  ]) {
    const wrong = structuredClone(sample); change(wrong);
    assert.ok(!accept(wrong));
  }

  const jobs = passingJobs(identity);
  jobs.push({ id: 999, name: 'Tests, Typecheck, Build und Browser', run_id: run.id,
    run_attempt: run.run_attempt, head_sha: run.head_sha, workflow_name: 'Feature CI', status: 'completed',
    conclusion: 'success', steps: ['Vollständigkeit und aktuelle Prüfidentität bestätigen',
      'Historischen Prüfplan und Pflichtabschluss sichern', 'Verifizierte Browserlaufzeiten bereitstellen'].map(name => ({ name, status: 'completed', conclusion: 'success' })),
  });
  const counts = inventory.shardIds.map(group => group.length);
  assert.doesNotThrow(() => checkHistoricalJobs(jobs, run, counts, true));
  assert.throws(() => checkHistoricalJobs(jobs.slice(0, -1), run, counts, true), /historical job/);
  assert.throws(() => checkHistoricalJobs(jobs, run, counts.slice(1), true), /shard job set/);
  for (const change of [
    job => { job.conclusion = 'failure'; }, job => { job.run_attempt++; },
    job => { job.head_sha = identity.base; }, job => { job.steps[0].conclusion = 'skipped'; },
    job => { job.steps.pop(); },
  ]) {
    const wrong = structuredClone(jobs); change(wrong.at(-1));
    assert.throws(() => checkHistoricalJobs(wrong, run, counts, true));
  }
  const legacy = structuredClone(jobs);
  legacy.at(-1).steps.splice(1, 1);
  assert.throws(() => checkHistoricalJobs(legacy, run, counts, true), /Historischen Prüfplan/);
});

test('legacy timings fall back before either old payload is downloaded while sequential R1 stays eligible', async t => {
  const { cwd, identity } = fixture(t);
  const updatedAt = '2026-12-03T11:00:00Z';
  const repo = identity.repository;
  const run = { id: 234, run_attempt: 1, path: '.github/workflows/ci.yml', status: 'completed', conclusion: 'success',
    event: 'pull_request', head_sha: identity.feature_head, repository: { full_name: repo },
    head_repository: { full_name: repo }, updated_at: updatedAt };
  const names = ['gov05-build-234-1', 'gov08-browser-timings-234-1'];
  const artifacts = names.map(name => ({ name }));
  const requests = [];
  t.mock.method(globalThis, 'fetch', async url => {
    const path = new URL(url).pathname;
    requests.push(path);
    if (path.endsWith('/workflows/ci.yml/runs')) return Response.json({ workflow_runs: [run] });
    if (path.endsWith('/workflows/release-pages.yml/runs')) return Response.json({ workflow_runs: [] });
    assert.ok(path.endsWith('/234/artifacts'), 'Legacy payload or job data requested: ' + path);
    return Response.json({ artifacts, total_count: artifacts.length });
  });
  const result = await timingHistory({ ...identity, base: identity.feature_head }, { GOV08_TIMING_TOKEN: 'fixture' },
    cwd, Date.parse(updatedAt) + 1000);
  assert.deepEqual(result, [seedHistory()]);
  assert.equal(requests.length, 3);
  assert.ok(requests.some(path => path.endsWith('/234/artifacts')));
  const sequential = async path => {
    assert.ok(path.endsWith('/attempts/1/jobs?per_page=100'));
    return { jobs: [{ name: 'R1 candidate — full gate', steps: [] }], total_count: 1 };
  };
  assert.equal(await loadHistoricalGate(sequential, run, repo, [], false), null);
  const parallelWithoutArchive = async () => ({ jobs: [{ name: 'Prüfpipeline / Browser-Shard 1' }], total_count: 1 });
  await assert.rejects(loadHistoricalGate(parallelWithoutArchive, run, repo, [], false), /Missing or duplicate historical artifact/);
});

test('full gate accepts bound build and all receipts and rejects independently corrupted evidence', async t => {
  const { cwd, env, identity } = fixture(t);
  const { inventory, schedule, receipts } = browserFixture(identity);
  const buildIdentity = { ...identity, workflow: { ...identity.workflow, job: 'build' } };
  const directory = join(env.RUNNER_TEMP, 'gov05');
  const buildDirectory = join(directory, 'build');
  const site = join(buildDirectory, 'site');
  for (const file of files) {
    const path = join(site, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, file === '.nojekyll' ? '' : file);
  }
  const cache = buildHash(site);
  for (const file of ['index.html', '404.html']) writeFileSync(join(site, file), 'app.js?v=' + cache + ' styles.css?v=' + cache);
  writeJson(join(site, 'build-info.json'), {
    schemaVersion: 1, sourceSha: identity.actual_checkout, builtAt: '2026-12-01T10:00:00.000Z',
    workflow: identity.workflow.name, runId: identity.run.id, runAttempt: identity.run.attempt,
    node: 'v22.1.0', npm: '10.0.0', lockfileSha256: 'a'.repeat(64),
    tools: { esbuild: '0.28.2', playwright: '1.63.0', typescript: '5.9.3' },
  });
  const planPath = join(buildDirectory, 'plan.json');
  const plan = { identity: buildIdentity, build: validate(site, identity.actual_checkout).checksum, schedule, inventory };
  writeJson(planPath, plan);
  const binding = buildBinding(buildDirectory, buildIdentity);
  const staging = join(directory, 'staging-artifact');
  cpSync(buildDirectory, staging, { recursive: true });
  const mount = existsSync('/dev/shm') && statSync('/dev/shm').dev !== statSync(staging).dev ? '/dev/shm' : directory;
  const destinationRoot = mkdtempSync(join(mount, 'gov08-site-'));
  t.after(() => rmSync(destinationRoot, { recursive: true, force: true }));
  const destination = join(destinationRoot, '.pages-dist');
  assert.deepEqual(useBuild(staging, buildIdentity, binding, destination), plan);
  assert.equal(validate(destination, identity.actual_checkout).checksum, binding.build);
  assert.throws(() => useBuild(buildDirectory, buildIdentity, binding, destination), /EEXIST/);

  const needs = structuredClone(allSuccessful);
  for (const role of ['build', 'core']) {
    const receipt = { schema: 1, identity: { ...identity, workflow: { ...identity.workflow, job: role } }, steps: passingSteps(role) };
    if (role === 'build') receipt.binding = binding;
    needs.checks.outputs[role + '_receipt'] = JSON.stringify(receipt);
  }
  const [receiptPath, lastPath] = [1, shards.length].map(shard => join(directory, 'shards',
    'gov05-shard-' + identity.run.id + '-' + identity.run.attempt + '-' + shard, 'receipt.json'));
  for (const receipt of receipts) {
    writeJson(join(directory, 'shards', 'gov05-shard-' + identity.run.id + '-' + identity.run.attempt +
      '-' + receipt.shard, 'receipt.json'), { ...receipt, binding });
  }
  const jobs = passingJobs(identity);
  t.mock.method(globalThis, 'fetch', async url => {
    const base = 'https://api.github.com/repos/' + identity.repository + '/actions/runs/234/';
    if (url === base + 'artifacts?per_page=100') {
      const artifacts = passingArtifacts(identity);
      return { ok: true, json: async () => ({ artifacts, total_count: artifacts.length }) };
    }
    assert.equal(url, base + 'attempts/1/jobs?per_page=100');
    return { ok: true, json: async () => ({ jobs, total_count: jobs.length }) };
  });
  const gateEnv = { ...env, GITHUB_JOB: 'integration', GOV05_NEEDS: JSON.stringify(needs),
    GOV05_STEP_RESULTS: JSON.stringify(passingSteps('integration')) };
  writeJson(join(env.RUNNER_TEMP, 'ci-checkout-identity/identity.json'), { ...identity, workflow: { ...identity.workflow, job: 'integration' } });
  const runGate = () => run('gate', gateEnv, cwd);
  const result = await runGate();
  assert.equal(result.complete, true);
  assert.deepEqual(result.shard_counts, shards.map(() => 1));
  for (const mutate of [
    ids => { ids[0] = []; },
    ids => { ids[0].push(ids[1][0]); },
    ids => { ids[0][0] = 'foreign'; },
    ids => { [ids[0], ids[1]] = [ids[1], ids[0]]; },
    ids => { ids.pop(); },
  ]) {
    const wrong = structuredClone(plan);
    mutate(wrong.inventory.shardIds);
    writeJson(planPath, wrong);
    assert.throws(() => readPlan(buildDirectory, buildIdentity, { ...binding, plan: digest(wrong) }), /Invalid browser plan/);
  }
  writeJson(planPath, plan);
  writeJson(receiptPath, { ...receipts[0], binding, shard: 2 });
  await assert.rejects(runGate(), /wrong shard name/);
  writeJson(receiptPath, { ...receipts[0], binding });
  rmSync(dirname(lastPath), { recursive: true });
  await assert.rejects(runGate(), /artifact/);
  writeJson(lastPath, { ...receipts.at(-1), binding });
  writeFileSync(join(site, 'favicon.svg'), 'modified');
  await assert.rejects(runGate(), /Artifact bytes changed/);
});

for (const ref of ['refs/heads/main', 'refs/pull/9/head', 'refs/pull/9/merge']) {
  test('changed or missing ' + ref + ' blocks the full gate', async t => {
    const f = fixture(t);
    assert.throws(() => assertCurrentRefs(f.identity, { ...f.refs, [ref]: 'f'.repeat(40) }));
    const missing = { ...f.refs }; delete missing[ref]; assert.throws(() => assertCurrentRefs(f.identity, missing));
    f.git('update-ref', ref, ref.endsWith('/head') ? f.identity.base : f.identity.feature_head);
    await assert.rejects(run('receipt', f.env, f.cwd), /changed or missing/);
  });
}

test('gate process exits nonzero for a skipped job or a non-PR event', t => {
  const f = fixture(t);
  const script = fileURLToPath(new URL('./verify-ci-integration.mjs', import.meta.url));
  const env = { ...process.env, ...f.env, GITHUB_JOB: 'integration', GOV05_NEEDS: JSON.stringify({ checks: { result: 'skipped' } }) };
  writeJson(join(env.RUNNER_TEMP, 'ci-checkout-identity/identity.json'), { ...f.identity, workflow: { ...f.identity.workflow, job: 'integration' } });
  const result = spawnSync(process.execPath, [script, 'needs'], { cwd: f.cwd, env });
  assert.equal(result.status, 1);
  assert.match(result.stderr.toString(), /Mandatory job did not succeed/);
  const push = spawnSync(process.execPath, [script, 'gate'], { cwd: f.cwd, env: { ...env, GITHUB_EVENT_NAME: 'push' } });
  assert.equal(push.status, 1);
  assert.match(push.stderr.toString(), /regular pull requests only/);
});

test('conditional updates in a synthetic repository bind absence and exact prior head', t => {
  const { git, identity } = fixture(t);
  const ref = 'refs/heads/work/transport';
  const { base, feature_head: head } = identity;
  const noHead = '0'.repeat(40);
  const originalTree = git('rev-parse', head + '^{tree}');
  const remote = git('commit-tree', originalTree, '-p', base, '-m', 'alternate commit metadata');
  assert.notEqual(remote, head);
  assert.equal(git('rev-parse', remote + '^{tree}'), originalTree);
  assert.equal(git('rev-parse', remote + '^'), git('rev-parse', head + '^'));
  git('merge-base', '--is-ancestor', base, remote);
  git('update-ref', ref, remote, noHead);
  assert.throws(() => git('update-ref', ref, head, noHead));
  const next = git('commit-tree', originalTree, '-p', remote, '-m', 'correction');
  git('merge-base', '--is-ancestor', remote, next);
  git('update-ref', ref, next, remote);
  assert.throws(() => git('update-ref', ref, remote, head));
  assert.equal(git('rev-parse', ref), next);
});

test('workflows keep the required context exclusive, unconditional and fail closed', () => {
  const workflow = name => readFileSync(new URL('../.github/workflows/' + name + '.yml', import.meta.url), 'utf8');
  const full = workflow('ci');
  const fast = workflow('development-ci');
  const pipeline = workflow('full-checks');
  const release = workflow('release-pages');
  const probe = workflow('release-probe');
  const context = 'Tests, Typecheck, Build und Browser';
  assert.equal(full.split(context).length, 2);
  assert.match(full, /on:\n  pull_request:\n    branches:\n      - main\n/);
  assert.doesNotMatch(full, /^  (push|workflow_dispatch|pull_request_target):/m);
  assert.doesNotMatch(full, /paths:|paths-ignore:|continue-on-error:|\[skip ci\]/);
  assert.match(full, /name: Tests, Typecheck, Build und Browser\n    if: \$\{\{ always\(\) \}\}\n    needs: checks/);
  for (const [role, steps] of Object.entries(requiredSteps)) {
    const job = (role === 'integration' ? full : pipeline).split('\n  ' + role + ':\n')[1].split(/\n  \w+:\n/)[0];
    for (const [id, name] of Object.entries(steps)) assert.ok(job.includes('name: ' + name + '\n        id: ' + id + '\n'));
    assert.match(job, /GOV05_STEP_RESULTS: \$\{\{ toJSON\(steps\) \}\}/);
    assert.match(job, new RegExp('node scripts/verify-ci-integration\\.mjs ' + (role === 'integration' ? 'gate' : 'receipt')));
  }
  assert.match(pipeline, /matrix: \$\{\{ fromJSON\(needs\.build\.outputs\.matrix\) \}\}/);
  assert.match(pipeline, /name: Browser-Shard \$\{\{ matrix\.shard \}\}/);
  const locked = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url))).packages['node_modules/@playwright/test'].version;
  const browserJob = pipeline.split('\n  browser:\n')[1];
  const image = browserJob.match(/image: mcr\.microsoft\.com\/playwright:v([\d.]+)-noble@sha256:([a-f0-9]{64})\n/);
  assert.equal(image?.[1], locked, 'Browser shards need the digest-pinned image for the locked Playwright version');
  assert.ok(browserJob.includes('git config --global --add safe.directory "$GITHUB_WORKSPACE"\n' +
    '          node scripts/verify-ci-checkout-identity.mjs'));
  assert.match(browserJob, /id: chromium\n        run: node scripts\/verify-ci-browser\.mjs/);
  assert.doesNotMatch(browserJob, /playwright install|apt-get|install-deps/);
  assert.match(full, /GOV05_NEEDS: \$\{\{ toJSON\(needs\) \}\}/);
  assert.match(full, /node scripts\/verify-ci-integration\.mjs gate/);
  assert.equal((pipeline.match(/run: npm run build\n/g) ?? []).length, 1);
  assert.match(pipeline, /run: node scripts\/verify-ci-integration\.mjs browser/);
  assert.match(fast, /on:\n  push:\n    branches:\n      - "work\/\*\*"/);
  assert.doesNotMatch(fast, /Tests, Typecheck, Build und Browser|pull_request:|playwright install|verify-release-artifact|verify-r1.test/);
  for (const name of ['release-pages', 'rollback-pages']) {
    assert.ok(!workflow(name).includes(context));
    assert.match(workflow(name), /on:\n  workflow_dispatch:/);
  }
  for (const entry of [full, release, probe]) {
    assert.match(entry, /uses: \.\/\.github\/workflows\/full-checks\.yml/);
    assert.match(entry, /node scripts\/verify-ci-integration\.mjs gate/);
  }
  assert.doesNotMatch(probe, /pages: write|id-token: write|environment:|deploy-pages|upload-pages-artifact|r1-site-|r1-evidence-/);
  assert.match(release, /if: github.event_name == 'workflow_dispatch' && github.ref == 'refs\/heads\/main'/);
  assert.match(release, /needs: prepare[\s\S]*?environment:[\s\S]*?name: github-pages/);
  assert.ok(release.indexOf('verify-ci-integration.mjs gate') < release.indexOf('upload-pages-artifact'));
  assert.ok(fast.includes('npm run verify:development'));
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));
  for (const command of ['npm run typecheck', 'npm run test:h2-financial-data', 'npm run test:p1-case-store', 'npm run test:ap01a-direct-grant', 'npm run test:ap01b-old-riester']) assert.ok(pkg.scripts['verify:development'].includes(command));
  assert.doesNotMatch(pkg.scripts['verify:development'], /npm run (build|test:browser|verify)(?:\s|$)/);
  assert.match(pipeline, /run: node scripts\/verify-ci-integration\.mjs core/);
  const core = coreCommands(pkg.scripts.verify);
  assert.deepEqual(core.map(name => 'npm run ' + name), pkg.scripts.verify.split(' && ').slice(0, -2));
  assert.equal(core.at(-1), 'typecheck');
  assert.throws(() => coreCommands('npm run typecheck && npm run test:browser'));
  assert.throws(() => coreCommands('npm run typecheck && echo bypass && npm run build && npm run test:browser'));
});
