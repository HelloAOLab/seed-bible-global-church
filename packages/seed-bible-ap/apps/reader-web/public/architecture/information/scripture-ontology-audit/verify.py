#!/usr/bin/env python3
"""Repeat the November 2026 Scripture audit. See --help for optional source reads."""

import argparse
from collections import Counter, defaultdict
import gzip
import hashlib
import json
import os
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = "urn:skills:context:scripture"
RV = "https://skills.demo/scripture/review#"
SC = "https://skills.demo/scripture#"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def read_json(path):
    return json.loads(path.read_bytes())


def require(ok, message):
    if not ok:
        raise ValueError(message)


def inventory(skills):
    from rdflib import Graph, Namespace, RDF, URIRef

    review = Namespace(RV)
    root = skills / "ontology/graphdb"
    mirror = root / "scripture.source-evidence"
    manifest = read_json(mirror / "manifest.json")
    counts, languages, absent, type_counts, statuses = (Counter() for _ in range(5))
    review_books = defaultdict(set)
    for iri, meta in manifest["graphs"].items():
        raw = gzip.decompress((mirror / meta["file"]).read_bytes())
        require(sha(raw) == meta["sha256"], "File digest differs in " + iri)
        require(
            len(raw.splitlines()) == meta["triples"], "Line count differs in " + iri
        )
        if iri.startswith(ROOT + ":originals:"):
            graph = Graph().parse(data=raw, format="nt")
            for node, value in graph.subject_objects(review.orderedWords):
                words = json.loads(value)
                positions = [w["i"] for w in words]
                require(
                    positions == sorted(set(positions)) and min(positions) > 0,
                    str(node),
                )
                require(
                    len(list(graph.subjects(review.sourceEvidence, node))) == 1,
                    str(node),
                )
                counts["verses"] += 1
                counts["words"] += len(words)
                for w in words:
                    languages[w["lang"]] += 1
                    for field in ("form", "lang", "lemma", "parsing"):
                        absent[field] += int(not w.get(field))
                variant = graph.value(node, review.editionVariants)
                if variant:
                    counts["versesWithEditionReadings"] += 1
                    counts["variationUnits"] += len(json.loads(variant))
        elif iri.startswith(ROOT + ":discourse:reviews:archive:"):
            graph = Graph().parse(data=raw, format="nt")
            for s, cls in graph.subject_objects(RDF.type):
                type_counts[str(cls)] += 1
                review_books[str(cls)].add(iri.rsplit(":", 1)[1])
            for _, value in graph.subject_objects(review.status):
                statuses[str(value).removeprefix(RV + "status-")] += 1
        counts["verifiedFiles"] += 1
    classes = [
        RV + v
        for v in (
            "Review",
            "Unit",
            "Speech",
            "RoleAssertion",
            "ParticipantMention",
            "NarratorAside",
            "VerbUse",
            "FiniteVerbAccount",
            "ClauseLink",
            "EditionReading",
        )
    ] + [SC + "Predication"]
    recorded_examples = {}
    for row in read_json(root / "scripture.examples.json"):
        name = row["recordType"]
        if name in (
            "scripture:sourcebook",
            "scripture:discoursereview",
            "scripture:verseevidence",
            "scripture:passagefinding",
        ):
            rows = json.loads(row["json"])
            fields = Counter(k for item in rows for k in item)
            recorded_examples[name] = {
                "rows": len(rows),
                "fieldPopulation": dict(fields),
            }
    return {
        "manifestSHA256": sha((mirror / "manifest.json").read_bytes()),
        "edition": manifest["sourceEdition"],
        "totals": manifest["totals"],
        "checked": dict(counts),
        "missingTokenValues": dict(absent),
        "languages": dict(languages),
        "unpopulatedLoci": manifest["unstagedCanonicalLoci"],
        "recordTypes": recorded_examples,
        "explicitTypesInEightReviewGraphs": {
            v: {"subjects": type_counts[v], "books": sorted(review_books[v])}
            for v in classes
        },
        "reviewStatusEdgesInEightGraphs": dict(statuses),
    }


def normalize(rows):
    """Retain an RDF term's value, kind and language or datatype. Ignore row order."""
    return sorted(rows, key=lambda r: json.dumps(r, ensure_ascii=False, sort_keys=True))


