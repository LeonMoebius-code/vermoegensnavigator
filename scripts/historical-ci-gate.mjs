import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const sha = /^[a-f0-9]{40}$/;
const checksum = /^[a-f0-9]{64}$/;
const digest = value => createHash('sha256').update(value).digest('hex');
const maxPlanBytes = 512 * 1024;
const maxLegacyBytes = 8 * 1024 * 1024;
const archiveStep = 'Historischen Prüfplan und Pflichtabschluss sichern';
const gateStep = 'Vollständigkeit und aktuelle Prüfidentität bestätigen';
const buildJob = 'Prüfpipeline / Build, Browserinventar und R1';
const shardPrefix = 'Prüfpipeline / Browser-Shard ';
const archiveName = suffix => 'gov08-historical-gate-' + suffix;
const validId = id => Number.isSafeInteger(id) && id > 0;
const sorted = ids => [...ids].sort();

export function historicalGateArchive(plan, gate, timing) {
  return { schema: 1, plan, gate, timingDigest: digest(JSON.stringify(timing)) };
}

export function acceptsArchivedTiming(archive, sample) {
  // A legacy timing artifact was published only after the independently verified original gate.
  return archive.schema === undefined || archive.timingDigest === digest(JSON.stringify(sample));
}

export function checkedHistoricalPlan(plan, run, repository) {
  const identity = plan?.identity;
  assert.equal(identity?.repository, repository, 'Foreign historical plan repository');
  const feature = run.event === 'pull_request';
  const event = identity.event;
  const workflow = identity.workflow;
  const actual = identity.actual_checkout;
  assert.equal(identity.schema_version, 1, 'Unknown checkout identity version');
  assert.equal(identity.identity_check, 'passed', 'Historical checkout was not verified');
  assert.equal(identity.regular_evidence, true, 'Historical checkout is not regular evidence');
  assert.equal(identity.validation_scope, 'full', 'Incomplete historical checkout scope');
  assert.match(actual, sha);
  assert.match(identity.tree, sha);
  assert.deepEqual(identity.run, {
    id: String(run.id), attempt: String(run.run_attempt),
    url: 'https://github.com/' + repository + '/actions/runs/' + run.id + '/attempts/' + run.run_attempt,
  }, 'Wrong historical plan run or attempt');
  assert.equal(identity.expected_commit, actual, 'Wrong expected historical checkout');
  assert.equal(event.name, run.event, 'Wrong historical event');
  assert.equal(workflow.path, run.path, 'Wrong historical workflow path');
  assert.equal(workflow.name, feature ? 'Feature CI' : 'Release GitHub Pages', 'Wrong historical workflow name');
  assert.equal(workflow.ref, repository + '/' + run.path + '@' + event.ref, 'Wrong historical workflow ref');
  assert.equal(workflow.sha, actual, 'Wrong historical workflow SHA');
  assert.equal(workflow.job, 'build', 'Historical plan must come from the build job');
  assert.ok(Array.isArray(identity.parents) && identity.parents.every(parent => sha.test(parent)), 'Invalid historical parents');
  if (feature) {
    assert.equal(event.classification, 'regular_pull_request');
    assert.match(identity.pr_number, /^[1-9][0-9]*$/);
    assert.equal(event.ref, 'refs/pull/' + identity.pr_number + '/merge');
    assert.ok(['opened', 'synchronize', 'reopened'].includes(event.action), 'Invalid historical PR action');
    assert.equal(identity.feature_head, run.head_sha);
    assert.match(identity.base, sha);
    assert.deepEqual(identity.parents, [identity.base, identity.feature_head]);
    assert.equal(new Set([actual, ...identity.parents]).size, 3, 'Invalid historical merge identity');
  } else {
    assert.equal(event.classification, 'release_candidate');
    assert.equal(event.ref, 'refs/heads/main');
    assert.equal(run.event, 'workflow_dispatch');
    assert.equal(actual, run.head_sha);
    assert.equal(run.run_attempt, 1);
    assert.deepEqual([identity.pr_number, identity.feature_head, identity.base], [null, null, null]);
  }
  assert.match(plan.build, checksum);
  const { cases, shardIds } = plan.inventory;
  assert.ok(Array.isArray(cases) && cases.length > 0 && cases.length <= 10_000, 'Invalid historical inventory');
  const ids = cases.map(test => {
    assert.ok(typeof test.id === 'string' && test.id && typeof test.file === 'string' && test.file.startsWith('tests/browser/') &&
      typeof test.project === 'string' && test.project && Array.isArray(test.title) && test.title.length > 0 &&
      test.title.every(part => typeof part === 'string') && test.expected === 'passed', 'Invalid historical test case');
    return test.id;
  });
  assert.equal(new Set(ids).size, ids.length, 'Duplicate historical case');
  assert.ok(Array.isArray(shardIds) && shardIds.length > 0 && shardIds.length <= 98 &&
    shardIds.every(shard => Array.isArray(shard) && shard.length > 0), 'Invalid historical shard plan');
  assert.deepEqual(sorted(shardIds.flat()), sorted(ids), 'Incomplete historical shard partition');
  return {
    identity: { ...identity, workflow: { ...workflow, job: feature ? 'integration' : 'prepare' } },
    binding: { schema: 3, build: plan.build, plan: digest(JSON.stringify(plan)), inventory: digest(JSON.stringify(cases)) },
    ids,
    counts: shardIds.map(shard => shard.length),
  };
}

