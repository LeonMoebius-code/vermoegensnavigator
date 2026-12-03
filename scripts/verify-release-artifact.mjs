import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertSame, json, requireThat, root, sealPath, site, validate, writeJson } from './release-artifact.mjs';

export function recordReleaseEvidence(gate, manifest, env) {
  const { identity } = gate;
  requireThat(gate.complete === true && gate.schema === 3 && gate.build === manifest.checksum &&
    identity.event.classification === 'release_candidate' && identity.event.ref === 'refs/heads/main' &&
    identity.event.name === 'workflow_dispatch' && identity.workflow.path === '.github/workflows/release-pages.yml' &&
    identity.workflow.name === 'Release GitHub Pages' && identity.workflow.job === 'prepare' &&
    identity.run.attempt === '1' && identity.workflow.sha === identity.actual_checkout &&
    manifest.provenance.sourceSha === identity.actual_checkout && manifest.provenance.workflow === identity.workflow.name &&
    manifest.provenance.runId === identity.run.id && manifest.provenance.runAttempt === identity.run.attempt,
    'Successful first-attempt release gate and candidate manifest required');
  const evidence = {
    schemaVersion: 1, kind: 'r1-release', sourceSha: identity.actual_checkout,
    gate: 'gov08-full-verify', gateResult: 'success', repository: identity.repository,
    runId: identity.run.id, runAttempt: identity.run.attempt, runUrl: identity.run.url, fullGate: gate, ...manifest,
  };
  writeJson(resolve(root, 'outputs/r1-release/evidence.json'), evidence);
  appendFileSync(env.GITHUB_STEP_SUMMARY, '## R1 release candidate\n\nSource: `' + evidence.sourceSha +
    '`\n\nParallel gate passed (one build, CP0A2 and full CP0B/Playwright inventory).\n\nSHA-256: `' + manifest.checksum +
    '`\n\nReview r1-evidence-' + evidence.runId + '-1 and r1-site-' + evidence.runId + '-1 before approving github-pages.\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  requireThat(process.env.R1_RELEASE !== 'true', 'Release evidence requires the verified full gate');
  const manifest = validate(site, process.env.EXPECTED_SOURCE_SHA || process.argv[2]);
  assertSame(manifest, json(sealPath));
  console.log('R1 artifact verified against the sealed build: ' + manifest.checksum);
}
