#!/usr/bin/env python3
"""THE ONTOLOGY TERMS THE VERSE EXPLORER SHOWS — built from the skills repo's Turtle, never typed by hand.

  python3 scripts/build-ontology-terms.py ~/skills/ontology apps/reader-web/public/ontology

Writes:
  terms.json        T-box (classes and properties: label, comment, subClassOf, subPropertyOf, domain, range) and
                    C-box (controlled values and concepts: the individuals of a declared vocabulary class, and the
                    theological concepts with their broader / related links), with the prefixes and the source record.
  abox/<xx>.json    A-box cards for the knowledge base's people, places and realia, sharded by the first two hex digits of
                    sha1(iri) so the reader fetches only the shard it needs: label, types, a short description, the
                    first mention, literal facts, links to other entities, authority cross-references (scheme, value,
                    match confidence and basis) and geometry.
  manifest.json     the source repo commit and the sha256 of every input file (what this build was made from).

A term USED by the data but declared nowhere stays absent here; the explorer shows it as "not declared in the T-box".
"""
import hashlib, json, re, subprocess, sys
from collections import defaultdict
from pathlib import Path
import rdflib
from rdflib.namespace import RDF, RDFS, OWL, SKOS

TBOX_FILES = ["scripture.ttl", "writings.ttl", "bible-translation.ttl", "agentic-trust/tbox.ttl"]
CBOX_FILES = ["scripture.kb/concepts.ttl", "agentic-trust/cbox.ttl", "scripture.data.ttl", "bible-translation.data.ttl"]
ABOX_FILES = ["scripture.kb/people.ttl", "scripture.kb/places.ttl", "scripture.kb/realia.ttl", "scripture.kb/other.ttl"]
PREFIXES = {
    "scr": "https://skills.demo/scripture#", "skb": "https://skills.demo/scripture/kb#",
    "skd": "https://skills.demo/scripture/discourse#", "btr": "https://skills.demo/bible-translation#",
    "wr": "https://skills.demo/writings#", "at": "https://agentictrustlabs.dev/ns/agentic-trust#",
    "dul": "http://www.ontologydesignpatterns.org/ont/dul/DUL.owl#", "geo": "http://www.opengis.net/ont/geosparql#",
    "skos": str(SKOS), "rdfs": str(RDFS), "owl": str(OWL), "xsd": "http://www.w3.org/2001/XMLSchema#",
}
SCHEMA_TYPES = {OWL.Class, RDFS.Class, OWL.ObjectProperty, OWL.DatatypeProperty, RDF.Property, OWL.AnnotationProperty,
                OWL.TransitiveProperty, OWL.SymmetricProperty, OWL.FunctionalProperty, OWL.InverseFunctionalProperty}
KIND = {OWL.Class: "class", RDFS.Class: "class", OWL.ObjectProperty: "object-property", OWL.DatatypeProperty: "datatype-property",
        RDF.Property: "property", OWL.AnnotationProperty: "annotation-property"}


def short(iri):
    s = str(iri)
    for p, ns in PREFIXES.items():
        if s.startswith(ns):
            return f"{p}:{s[len(ns):]}"
    return s


def text(g, s, *preds):
    for p in preds:
        for o in g.objects(s, p):
            if isinstance(o, rdflib.Literal) and (o.language in (None, "en")):
                return str(o)
    return None


def load(root, files):
    g = rdflib.Graph()
    for f in files:
        if (root / f).exists():
            g.parse(root / f, format="turtle")
    return g


