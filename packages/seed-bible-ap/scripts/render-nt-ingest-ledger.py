"""Render static book and chapter pages from the verified NT ledger. No browser script or API is needed."""
import datetime
import json
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "apps/reader-web/public/architecture/ingest-ontology"
ledger = json.loads((ROOT / "ledger.json").read_bytes())
(ROOT / "books").mkdir(exist_ok=True)


def time(value, seconds=False):
    dt = datetime.datetime.fromisoformat(value)
    display = dt.strftime("%d %b %H:%M:%S" if seconds else "%d %b %H:%M")
    return f'<time datetime="{escape(value)}">{display}</time>'


def field(label, value):
    return f'<dt>{escape(label)}</dt><dd><code>{escape(value)}</code></dd>'


def graph_info(label, graph):
    return (f'<h4>{label}</h4><dl>' + field("Named graph", graph["graph"])
            + field("SHA-256 of explicit RDF", graph["sha256"]) + '</dl>')


def render_chapter(book, row):
    n, idx, cov = row["chapter"], row["index"], row["coverage"]
    a, c = row["analysis"], row["candidate"]
    counts = idx["counts"]
    return f'''<article class="chapter" id="c{n}"><h3>{book} {n}</h3>
<p>{counts["verses"]:,} source verses · {counts["tokens"]:,} Greek positions · {cov["units"]:,} discourse units · {cov["predications"]:,} predications · {cov["clauseLinks"]:,} clause links · {row["questions"]:,} questions · {row["readings"]:,} screened readings</p>
<p>Analysis RDF archived {time(a["at"], True)} UTC ({a["statements"]:,} statements).
Screened RDF archived {time(c["at"], True)} UTC ({c["statements"]:,} statements).
Verified translation receipt archived {time(row["receipt"]["at"], True)} UTC.</p>
<details><summary>Graph names, checksums and evidence for chapter {n}</summary>
<p>The source index records {counts.get("syntaxTokens", 0):,} aligned words, {counts.get("treebankClauses", 0):,} treebank clauses and {counts.get("variants", 0):,} variation units. The chapter review records {cov["participantMentions"]:,} participant mentions, {cov["speechSpans"]:,} speeches and {cov["narratorAsides"]:,} narrator asides.</p>
{graph_info("Greek source index", idx)}{graph_info("Reviewed chapter analysis", a)}{graph_info("Screened readings", c)}
<dl>{field("Frozen chapter packet", row["packet"])}{field("Translation revision", row["translationRevision"])}{field("Archive commit for the matching translation receipt", row["receipt"]["commit"])}</dl>
</details></article>'''


def render_book(b):
    name, bid, scope = b["name"], b["id"], b["scope"]
    n = scope["chapters"]
    chapter_links = ' '.join(f'<a href="#c{i}" aria-label="Chapter {i}">{i}</a>' for i in range(1, n + 1))
    if "earlyReview" in b:
        coverage = "chapters 9 and 11" if bid == "John" else "the whole book"
        early = f'The November 18 historical review covered {coverage} ({b["earlyReview"]["triples"]:,} explicit statements).'
    else:
        early = 'The November 18 publication provided source words for this book. Its supervised reviews followed.'
    reconciliation = b.get("reconciliation")
    if reconciliation:
        book_record = (f'The matching book reconciliation was archived {time(reconciliation["at"], True)} UTC '
                       f'and holds {reconciliation["statements"]:,} explicit statements. '
                       f'<details><summary>Book reconciliation graph and checksum</summary>{graph_info("Cross-chapter review", reconciliation)}</details>')
    else:
        book_record = 'The single chapter supplies the complete book review.'
    chapters = '\n'.join(render_chapter(name, c) for c in b["chapters"])
    size = (ROOT / f"{bid}.zip").stat().st_size / 1024**2
    return f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{name} ontology ingest | Seed Bible Architecture</title><link rel="stylesheet" href="/architecture/arch.css"><link rel="stylesheet" href="../ingest.css"></head>
<body><header class="top"><div class="wrap"><a class="brand" href="/architecture/">Architecture</a><nav aria-label="Architecture"><a href="../#books">All 27 books</a><a href="/architecture/ontology/">Ontology</a><a href="/">Open the reader →</a></nav></div></header>
<main class="wrap"><h1>{name} ontology ingest</h1><p class="lede">{scope["sourceVerses"]:,} populated verses and {scope["greekPositions"]:,} Greek word positions across {n} chapter{"s" if n != 1 else ""}. The supervised review divided the book into {scope["studyWindows"]:,} study windows.</p>
<p><a href="../{bid}.zip" download>Download {name} RDF and receipts ({size:.1f} MiB ZIP)</a> · <a href="../#verify">How to verify a graph</a></p>
<h2>Book history</h2><ul>
<li>The first story Turtle for this book entered Git on {time(b["firstStoryRdf"], True)} UTC.</li>
<li>The November 18 original-source graph holds {b["originals"]["triples"]:,} contributed statements. {early}</li>
<li>The full NT source-index readback on {time(ledger["sourceIndexVerifiedAt"], True)} UTC verified each chapter’s Greek positions, available syntax and edition records.</li>
<li>{book_record}</li>
<li>The whole-book Ask receipt was archived {time(b["ask"]["at"], True)} UTC. It verifies {b["ask"]["documents"]} core and detail documents for {name}.</li></ul>
<details><summary>Original-source graph and Ask release</summary>{graph_info("November 18 source graph", b["originals"])}
{graph_info("November 18 archived review", b["earlyReview"]) if "earlyReview" in b else ""}<dl>{field("Ask projection", b["ask"]["projection"])}{field("Ask receipt commit", b["ask"]["commit"])}</dl></details>
<h2>Chapter evidence</h2><p>All times are UTC in 2026. Each archive time is the first Git commit containing the bytes matched by the final receipt. The chapter packet, analysis graph, candidate graph and translation revision have separate identifiers.</p>
<nav class="chapters-nav" aria-label="Chapters of {name}">{chapter_links}</nav>
{chapters}</main><footer><div class="wrap"><a href="../#books">Back to the NT book ledger</a></div></footer></body></html>
'''


rows = []
for b in ledger["books"]:
    (ROOT / "books" / (b["id"] + ".html")).write_text(render_book(b))
    dates = [c["receipt"]["at"] for c in b["chapters"]]
    rows.append(f'<tr><th scope="row"><a href="books/{b["id"]}.html">{b["name"]}</a></th><td>{len(dates)}</td>'
                f'<td class="dates">{time(min(dates))}</td><td class="dates">{time(max(dates))}</td><td class="dates">{time(b["ask"]["at"])}</td></tr>')
table = '''<div class="table-wrap"><table class="books"><caption>Verified release archives · November 2026 UTC</caption><thead><tr><th scope="col">Book</th><th scope="col">Chapters</th><th scope="col">First chapter receipt</th><th scope="col">Last chapter receipt</th><th scope="col">Whole book in Ask</th></tr></thead><tbody>''' + '\n'.join(rows) + '</tbody></table></div>'
p = ROOT / 'index.html'
before, rest = p.read_text().split('<!-- book-ledger:start -->')
old, after = rest.split('<!-- book-ledger:end -->')
p.write_text(before + '<!-- book-ledger:start -->\n' + table + '\n    <!-- book-ledger:end -->' + after)