def query_live(bundle, endpoint):
    import requests

    session = requests.Session()
    session.headers["Accept"] = "application/sparql-results+json"
    if os.environ.get("GRAPHDB_TOKEN"):
        session.headers["Authorization"] = "Bearer " + os.environ["GRAPHDB_TOKEN"]
    elif os.environ.get("GRAPHDB_USER"):
        session.auth = (os.environ["GRAPHDB_USER"], os.environ["GRAPHDB_PASSWORD"])
    for check in bundle["graphChecks"]:
        response = session.post(
            endpoint, data={"query": check["query"], "infer": "false"}, timeout=45
        )
        response.raise_for_status()
        actual = response.json()["results"]["bindings"]
        require(
            normalize(actual) == normalize(check["rows"]),
            check["id"] + ": live rows differ",
        )
        print(check["id"], len(actual), "live rows")


def publisher(bundle):
    import requests

    record = bundle["periodWriting"]
    response = requests.get(
        record["publicPartAPI"],
        headers={"Accept-Encoding": "gzip, deflate"},
        timeout=45,
    )
    response.raise_for_status()
    version = response.json()
    part, pin = version["part"], record["block"]
    manifest = requests.get(
        record["publicPartAPI"].rsplit("/", 1)[0],
        headers={"Accept-Encoding": "gzip, deflate"},
        timeout=45,
    )
    manifest.raise_for_status()
    work = manifest.json()["work"]
    manifest_part = next(
        p for p in work["manifest"]["content"]["parts"] if p["n"] == pin["part"]
    )
    require(
        work["signatureStatus"] == "verified"
        and work["license"] == record["claimSource"]["licence"],
        "Publisher signature report or licence changed",
    )
    require(
        part["commitment"] == manifest_part["commitment"]
        and manifest_part["root"] == pin["partRoot"]
        and part["corpus"]["corpusRoot"] == pin["partRoot"],
        "Part does not match manifest",
    )
    require(
        version["work"]["workRoot"] == pin["workRoot"]
        and version["work"]["version"] == pin["version"],
        "Part release changed",
    )
    require(
        work["release"]["releaseId"] == pin["releaseId"]
        and work["workRoot"] == pin["workRoot"],
        "Release changed",
    )
    require(
        part["root"] == pin["partRoot"] and part["n"] == pin["part"], "Part changed"
    )
    block = next(b for b in part["corpus"]["blocks"] if b["n"] == pin["block"])
    require(
        block["canonicalId"] == pin["canonicalId"]
        and block["commitment"]["value"] == pin["commitment"],
        "Block identity changed",
    )
    text = block["text"]
    require(sha(text.encode()) == pin["blockSHA256"], "Changed block text")
    excerpt = text[pin["fieldStart"] : pin["fieldEnd"]]
    span = record["claimSource"]["span"]
    require(span["unit"] == "unicode-codepoints", "Unknown source offset unit")
    quote = excerpt[span["start"] : span["end"]]
    require(
        sha(quote.encode()) == record["claimSource"]["quoteSHA256"].removeprefix("0x"),
        "Changed cited words",
    )
    print("Publisher release, part, block and source-quote digest match.")


