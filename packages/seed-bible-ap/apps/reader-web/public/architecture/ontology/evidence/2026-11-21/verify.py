#!/usr/bin/env python3
"""Check the Seed Bible Philippians 4:5 evidence in this directory using Python 3."""
import gzip
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent


def read(name):
    return json.loads((ROOT / name).read_bytes())


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def check(ok, message):
    if not ok:
        raise ValueError(message)


def main():
    manifest = read("manifest.json")
    for name, sha in manifest["files"].items():
        check(digest((ROOT / name).read_bytes()) == sha, "File differs: " + name)
    delivery = read("chapter-delivery.json")
    coverage = read("coverage.json")
    q = read("phil4-5-question.json")["question"]
    words = read("phil4-5-greek.json")["words"]
    check(words[q["focus"]] == ["ἐγγύς", "G1451", "Adv"], "The Greek anchor differs")
    check(q["status"] == "open", "The recorded Greek question has changed")
    evidence = {q["id"], *(q["id"] + "-" + o["value"] for o in q["options"])}
    fragment = (ROOT / "phil4-5-fragment.nt").read_bytes().splitlines()
    subjects = {line.split(b"> ", 1)[0][1:].decode() for line in fragment}
    check(evidence <= subjects, "The RDF fragment omits the question or a reading")
    check(len(fragment) == coverage["phil4"]["fragmentTriples"], "The RDF excerpt differs")

    reviewed = read("review-receipt.json")
    check(digest((ROOT / "review-batch.json").read_bytes()) == reviewed["batchSHA256"], "Batch input differs")
    check(digest((ROOT / "review-assessment.json").read_bytes()) == reviewed["responseSHA256"], "Assessment differs")
    assessment = {o["id"]: o for o in read("review-assessment.json")}
    archive = read("independent-review-receipts.json")
    batches = [b for c in archive["cases"].values() for b in c["batches"]]
    stored = next(b for b in batches if b["batchSHA256"] == reviewed["batchSHA256"])
    check(all(stored[k] == v for k, v in reviewed.items()), "Receipt differs from the chapter archive")
    check(len(batches) == 34, "Chapter review batch count differs")
    compiled = read("ask-compiled.json")
    documents = {}
    for part in ("core", "detail"):
        raw = gzip.decompress((ROOT / ("ask-" + part + ".json.gz")).read_bytes())
        check(digest(raw) == compiled["documents"]["Phil.4." + part], "Ask document differs: " + part)
        documents[part] = json.loads(raw)
    detail = documents["detail"]["reviewedMeaning"]
    check(detail["translationRevision"] == delivery["translationStore"]["revision"], "Ask used another translation-store revision")
    book = read("philippians-book-delivery.json")["translationStore"]
    check(book["chapter"] == "Phil.book" and book["exactReadback"] and book["rows"] == 104 and book["records"] == 169,
          "The whole-Philippians translation-store receipt differs")
    found = next(r for r in detail["verses"]["Phil.4.5"]["records"] if r["id"] == q["id"])
    ask_options = {o["value"]: o for o in found["options"]}
    check(set(ask_options) == {o["value"] for o in q["options"]}, "Ask changed the set of readings")
    release = read("philippians-ask-live.json")
    promoted = read("ask-promoted-manifest.json")
    check(release["exactReadback"] and len(release["documents"]) == 8 and len(release["scopes"]) == 4,
          "The book has no complete live Ask delivery receipt")
    promoted_raw = gzip.decompress((ROOT / "ask-promoted-detail.json.gz").read_bytes())
    check(digest(promoted_raw) == promoted["documents"]["Phil.4.detail"] == release["documents"]["Phil.4.detail"],
          "The promoted Ask detail differs")
    check(compiled["documents"]["Phil.4.core"] == promoted["documents"]["Phil.4.core"] == release["documents"]["Phil.4.core"],
          "The promoted Ask core differs")
    live = json.loads(promoted_raw)["reviewedMeaning"]
    check(live["bookRevision"] == book["revision"] and live["bookGraphSHA256"] == book["graphHash"],
          "The live Ask detail used another book revision")
    live_question = next(r for r in live["verses"]["Phil.4.5"]["records"] if r["id"] == q["id"])
    check({o["value"]: o for o in live_question["options"]} == ask_options, "Book promotion changed a reading")
    for option in q["options"]:
        by = option["reviewedBy"]
        response = assessment[by["optionId"]]
        check(digest((ROOT / "review-receipt.json").read_bytes()) == by["receiptSHA256"], "Option points to another receipt")
        check(by["model"] == reviewed["provider"] and by["effort"] == reviewed["effort"], "Reviewer attribution differs")
        check(option["screening"] == response["verdict"] and option["screenEvidence"] == response["evidence"], "Option assessment differs")
        check(set(response["evidence"]) <= words.keys(), "An evidence anchor is missing")
        ask = ask_options[option["value"]]
        check(ask["reviewedBy"] == by and ask["screening"] == response["verdict"], "Ask changed the screening receipt")

    frozen = read("frozen-english.json")
    usage = read("usage-after-freeze.json")
    text_digest = "0x" + digest(json.dumps(frozen["text"], ensure_ascii=False).encode())
    check(text_digest == frozen["textDigest"] == usage["textDigest"], "The historical English differs")
    check(usage["stage"] == "after-text-freeze", "Usage research timing differs")
    seed = read("seed-release.json")["seedVerification"]
    proof = read("seed-verse-proof.json")
    check(seed["attestation"]["credentialSubject"]["corpusRoot"] == proof["corpusRoot"] == seed["corpus"]["root"],
          "The Seed proof refers to another signed edition")
    check(proof["verse"]["leaf"] == proof["proof"]["leaf"], "Verse proof index differs")
    print("Verified the Greek word, both screened readings, the review input and output, the compiled and promoted Ask records and the frozen English digest.")
    print("The saved verse proof refers to the same root as the archived Seed credential.")

    if "--full-rdf" in sys.argv:
        for name, graph in coverage["phil4"]["graphs"].items():
            data = gzip.decompress((ROOT / name).read_bytes())
            lines = data.splitlines()
            check(digest(data) == graph["uncompressedSHA256"], "RDF SHA-256 differs: " + name)
            git_blob = hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()
            check(git_blob == delivery["rdfBlobs"][graph["sourcePath"]], "RDF Git blob differs: " + name)
            check(len(lines) == graph["triples"], "RDF triple count differs: " + name)
            if name == "phil4-reading-candidates.nt.gz":
                check(set(fragment) <= set(lines), "The excerpt is absent from the complete graph")
        print("Both complete RDF graphs match their delivery receipt. Every excerpt triple appears in the candidate graph.")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, OSError, StopIteration) as exc:
        sys.exit("Verification failed: " + str(exc))