export function assertHistoricalGate(gate, plan, run, repository) {
  const { identity, binding, counts } = checkedHistoricalPlan(plan, run, repository);
  assert.equal(gate?.complete, true, 'Historical gate did not complete');
  assert.deepEqual(gate.identity, identity, 'Wrong historical gate checkout');
  const { schema, build, inventory, plan: planHash } = gate;
  assert.deepEqual({ schema, build, inventory, plan: planHash }, binding, 'Wrong historical gate binding');
  assert.deepEqual(gate.shard_counts, counts, 'Incomplete historical gate shards');
  const suffix = run.id + '-' + run.run_attempt;
  const names = ['gov05-build-' + suffix, ...counts.map((_, i) => 'gov05-shard-' + suffix + '-' + (i + 1))];
  assert.deepEqual(sorted(Object.keys(gate.artifacts ?? {})), sorted(names), 'Incomplete historical artifact set');
  const ids = new Set();
  for (const { id, digest: hash } of Object.values(gate.artifacts)) {
    assert.ok(validId(id) && !ids.has(id) && typeof hash === 'string' &&
      /^sha256:[a-f0-9]{64}$/.test(hash), 'Invalid historical artifact provenance');
    ids.add(id);
  }
  return { identity, binding, counts };
}

function successfulStep(job, name) {
  const steps = job.steps?.filter(step => step.name === name);
  assert.ok(steps?.length === 1 && steps[0].status === 'completed' && steps[0].conclusion === 'success',
    'Missing successful historical step: ' + name);
}

function successfulJob(jobs, run, name, workflowName) {
  const matches = jobs.filter(job => job.name === name);
  assert.equal(matches.length, 1, 'Missing or duplicate historical job: ' + name);
  const [job] = matches;
  assert.ok(validId(job.id) && job.status === 'completed' && job.conclusion === 'success' &&
    job.run_id === run.id && job.run_attempt === run.run_attempt && job.head_sha === run.head_sha &&
    job.workflow_name === workflowName, 'Wrong or unsuccessful historical job: ' + name);
  return job;
}

export function checkHistoricalJobs(jobs, run, counts, requireArchive, requireTiming = false) {
  const feature = run.event === 'pull_request';
  const workflow = feature ? 'Feature CI' : 'Release GitHub Pages';
  const final = successfulJob(jobs, run, feature ? 'Tests, Typecheck, Build und Browser' : 'R1 candidate — full gate', workflow);
  successfulStep(final, gateStep);
  if (requireArchive) successfulStep(final, archiveStep);
  if (requireTiming) successfulStep(final, 'Verifizierte Browserlaufzeiten bereitstellen');
  const build = successfulJob(jobs, run, buildJob, workflow);
  successfulStep(build, 'Geprüften Build und Browserplan bereitstellen');
  successfulStep(build, 'Pflichtschritte und Identität bestätigen');
  const core = successfulJob(jobs, run, 'Prüfpipeline / Fachtests und Typecheck', workflow);
  successfulStep(core, 'Vollständige Fachtests und Typecheck');
  successfulStep(core, 'Pflichtschritte und Identität bestätigen');
  assert.equal(jobs.filter(job => job.name.startsWith(shardPrefix)).length, counts.length, 'Wrong historical shard job set');
  const ids = new Set([final.id, build.id, core.id]);
  assert.equal(ids.size, 3, 'Duplicate historical job ID');
  for (const [index] of counts.entries()) {
    const job = successfulJob(jobs, run, shardPrefix + (index + 1), workflow);
    assert.ok(!ids.has(job.id), 'Duplicate historical job ID');
    ids.add(job.id);
    successfulStep(job, 'Browsernachweis bereitstellen');
  }
}

