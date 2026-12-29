// Run with tsx and the path to a Skills checkout with its workspace dependencies installed.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.argv[2];
if (!root) throw Error('Usage: tsx replay-adapters.mts /path/to/skills');
const loadSource = (name: string) => import(pathToFileURL(resolve(root, 'packages/translation-orchestration/src', name + '.ts')).href);
const { projectWritingsOriginal, anchorWritingsQuote } = await loadSource('writings-source');
const { admitCanonicalEvidence } = await loadSource('evidence-policy');
const { commitJson } = await loadSource('record');
const bundle = JSON.parse(readFileSync(new URL('./evidence.json', import.meta.url), 'utf8'));
const item = bundle.periodWriting;
const response = await fetch(item.publicPartAPI, { headers: { 'accept-encoding': 'gzip, deflate' } });
assert.ok(response.ok);
const part = (await response.json()).part;
const block = part.corpus.blocks.find((b: { n: number }) => b.n === item.block.block);
assert.equal(createHash('sha256').update(block.text).digest('hex'), item.block.blockSHA256);
const original = Array.from<string>(block.text).slice(item.block.fieldStart, item.block.fieldEnd).join('');
const row = { original, locator: item.claimSource.locator, originalLang: item.claimSource.language,
  licence: item.claimSource.licence, originalSource: item.block.url };
const projected = projectWritingsOriginal(item.claimSource.edition, row);
assert.deepEqual(projectWritingsOriginal(item.claimSource.edition, { ...row, english: 'target-side test value' }), projected);
const anchor = anchorWritingsQuote(projected, original);
const sentinel = projectWritingsOriginal('offset-fixture', { locator: '1', original: '𐤀 אב', originalLang: 'heb' });
const marker = anchorWritingsQuote(sentinel, 'אב');
assert.equal(marker.start, 3);
const markerCodepoints = [...sentinel.original.text.slice(0, marker.start)].length;
assert.equal(markerCodepoints, 2);

function fixture(id: string, origin: string, review: string, content: unknown) {
  return { id, origin, review, content, contentDigest: commitJson(content), revision: 'audit-fixture/1',
    lineage: 'audited', permissions: ['source-analysis','drafting','diagnostics'], dependencies: [] };
}
const records = [
  fixture('word', 'original', 'source-verified', bundle.translation.command[0].text),
  fixture('review', 'scholarship', 'model-proposed', bundle.translation.addressee),
  fixture('modern', 'modern-bible', 'source-verified', 'target-language diagnostic fixture'),
];
const evidence = admitCanonicalEvidence('drafting', records.map(r => r.id), records);
const diagnostic = admitCanonicalEvidence('diagnostics', ['modern'], records);
const accepted = evidence.accepted.map((r: { id: string }) => r.id);
const diagnosticIds = diagnostic.accepted.map((r: { id: string }) => r.id);
assert.deepEqual(accepted, ['word']);
assert.deepEqual(diagnosticIds, ['modern']);
console.log(JSON.stringify({
  checks: 'real writings projection of one public block; synthetic evidence-policy and Unicode offset fixtures',
  writingsProjection: {
    releaseId: item.block.releaseId, locator: row.locator, language: projected.source.language,
    sourceRevision: projected.source.revision, tokenCount: projected.source.units[0].tokens.length,
    targetFieldExcluded: true, offsetUnit: projected.original.offsetUnit,
    wholeFieldSpan: { start: anchor.start, end: anchor.end },
  },
  offsetFixture: { text: sentinel.original.text, quote: 'אב', codePointStart: markerCodepoints, utf16Start: marker.start },
  admissionFixture: { acceptedForDrafting: accepted, acceptedForDiagnostics: diagnosticIds,
    rejectedForDrafting: evidence.rejected },
  modelCalls: 0,
}, null, 2));
