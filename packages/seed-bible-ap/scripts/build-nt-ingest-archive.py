"""Recreate the historical Seed Reader downloads from the Skills Git archive and final run directory.

Usage: python3 scripts/build-nt-ingest-archive.py SKILLS_CHECKOUT NT_SUPERVISED_RUN
Checks reviewed N-Triples against the final GraphDB readbacks and the Git blobs recorded at release.
"""
import argparse
import collections
import datetime
import gzip
import hashlib
import json
import subprocess
import zipfile
from pathlib import Path

REV = "d30ac5874878a5dd40cabd6d4eae725a1a1c4a36"
NOV18 = "5fb5d6ee"
DISC = "evaluations/bible-translation/discourse"
MIRRORS = "ontology/graphdb/scripture.discourse-review"
SOURCE = "ontology/graphdb/scripture.source-evidence"
MANIFEST = "b308060b46b29a7cad27e65fc4779f49cd7147d4da773142cb94cc2d244188f5"
INDEX = "7e9a5de1b65119041f7be8448eceba7c81bd57495fb7855f44bfcc62aba8e17d"
OUT = Path(__file__).resolve().parents[1] / "apps/reader-web/public/architecture/ingest-ontology"
NAMES = dict(zip(
    "Matt Mark Luke John Acts Rom 1Cor 2Cor Gal Eph Phil Col 1Thess 2Thess 1Tim 2Tim Titus Phlm Heb Jas 1Pet 2Pet 1John 2John 3John Jude Rev".split(),
    "Matthew|Mark|Luke|John|Acts|Romans|1 Corinthians|2 Corinthians|Galatians|Ephesians|Philippians|Colossians|1 Thessalonians|2 Thessalonians|1 Timothy|2 Timothy|Titus|Philemon|Hebrews|James|1 Peter|2 Peter|1 John|2 John|3 John|Jude|Revelation".split("|"), strict=True))
args = argparse.ArgumentParser(description=__doc__)
args.add_argument("skills", type=Path)
args.add_argument("run", type=Path)
args = args.parse_args()


def git(*arguments):
    return subprocess.check_output(["git", "-C", args.skills, *arguments])


def blob(path, rev=REV):
    return git("show", f"{rev}:{path}")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def check(condition, message):
    if not condition:
        raise ValueError(message)


def put(z, path, data):
    entry = zipfile.ZipInfo(path, (2026, 11, 24, 16, 17, 4))
    entry.compress_type = zipfile.ZIP_DEFLATED
    entry.external_attr = 0o644 << 16
    z.writestr(entry, data, compresslevel=5)


def write_json(path, obj):
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n")


history = {}
story = {}
for line in git("log", "--reverse", "--raw", "--no-renames", "--no-abbrev", "--format=@%ct %H",
                REV, "--", "ontology/scripture.discourse", MIRRORS, f"{DISC}/deliveries", f"{DISC}/ask-deliveries").decode().splitlines():
    if line.startswith("@"):
        ts, commit = line[1:].split()
        stamp = datetime.datetime.fromtimestamp(int(ts), datetime.timezone.utc).isoformat().replace("+00:00", "Z")
    elif line.startswith(":"):
        metadata, path = line.split("\t")
        git_blob = metadata.split()[3]
        history.setdefault((path, git_blob), {"at": stamp, "commit": commit})
        if path.startswith("ontology/scripture.discourse/"):
            story.setdefault(path, stamp)


def blob_id(data):
    return hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest()


def recorded(path, data):
    return history[(path, blob_id(data))]


corpus_bytes = blob(f"{DISC}/deliveries/corpora/{MANIFEST}.json")
corpus = json.loads(corpus_bytes)
(OUT / "corpus-receipt.json").write_bytes(corpus_bytes)
plan = json.loads(blob(f"{DISC}/supervised-checks/nt-corpus-plan.json"))
originals = json.loads(blob(f"{SOURCE}/manifest.json", NOV18))
index_path = f"{SOURCE}/nt-index/{INDEX}"
index = json.loads(blob(f"{index_path}/manifest.json"))
readback_bytes = blob(f"{index_path}/readback.json")
index_readback = json.loads(readback_bytes)
(OUT / "source-index-readback.json").write_bytes(readback_bytes)
proofs = {}
for path in (args.run / "ask/final-graph-checks").glob("*.json"):
    proof = json.loads(path.read_bytes())
    proofs[proof["expected"]["graph"]] = proof
used_graphs = set()


def reviewed(z, graph, expected_blob=None):
    proof = proofs[graph]
    expected = proof["expected"]
    path = expected["path"]
    data = (args.skills / path).read_bytes()
    check(graph not in used_graphs and sha(data) == expected["sha256"], graph)
    check(blob_id(data) == expected["gitBlob"] and expected_blob in (None, expected["gitBlob"]), path)
    check(data.count(b"\n") == proof["explicitStatements"], path)
    put(z, f"review/{Path(path).name}", data)
    used_graphs.add(graph)
    return {**expected, "statements": proof["explicitStatements"], **history[(path, expected["gitBlob"])]}


def original(z, graph):
    meta = originals["graphs"][graph]
    data = blob(f"{SOURCE}/{meta['file']}", NOV18)
    check(sha(gzip.decompress(data)) == meta["sha256"], meta["file"])
    put(z, f"nov18/{meta['file']}", data)
    return {"graph": graph, **meta}


