"""Render the book ledger and downloads from a verified relationship release."""
import argparse
import csv
from html import escape
import json
from pathlib import Path
import shutil
import zipfile

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("skills",type=Path)
    ap.add_argument("revision")
    ap.add_argument("release",type=Path)
    args=ap.parse_args()
    src=args.release
    cfg=args.skills/"evaluations/bible-translation/relationship-audit"
    public=Path(__file__).resolve().parents[1]/"apps/reader-web/public/architecture/ingest-ontology"
    out=public/"relationships"
    out.mkdir(parents=True,exist_ok=True)
    m=json.loads((src/"manifest.json").read_bytes())
    pub=json.loads((src/"publication.json").read_bytes())
    check=json.loads((src/"verification.json").read_bytes())
    c=m["counts"]
    if len(pub["graphs"])!=len(m["graphs"]) or check["greekOnlyReplayBooks"]!=len(m["books"]):
        raise ValueError("Incomplete readback or source-only verification")
    repo="https://github.com/agentictrustlabs/skills/blob/"+args.revision+"/"
    for name in ("manifest.json","publication.json","verification.json","live-queries.json","review-queue.csv.gz"):
        shutil.copyfile(src/name,out/name)
    for name in ("methods.tsv","kinds.tsv"):
        shutil.copyfile(cfg/name,out/name)
    for f in (cfg/"queries").glob("*.rq"): shutil.copyfile(f,out/f.name)
    with zipfile.ZipFile(out/"nt-relationship-rdf.zip","w",compression=zipfile.ZIP_DEFLATED,compresslevel=5) as archive:
        for file in sorted(src.iterdir()):
            if file.is_file(): archive.write(file,file.name)
        for name in ("methods.tsv","kinds.tsv","passages.tsv","situations.tsv","disciple-readings.tsv","groundings.tsv","runs.tsv"):
            archive.write(cfg/name,"method/"+name)
        for file in sorted((cfg/"queries").glob("*.rq")): archive.write(file,"queries/"+file.name)
        archive.write(args.skills/"docs/bible-translation/relationship-ingest.md","README.md")
    rows=[]
    order="Matt Mark Luke John Acts Rom 1Cor 2Cor Gal Eph Phil Col 1Thess 2Thess 1Tim 2Tim Titus Phlm Heb Jas 1Pet 2Pet 1John 2John 3John Jude Rev".split()
    for book in order:
        b=m["books"][book]["counts"]
        name=book+"-greek.nt.gz"
        shutil.copyfile(src/name,out/name)
        rows.append(f'<tr><th scope="row">{book}</th><td>{b["words"]:,}</td><td>{b["pronounTokens"]:,}</td><td>{b.get("pronoun-open",0):,}</td><td>{b["roleAssignments"]:,}</td><td>{b.get("pairCandidates",0):,}</td><td><a href="{name}" download>Greek RDF</a></td></tr>')
    methods=[]
    with (cfg/"methods.tsv").open() as f:
        for row in csv.DictReader(f,delimiter="\t"):
            title=escape(row["method"].replace("-"," ").capitalize())
            methods.append(f'<details><summary>{title} · {escape(row["layer"])}</summary><dl><dt>Input</dt><dd>{escape(row["input"])}</dd><dt>Output</dt><dd>{escape(row["output"])}</dd><dt>Check</dt><dd>{escape(row["verification"])}</dd><dt>Next corpus</dt><dd>{escape(row["adaptation"])}</dd></dl></details>')
    source=repo+"docs/bible-translation/relationship-ingest.md"
    html=f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Greek relationship ingest | Seed Bible Architecture</title><link rel="icon" href="/favicon.ico"><link rel="stylesheet" href="/architecture/arch.css"><link rel="stylesheet" href="../ingest.css"></head><body>