def main(root, out):
    root, out = Path(root).expanduser(), Path(out)
    (out / "abox").mkdir(parents=True, exist_ok=True)
    tg = load(root, TBOX_FILES)
    terms = {}
    # T-box: every declared class and property
    for t in SCHEMA_TYPES:
        for s in tg.subjects(RDF.type, t):
            if not isinstance(s, rdflib.URIRef):
                continue
            e = terms.setdefault(short(s), {"box": "T", "kind": KIND.get(t, "property"), "iri": str(s)})
            if t in KIND and e["kind"] == "property":
                e["kind"] = KIND[t]
    for k, e in terms.items():
        s = rdflib.URIRef(e["iri"])
        e["label"] = text(tg, s, RDFS.label, SKOS.prefLabel)
        e["comment"] = text(tg, s, RDFS.comment, SKOS.definition)
        for name, p in (("subClassOf", RDFS.subClassOf), ("subPropertyOf", RDFS.subPropertyOf), ("domain", RDFS.domain), ("range", RDFS.range)):
            v = sorted({short(o) for o in tg.objects(s, p) if isinstance(o, rdflib.URIRef)})
            if v:
                e[name] = v
    classes = {e["iri"] for e in terms.values() if e["kind"] == "class"}
    # C-box: the individuals of a declared vocabulary class (natural gender values, scene boundary kinds, ...)
    for s, o in tg.subject_objects(RDF.type):
        if isinstance(s, rdflib.URIRef) and str(o) in classes and short(s) not in terms:
            terms[short(s)] = {"box": "C", "kind": "value", "iri": str(s), "type": [short(o)],
                               "label": text(tg, s, RDFS.label, SKOS.prefLabel), "comment": text(tg, s, RDFS.comment, SKOS.definition)}
    # C-box: the theological concepts, and every SKOS concept of a declared scheme (natural gender, scene boundary kinds …)
    cg = load(root, CBOX_FILES)
    S = rdflib.Namespace(PREFIXES["scr"])
    for s in set(cg.subjects(RDF.type, SKOS.Concept)):
        if isinstance(s, rdflib.URIRef) and short(s) not in terms:
            terms[short(s)] = {"box": "C", "kind": "value", "iri": str(s), "type": sorted(short(o) for o in cg.objects(s, RDF.type) if o != SKOS.Concept),
                               "label": text(cg, s, SKOS.prefLabel, RDFS.label), "comment": text(cg, s, SKOS.definition, RDFS.comment),
                               **({"scheme": sorted(short(o) for o in cg.objects(s, SKOS.inScheme))} if any(True for _ in cg.objects(s, SKOS.inScheme)) else {})}
    for s in set(cg.subjects(RDF.type, S.TheologicalConcept)):
        if not isinstance(s, rdflib.URIRef):
            continue
        e = {"box": "C", "kind": "concept", "iri": str(s), "type": sorted(short(o) for o in cg.objects(s, RDF.type)),
             "label": text(cg, s, RDFS.label), "comment": text(cg, s, S.conceptDefinition, RDFS.comment)}
        for name, p in (("broader", S.broaderConcept), ("related", S.relatedConcept)):
            v = sorted({short(o) for o in cg.objects(s, p)})
            if v:
                e[name] = v
        lits = defaultdict(list)
        for p, o in cg.predicate_objects(s):
            if isinstance(o, rdflib.Literal) and p not in (RDFS.label, S.conceptDefinition):
                lits[short(p)].append(str(o))
        if lits:
            e["facts"] = {k: sorted(v)[:12] for k, v in lits.items()}
        terms[short(s)] = e
    # A-box: the knowledge base's entities, sharded
    ag = load(root, ABOX_FILES)
    shards = defaultdict(dict)
    xrefs, geoms = defaultdict(list), {}
    for s in ag.subjects(RDF.type, S.AuthorityXref):
        rec = {short(p): str(o) for p, o in ag.predicate_objects(s) if p != RDF.type}
        m = re.match(r".*xref-(.+)-[^-]+$", str(s))
        if m:
            xrefs[PREFIXES["skb"] + m.group(1)].append({
                "scheme": rec.get("scr:xrefScheme"), "value": rec.get("scr:xrefValue"), "relation": rec.get("scr:xrefRelation"),
                "confidence": float(rec["scr:matchConfidence"]) if rec.get("scr:matchConfidence") else None, "basis": rec.get("scr:matchBasis")})
    for s, o in ag.subject_objects(rdflib.URIRef(PREFIXES["geo"] + "asWKT")):
        geoms[str(s)] = str(o)
    for s in set(ag.subjects(RDF.type, None)):
        if not isinstance(s, rdflib.URIRef):
            continue
        types = sorted(short(o) for o in ag.objects(s, RDF.type))
        if any(t in ("scr:AuthorityXref", "geo:Geometry") for t in types):
            continue
        card = {"iri": str(s), "type": types, "label": text(ag, s, RDFS.label), "brief": text(ag, s, S.briefDescription)}
        facts, links = defaultdict(list), defaultdict(list)
        for p, o in ag.predicate_objects(s):
            if p in (RDF.type, RDFS.label, S.briefDescription):
                continue
            if isinstance(o, rdflib.Literal):
                facts[short(p)].append(str(o))
            elif str(o) in geoms:
                card["wkt"] = geoms[str(o)]
            elif str(o).startswith(PREFIXES["skb"]):
                links[short(p)].append(short(o))
        if facts:
            card["facts"] = {k: sorted(v)[:8] for k, v in facts.items()}
        # a person's name forms are many and dull: counted, not listed
        if links.get("scr:hasNameForm"):
            card["nameForms"] = len(links.pop("scr:hasNameForm"))
        if links:
            card["links"] = {k: sorted(set(v))[:24] for k, v in links.items()}
        if xrefs.get(str(s)):
            card["xrefs"] = xrefs[str(s)]
        shards[hashlib.sha1(short(s).encode()).hexdigest()[:2]][short(s)] = card
    for k, v in shards.items():
        (out / "abox" / f"{k}.json").write_text(json.dumps(v, ensure_ascii=False, separators=(",", ":")))
    (out / "terms.json").write_text(json.dumps({"prefixes": PREFIXES, "terms": terms}, ensure_ascii=False, separators=(",", ":")))
    commit = subprocess.run(["git", "-C", str(root), "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip() or None
    inputs = {f: hashlib.sha256((root / f).read_bytes()).hexdigest() for f in TBOX_FILES + CBOX_FILES + ABOX_FILES if (root / f).exists()}
    counts = {"T": sum(1 for e in terms.values() if e["box"] == "T"), "C": sum(1 for e in terms.values() if e["box"] == "C"),
              "A": sum(len(v) for v in shards.values()), "shards": len(shards)}
    (out / "manifest.json").write_text(json.dumps({"schema": "seed-ontology-terms/1", "source": {"repo": "skills", "commit": commit, "inputs": inputs},
                                                   "counts": counts, "abox": "abox/<first two hex of sha1(curie)>.json"}, indent=1))
    print(json.dumps(counts))


main(*sys.argv[1:3])