books = []
for book, name in NAMES.items():
    scope = plan["coverageByBook"][book]
    item = {"id": book, "name": name, "scope": scope, "firstStoryRdf": story[f"ontology/scripture.discourse/{book}.ttl"], "chapters": []}
    with zipfile.ZipFile(OUT / f"{book}.zip", "w") as z:
        item["originals"] = original(z, f"urn:skills:context:scripture:originals:{book}")
        archive = f"urn:skills:context:scripture:discourse:reviews:archive:{book}"
        if archive in originals["graphs"]:
            item["earlyReview"] = original(z, archive)
        for n in range(1, scope["chapters"] + 1):
            ref = f"{book}.{n}"
            path = f"{DISC}/deliveries/{book}.c{n}.json"
            data = blob(path)
            d = json.loads(data)
            final = corpus["chapters"][ref]
            check(sha(data) == final["deliverySHA256"] and d["packet"] == final["packet"], ref)
            tr = d["translationStore"]
            check(tr["exactReadback"] and tr["revision"] == final["translationRevision"], ref)
            put(z, f"receipts/{book}.c{n}.json", data)
            row = {"chapter": n, "packet": d["packet"], "receipt": recorded(path, data), "translationRevision": tr["revision"],
                   "questions": d["interpretationQuestions"], "readings": d["candidateReadings"], "coverage": d["sourceCoverage"]}
            for mirror, git_id in d["rdfBlobs"].items():
                candidate = mirror.endswith(".reading-candidates.nt")
                graph = d["readingGraph"] if candidate else tr["graph"]
                row["candidate" if candidate else "analysis"] = reviewed(z, graph, git_id)
            graph = index["root"] + ":" + ref
            meta = index["chapters"][graph]
            compressed = blob(f"{SOURCE}/{meta['file']}")
            check(sha(gzip.decompress(compressed)) == meta["sha256"] == index_readback["explicitRdfReadback"][graph]["sha256"], graph)
            check(meta["counts"]["verses"] == tr["rows"], ref)
            put(z, f"source-index/{ref}.nt.gz", compressed)
            row["index"] = {"graph": graph, **meta}
            item["chapters"].append(row)
        if scope["chapters"] > 1:
            data = (args.run / book / "book-delivery.json").read_bytes()
            t = json.loads(data)["translationStore"]
            item["reconciliation"] = reviewed(z, t["graph"])
            check(t["exactReadback"] and t["graphHash"] == item["reconciliation"]["sha256"], book)
            put(z, "receipts/book-translation.json", data)
        path = f"{DISC}/ask-deliveries/{book}.json"
        data = blob(path)
        ask = json.loads(data)
        check(ask["exactReadback"] and len(ask["documents"]) == scope["chapters"] * 2, book)
        item["ask"] = {**recorded(path, data), "projection": ask["projection"], "documents": len(ask["documents"])}
        put(z, "receipts/book-ask.json", data)
        put(z, "receipts/source-pins.json", json.dumps(index["pins"], indent=2).encode())
        put(z, "receipts/ledger.json", json.dumps(item, indent=2).encode())
    books.append(item)
chapter_totals = collections.Counter()
for b in books:
    for c in b["chapters"]:
        chapter_totals.update(readings=c["readings"], verbs=c["coverage"]["predications"],
                              rdf=c["analysis"]["statements"] + c["candidate"]["statements"])
check(chapter_totals == {"readings": corpus["totals"]["candidateReadings"], "verbs": corpus["totals"]["predications"],
                         "rdf": corpus["totals"]["chapterRdfStatements"]}, "Corpus totals differ")
check(len(used_graphs) == 543 and sum(b.get("reconciliation", {}).get("statements", 0) for b in books) == corpus["totals"]["bookRdfStatements"], "Book readbacks differ")
write_json(OUT / "ledger.json", {"skillsCommit": REV, "timezone": "UTC", "sourceIndexVerifiedAt": index_readback["verifiedAt"],
                                   "corpusReceiptArchivedAt": recorded(f"{DISC}/deliveries/corpora/{MANIFEST}.json", corpus_bytes)["at"], "books": books})

with zipfile.ZipFile(OUT / "ontology-and-receipts.zip", "w") as z:
    for path in ["ontology/scripture.ttl", "ontology/scripture.review.ttl", f"{SOURCE}/domain-vocabulary.nt.gz",
                 f"{SOURCE}/domain-data.nt.gz", f"{SOURCE}/manifest.json", "evaluations/bible-translation/source-publication/2026-11-18.json"]:
        put(z, "nov18/" + Path(path).name, blob(path, NOV18))
    revisions = ["ff44ebc2", "6fe23095", "c5efe837", "89d0dea5", "29af98eb", "75109405", "4928e25c",
                 "9d2bf3ea", "5e86721a", "620967a4", "8b9e692a", NOV18, "5e132526", "363807ac",
                 "27c15542", "c6755166", REV, "bd7ddf0f"]
    put(z, "milestones.txt", git("show", "-s", "--date=iso-strict", "--format=%H%nCommit time %cI%n%s%n%b", *revisions))
    for path in ["docs/bible-translation/source-obligations-v1.md", "evaluations/bible-translation/taxonomy/passage-forms.json"]:
        put(z, "earlier/" + Path(path).name, blob(path))
    for path in ["ontology/scripture.review.ttl", "ontology/scripture.source-evidence/source-index.ttl", "ontology/scripture.source-evidence/domain-data.ttl",
                 f"{MIRRORS}/schema.nt", f"{index_path}/manifest.json", f"{index_path}/catalog.nt.gz", f"{index_path}/readback.json",
                 f"{DISC}/supervised-checks/nt-corpus-plan.json", "docs/bible-translation/nt-ontology-intake.md", "docs/bible-translation/nt-meaning-pilot-2026-11-19.md",
                 "docs/bible-translation/philippians-meaning-pilot-2026-11-19.md", "ontology/scripture.CHANGELOG.md"]:
        put(z, "final/" + Path(path).name, blob(path))
print(f"Verified {len(books)} books, {len(corpus['chapters'])} chapters and {len(used_graphs)} review graphs.")