def check_packet(bundle):
    t = bundle["translation"]
    require(
        t["modelCalls"] == 0
        and t["sourceRevision"] == bundle["inventory"]["edition"]["sha256"],
        "Translation source",
    )
    packets = t["packets"]
    require({p["locale"] for p in packets} == {"en-US", "es-419"}, "Target locales")
    require(
        {p["contractDigest"] for p in packets} == {t["contractDigest"]}
        and len({p["digest"] for p in packets}) == 2,
        "Packet digests",
    )
    require(
        any(
            o["status"] == "provisional" and o["values"] == [RV + "status-open"]
            for o in t["obligations"]
        ),
        "Participant obligation",
    )
    cases = {check["id"]: check["rows"] for check in bundle["graphChecks"]}
    require(
        cases["word-join"][0]["form"]["value"] == t["command"][0]["text"]
        and cases["word-join"][0]["parsing"]["value"] == t["command"][0]["morphology"],
        "Word join",
    )
    require(all(c["rows"] for c in bundle["graphChecks"]), "Empty graph evidence")
    roles = cases["speech-turn"]
    speakers = {
        r["cast"]["value"] for r in roles if r["slot"]["value"] == RV + "speaker"
    }
    audience = [r for r in roles if r["slot"]["value"] == RV + "addressee"]
    require(
        speakers == {t["speaker"]}
        and audience
        and all(
            r["status"]["value"] == t["addressee"] and "cast" not in r for r in audience
        ),
        "Greek voice records",
    )
    example = bundle["recordExamples"]["scripture:verseevidence"]
    require(
        [w["form"] for w in example["sourceWords"]]
        == [w["form"] for w in json.loads(cases["source-record"][0]["words"]["value"])],
        "Example word sequence",
    )
    require(
        {
            r["code"]["value"]
            for r in cases["controlled-values"]
            if r["scheme"]["value"] == RV + "Status"
        }
        == {"marked", "inferred", "open", "unmarked"},
        "Controlled status values",
    )
    fixture = bundle["writingsAndAdmissionReplay"]
    require(
        fixture["admissionFixture"]["acceptedForDrafting"] == ["word"]
        and fixture["offsetFixture"]["utf16Start"] == 3,
        "Admission or offset fixture",
    )

    print("Archived graph examples and English/Spanish input receipts agree.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--evidence", type=Path, default=HERE / "evidence.json")
    parser.add_argument(
        "--skills",
        type=Path,
        help="Skills checkout at the revision in evidence.json. Requires rdflib.",
    )
    parser.add_argument(
        "--ask",
        type=Path,
        help="Ask research checkout at the revision in evidence.json.",
    )
    parser.add_argument(
        "--graphdb",
        metavar="QUERY_ENDPOINT",
        help="Repeat read-only SPARQL checks. Requires requests and read access.",
    )
    parser.add_argument(
        "--publisher",
        action="store_true",
        help="Re-read the public period writing and check the cited words. Requires requests.",
    )
    parser.add_argument(
        "--schemas",
        type=Path,
        help="Directory with the archived T-box, C-box and publication receipt. Checks their hashes without dependencies.",
    )
    parser.add_argument(
        "--live-examples",
        action="store_true",
        help="Compare the public Skills example feed with the archived John 3:16 result. Requires requests.",
    )
    args = parser.parse_args()
    bundle = read_json(args.evidence)
    check_packet(bundle)
    if args.live_examples:
        import requests

        captured = bundle["graphChatCase"]
        resp = requests.get(
            captured["examplesEndpoint"],
            headers={"Accept-Encoding": "gzip, deflate"},
            timeout=30,
        )
        resp.raise_for_status()
        example = next(
            row
            for row in resp.json()["examples"]
            if row["recordType"] == "scripture:verseevidence"
        )
        names = sorted(row["name"] for row in json.loads(example["json"]))
        require(
            names == sorted(captured["verseExampleNames"]) and "John.3.16" not in names,
            "Skills example feed changed",
        )
        graph = next(
            c for c in bundle["graphChecks"] if c["id"] == "john-3-16-reachability"
        )["rows"][0]
        require(
            len(json.loads(graph["words"]["value"])) == 25
            and len(json.loads(graph["variants"]["value"])) == 1
            and graph["hasArchivedReviewUnit"]["value"] == "false",
            "John 3:16 source or review control",
        )
        print(
            "Public examples omit John 3:16; the named-graph receipt holds 25 Greek words and one variation unit."
        )
    if args.schemas:
        for record in bundle["schemaDownloads"].values():
            require(
                sha((args.schemas / record["file"]).read_bytes()) == record["sha256"],
                "Changed archive file " + record["file"],
            )
        print("T-box, C-box and original publication receipt hashes match.")
    if args.skills:
        require(
            inventory(args.skills) == bundle["inventory"], "Skills inventory differs"
        )
        files = read_json(args.skills / "ontology/graphdb/scripture.examples.json")
        records = {row["recordType"]: json.loads(row["json"]) for row in files}
        for kind, example in bundle["recordExamples"].items():
            require(example in records[kind], "Example projection differs for " + kind)
        prior = read_json(
            args.skills
            / "evaluations/bible-translation/source-publication/2026-11-18.json"
        )
        require(
            prior["translationInput"] == bundle["translation"],
            "Translation packet does not reproduce the release receipt",
        )
        print(
            "Verified the 80 published RDF files, original words, eight review graphs and four record types."
        )
    if args.ask:
        for sample in bundle["askSources"]:
            require(
                sha((args.ask / sample["file"]).read_bytes()) == sample["sha256"],
                sample["file"],
            )
        john = read_json(args.ask / bundle["askSources"][0]["file"])
        actual = next(r for r in john["studies"] if r["id"] == "stone")["reviewAdded"]
        require(
            all(actual[k] == v for k, v in bundle["askStone"]["trace"].items()),
            "John writer trace",
        )
        cases = read_json(args.ask / bundle["askSources"][1]["file"])["cases"]
        paul = next(r for r in cases if r["case"] == "paul")
        require(
            all(paul[k] == v for k, v in bundle["applicationCase"].items()),
            "Paul trace",
        )
        pesher = next(r for r in cases if r["case"] == "pesher")["claims"][0]
        require(
            pesher["sources"][0] == bundle["periodWriting"]["claimSource"],
            "Writings claim",
        )
        print("Ask study files, selected claims and writer trace match.")
    if args.graphdb:
        query_live(bundle, args.graphdb)
    if args.publisher:
        publisher(bundle)


if __name__ == "__main__":
    main()