export function historicalArtifact(artifacts, run, name, maxBytes) {
  const matches = artifacts.filter(artifact => artifact.name === name);
  assert.equal(matches.length, 1, 'Missing or duplicate historical artifact: ' + name);
  const [artifact] = matches;
  assert.ok(validId(artifact.id) && !artifact.expired && Date.parse(artifact.expires_at) > Date.now() &&
    artifact.workflow_run?.id === run.id && artifact.workflow_run?.head_sha === run.head_sha &&
    validId(artifact.size_in_bytes) && artifact.size_in_bytes <= maxBytes &&
    /^sha256:[a-f0-9]{64}$/.test(artifact.digest ?? ''), 'Invalid historical artifact: ' + name);
  return artifact;
}

export async function readHistoricalJson(get, artifact, name, maxBytes = maxPlanBytes, onlyEntry = true) {
  const buffer = await get('/actions/artifacts/' + artifact.id + '/zip', maxBytes);
  assert.equal(artifact.digest, 'sha256:' + digest(buffer), 'Historical archive digest mismatch');
  const directory = mkdtempSync(join(tmpdir(), 'gov08-history-'));
  try {
    const zip = join(directory, 'history.zip');
    writeFileSync(zip, buffer);
    const options = { encoding: 'utf8', maxBuffer: 2 * 1024 * 1024, timeout: 2000, stdio: ['ignore', 'pipe', 'pipe'] };
    const entries = execFileSync('unzip', ['-Z1', zip], options).trim().split('\n');
    assert.equal(entries.filter(entry => entry === name).length, 1, 'Missing or duplicate historical archive entry');
    if (onlyEntry) assert.deepEqual(entries, [name], 'Unexpected historical archive contents');
    return JSON.parse(execFileSync('unzip', ['-p', zip, name], options));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

export function historyApi(repository, token, signal) {
  return async (path, maxBytes = 0) => {
    const response = await fetch('https://api.github.com/repos/' + repository + path, {
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' }, signal,
    });
    assert.ok(response.ok, 'Historical Actions data unavailable: HTTP ' + response.status);
    if (!maxBytes) return response.json();
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks);
      size += value.length;
      if (size > maxBytes) {
        await reader.cancel();
        throw Error('Oversized historical archive');
      }
      chunks.push(value);
    }
  };
}

async function assertHistoricalCommit(get, identity) {
  const { actual_checkout: checkout, tree, parents } = identity;
  const commit = await get('/git/commits/' + checkout);
  assert.deepEqual({ sha: commit.sha, tree: commit.tree?.sha, parents: commit.parents?.map(parent => parent.sha) },
    { sha: checkout, tree, parents }, 'Original historical checkout object disagrees with the plan');
}

export async function loadHistoricalGate(get, run, repository, artifacts, allowLegacyPlan) {
  const attempt = '/actions/runs/' + run.id + '/attempts/' + run.run_attempt;
  const { jobs, total_count: total } = await get(attempt + '/jobs?per_page=100');
  assert.equal(jobs.length, total, 'Incomplete historical Actions jobs');
  const suffix = run.id + '-' + run.run_attempt;
  const archived = jobs.some(job => job.steps?.some(step => step.name === archiveStep));
  const hasArchive = artifacts.some(artifact => artifact.name === archiveName(suffix));
  const parallel = archived || hasArchive || jobs.some(job => job.name === buildJob || job.name.startsWith(shardPrefix));
  if (!parallel && !allowLegacyPlan) return null; // Original sequential R1.
  if (!archived && !hasArchive && allowLegacyPlan) {
    const build = historicalArtifact(artifacts, run, 'gov05-build-' + suffix, maxLegacyBytes);
    const plan = await readHistoricalJson(get, build, 'plan.json', maxLegacyBytes, false);
    const { counts } = checkedHistoricalPlan(plan, run, repository);
    checkHistoricalJobs(jobs, run, counts, false, true);
    await assertHistoricalCommit(get, plan.identity);
    return { plan };
  }
  const artifact = historicalArtifact(artifacts, run, archiveName(suffix), maxPlanBytes);
  const archive = await readHistoricalJson(get, artifact, 'historical-gate.json');
  assert.equal(archive.schema, 1, 'Unsupported historical gate archive version');
  assert.match(archive.timingDigest, checksum, 'Missing archived timing commitment');
  const { counts } = assertHistoricalGate(archive.gate, archive.plan, run, repository);
  checkHistoricalJobs(jobs, run, counts, true, allowLegacyPlan);
  await assertHistoricalCommit(get, archive.plan.identity);
  return archive;
}