<header class="top"><div class="wrap"><a class="brand" href="/architecture/">Architecture</a><nav aria-label="Architecture"><a href="../">Ontology ingest</a><a href="/">Open the reader →</a></nav></div></header>
<main class="wrap"><h1>Relationships in the Greek New Testament</h1><p class="lede">Trace a person, group or activity to the words that support it. All 27 books were scanned. The Greek-only results were reproduced from the same 138,131 word positions with the translations, cast lists and external catalogues excluded.</p>
<nav class="toc" aria-label="On this page"><a href="#evidence">Evidence</a><a href="#scope">Coverage and open questions</a><a href="#books">Books and RDF</a><a href="#methods">Ingest methods</a></nav>
<section id="evidence"><h2>What the passage establishes</h2><p>In Acts 28:7, Ποπλίῳ names Publius. The relative pronoun ὃς resumes him, ἐξένισεν expresses hosting, and ἡμᾶς identifies the guests as “us.” The graph links Publius to that traveling group. The words give no list of its members. <a href="host.rq">Inspect the SPARQL query</a>.</p>
<p>John 9:27 asks whether the addressees want to become disciples. In 9:28 the speakers call the addressee someone else’s disciple and describe themselves as disciples of Moses. Each claim keeps its speaker context and force. John 19:38 explicitly names Joseph of Arimathea as a disciple of Jesus. <a href="disciples.rq">Inspect the scoped readings</a>.</p>
<p>Mark 1:30 identifies Simon’s mother-in-law by kinship. Two Greek expressions link this unnamed woman to lying down and having a fever. <a href="situations.rq">Inspect the participant roles</a>.</p></section>
<section id="scope"><h2>Coverage and open questions</h2><ul>
<li><strong>{c['pronounTokens']:,} Greek pronouns</strong> assessed. {c['pronoun-open']:,} have an open reference, {c['pronoun-syntax-only']:,} have a syntactic pointer only, and {c['pronoun-story-comment-only']:,} have an earlier reviewer comment only. All {c['discipleTokens']} occurrences of μαθητής or μαθήτρια have a disposition. A pronoun may refer to a person, a group, a thing or a proposition.</li>
<li><strong>{c['greekPassageRelationships']+c['genealogyRelationships']} directed relationships</strong> in the Greek-only release. {c['genealogyRelationships']} come from the repeated active genealogy formula in Matthew and {c['greekPassageRelationships']} from individually anchored passage readings. Seven participant roles in activities and states are also anchored directly.</li>
<li><strong>{c['predications']:,} earlier predications</strong> have {c['roleAssignments']:,} role assignments. {c['rolesWithParticipantCandidate']:,} roles have a candidate person, group or being. {c['pairCandidates']:,} directed pair proposals require interpretation. {c['unmappedPredications']:,} predications have no relationship family assigned. Some express actions without a second person.</li>
<li><strong>{m['kindCount']} kinds in {m['familyCount']} families</strong> cover kinship, discipleship, community, communication, authority, service, conflict, movement and circumstances. The {c['lexicalCues']:,} lexical cues signal passages to examine. <a href="kinds.tsv">Download the vocabulary</a>.</li></ul>
<p>Macula contributes {c['syntax-full']:,} fully aligned antecedent or subject annotations and {c['linguisticFrameSlots']:,} frame slots. ACAI contributes {c['external-full']:,} fully aligned occurrences. Earlier model-assisted analyses, catalogue relationships and identity crosswalks remain attributed comparison evidence. {c['crosswalk-disjoint']} comparable identity crosswalks disagree. <a href="review-queue.csv.gz" download>Download the review queue</a>.</p></section>
<section id="books"><h2>Books and RDF</h2><p>Each book download contains the Greek-only pass. The full archive includes the vocabulary, comparison and linguistic graphs, release index, machine-readable receipts, and queries. Role and pair columns below come from the audit of earlier reviews.</p>
<p><a href="nt-relationship-rdf.zip" download>Download the full RDF archive</a> · <a href="manifest.json">Chapter counts and graph names</a> · <a href="publication.json">GraphDB readback times</a> · <a href="verification.json">Greek-only replay</a> · <a href="live-queries.json">Live query results</a></p>
<div class="table-wrap"><table><thead><tr><th>Book</th><th>Words</th><th>Pronouns</th><th>Open pronouns</th><th>Roles</th><th>Pair proposals</th><th>Download</th></tr></thead><tbody>{''.join(rows)}</tbody></table></div>
<p>The team verified {len(pub['graphs'])} data and vocabulary graphs, then the release index, on {escape(pub['verifiedAt'][:10])} at {escape(pub['verifiedAt'][11:19])} UTC. The manifest names the edition, source commits, Greek word checks and chapter graph hashes.</p></section>
<section id="methods"><h2>Ingest methods for the next writing</h2><p>Each entry records the input, the ontology layer, what to preserve and the acceptance check for another writing. For Hebrew and Aramaic, supply the local morphology, suffixes, versification and written/read alternatives. A nonbiblical writing can use edition, section and line anchors.</p>{''.join(methods)}
<p><a href="methods.tsv">Download the method register</a> · <a href="{source}">Read the reproduction runbook</a> · <a href="../#cycles">Earlier New Testament cycles and dates</a></p></section>
<p>Greek word table from the public-domain Berean source. Linguistic annotations from <a href="https://github.com/Clear-Bible/macula-greek">MACULA Greek, © Biblica, CC BY 4.0</a>. Occurrence annotations adapted from <a href="https://github.com/BibleAquifer/ACAI">ACAI, © 2024 BiblioNexus, CC BY-SA 4.0</a>. Theographic-derived household catalogue retains its CC BY-SA partition.</p></main></body></html>'''
    (out/"index.html").write_text(html)
if __name__=="__main__": main()
