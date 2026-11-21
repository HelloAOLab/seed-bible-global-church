Seed Bible Scripture ontology review
Philippians 4:5 · Snapshot of November 21, 2026

Open the public guide at https://seed-reader.faithnet.io/architecture/ontology/
or unpack phil4-5-review.zip and run:

    python3 verify.py

No installation or account is required. The manifest lists SHA-256 digests of
the files in the small review pack. For the complete RDF test, download both
phil4-base.nt.gz and phil4-reading-candidates.nt.gz from the same directory as
this README, place them alongside verify.py and run:

    python3 verify.py --full-rdf

The file coverage.json records the two uncompressed SHA-256 values, Git blob
identifiers and triple counts. The additional check hashes each full graph,
checks its Git blob against chapter-delivery.json and checks that all 92 lines
of phil4-5-fragment.nt occur verbatim in the full reading graph. N-Triples
preserves each statement on its own line. chapter-delivery.json supplies the
named graph identifiers used by the source system.

Provenance and chronology

1. The nine word entries are an exact projection of the frozen Berean Greek word
   table used by Seed for this verse. phil4-5-greek.json includes the chapter
   packet digest, edition key and source revision. G1451 is the Strong's lemma
   identifier. Adv is the morphology code. The source edition, syntax alignment
   and textual variant register are separately versioned in the intake.

2. The candidate graph, independent review records and full N-Triples were
   recovered from commit a3f8b3cc4a95f43f3bb50a936fc3572003593532 of
   agentictrustlabs/skills, branch scripture/nt-supervised-20261119. The delivery
   receipt is pinned at 9d6b2ee9a8020eb75d44f1fe6e1c2e485c163ce1.
   Relevant paths are evaluations/bible-translation/discourse/deliveries/Phil.c4.json,
   evaluations/bible-translation/discourse/reading-candidates/Phil.c4.json,
   evaluations/bible-translation/discourse/reading-candidates/studies/Phil.c4/
   and ontology/graphdb/scripture.discourse-review/Phil.c4*.nt. All evidence
   required for the local checks is available on the public Seed site.

3. review-receipt.json is the canonical public receipt. Its SHA-256 is
   7920f61fcb2f2da4e8a1e1c046da73e6664c882faaf9faadfff8dc24743c5128.
   The file contains the recorded model, effort, method and hashed identifiers.
   review-batch.json is the exact Greek input content whose canonical bytes
   match batchSHA256. review-assessment.json contains the model's recorded
   assessment of that batch. Both are encoded as sorted, compact UTF-8 JSON
   plus a terminating newline. Options 20.1 and 20.2 are the two readings
   shown in the guide. independent-review-receipts.json indexes all 34 batches
   and also records whether their requests could be reconstructed. Raw private
   sessions and credentials are outside the public archive.

4. ask-core.json.gz and ask-detail.json.gz are the pair of compiled Philippians
   4 documents from the November 21 projection. Their uncompressed SHA-256 hashes
   match ask-compiled.json. The selected question and both option receipts are
   present in the detail document. At 14:46 UTC on November 21 the full book
   passed translation-store readback (philippians-book-delivery.json).
   At 14:50:26 UTC the production Ask database read back four core and four
   detail documents for Philippians. philippians-ask-live.json is the saved
   public receipt from skills commit 868c076a. ask-promoted-detail.json.gz
   contains the exact later chapter with book context. The core file has the
   same bytes in both releases. verify.py checks the two real sequences,
   including the promoted detail against the live receipt, both options against
   the earlier detail and the book revision against the translation-store
   receipt. john2-ask-receipt.json records a separate live projection for John 2.
   coverage.json and post-book-coverage.json preserve two dated NT checkpoints.

5. frozen-english.json is an extract of the original November 20 RBS-1
   Philippians public source study (agentictrustlabs/skills, branch
   translation/philippians-source-harness-20261120, file
   evaluations/bible-translation/source-publication/rbs-1-philippians-2026-11-20.json.gz).
   SHA-256 of the JSON string encoding of the English, prefixed with 0x, yields
   its writer textDigest. Seed's release uses a separate corpus commitment.
   seed-release.json is the original nt-440-213cbbaef14f release archive.
   seed-verse-proof.json is the exact verse commitment and Merkle path from
   that release, extracted with its corpus identifiers. verify.py checks the
   matching roots and leaf index. The Seed reader's verification feature checks
   the corpus credential signature and verse inclusion. The release archive is at
   evaluations/bible-translation/source-publication/rbs-1-releases/nt-440-213cbbaef14f.json.
   The full graph here was independently screened after that English was frozen.

6. usage-after-freeze.json preserves the selected target, search counts, returned
   examples, attribution, licences and source links from the signed edition's
   usage sidecar. It points to the larger public usage document. It records
   subsequent research, whose timing limits claims about why this English was
   chosen. Reviewers can inspect the original unresolved finding in
   frozen-english.json.

7. reviewer-calibration.json and reviewer-calibration-evidence.json.gz are the
   project's saved comparison of faster and slower Greek option screening.
   They identify the selected historical batches, the Greek number controls,
   the exact reviewer profiles and the decisions that disagreed. The separate
   English-writing results and prespecified protocol are available at
   https://seed-reader.faithnet.io/architecture/translation-memory/.

Attribution and reuse

The new Seed Bible review notes and case presentation are available under
Creative Commons Attribution 4.0, https://creativecommons.org/licenses/by/4.0/.
Credit Seed Bible, “Scripture ontology review, Philippians 4:5”, with the public
guide URL above and indicate any changes. Project-generated RDF and review
records carry the original named graph and commit identifiers in this pack.

The RBS-1 English comes from Seed Bible's rbs-translation.svc corpus, attributed
under CC BY 4.0 in its signed release. The frozen source catalogue credits the
NT examples to the public-domain Nestle 1904 Greek carried in the Berean source
tables. See https://berean.bible/licensing.htm.

The two additional Greek excerpts retain their source CC BY-SA 4.0 terms,
https://creativecommons.org/licenses/by-sa/4.0/. The excerpt file supplies
exact commit-pinned source URLs. The printed edition of Greek Daniel is
Septuaginta, ed. Henry Barclay Swete, Cambridge University Press, 1905, Vol. 3.
The digital text is from OpenGreekAndLatin/First1KGreek. The printed Plutarch is
Moralia, Vol. 4, ed. Frank Cole Babbitt, Harvard University Press / William
Heinemann, 1936 printing. The digital text is from PerseusDL/canonical-greekLit.
Passages are shortened to the windows returned by the search. Counts belong
to the indexed corpus and search method identified in that record.
