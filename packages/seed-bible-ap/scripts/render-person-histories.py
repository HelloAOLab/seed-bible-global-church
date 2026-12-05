"""Publish reader pages from a single prepared Scripture person-history snapshot."""

import argparse
import json
import re
from collections import Counter, defaultdict
from html import escape
from pathlib import Path

BOOKS = dict(
    zip(
        "Matt Mark Luke John Acts Rom 1Cor 2Cor Gal Eph Phil Col 1Thess 2Thess 1Tim 2Tim Titus Phlm Heb Jas 1Pet 2Pet 1John 2John 3John Jude Rev".split(),
        "Matthew|Mark|Luke|John|Acts|Romans|1 Corinthians|2 Corinthians|Galatians|Ephesians|Philippians|Colossians|1 Thessalonians|2 Thessalonians|1 Timothy|2 Timothy|Titus|Philemon|Hebrews|James|1 Peter|2 Peter|1 John|2 John|3 John|Jude|Revelation".split(
            "|"
        ),
        strict=True,
    )
)


def ref_link(ref):
    book, chapter, verses = ref.split("#")[0].split(".")
    name = BOOKS[book]
    if not re.fullmatch(r"[1-9]\d*", chapter) or not re.fullmatch(
        r"[1-9]\d*(?:-[1-9]\d*)?", verses
    ):
        raise ValueError(ref)
    return f'<a href="/en/BSB/{name.lower().replace(" ", "-")}/{chapter}?v={verses}">{name} {chapter}:{verses.replace("-", "–")}</a>'


def refs(values):
    return " · ".join(ref_link(v) for v in dict.fromkeys(values))


def read(path):
    return json.loads(path.read_text())


def details(title, body):
    return f'<details><summary>{title}</summary><div class="details">{body}</div></details>'


def page(title, body, attribution, rev):
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>{escape(title)} · Seed Reader</title><link rel="icon" href="/favicon.ico"><link rel="stylesheet" href="/people/histories.css"><script src="/people/histories.js" defer></script></head>
<body><header><nav aria-label="Breadcrumb"><a href="/">Seed Reader</a><span aria-hidden="true">/</span><a href="/people/">People histories</a></nav></header>
<main>{body}</main><footer><details><summary>Source and attribution</summary><p>{escape(attribution)}</p><p>Source revision <code>{escape(rev)}</code></p></details></footer></body></html>
"""


def witness(w):
    identity = w.get("identity", {})
    note = (
        f" · Identification: {escape(identity['method'])}"
        if identity.get("method")
        else ""
    )
    return f'<p>{ref_link(w["passage"])} <span class="voice">({escape(w["voice"])})</span> {escape(w["reading"])}{note}</p>'


def subject_page(chain, seq, all_events, names):
    groups = defaultdict(list)
    by_state = {}
    for state in chain["states"]:
        if state["owner"] != chain["subject"]:
            raise ValueError("State owner differs from displayed person")
        groups[state["event"]].append(state)
        by_state[state["id"]] = state
    proofs = defaultdict(dict)
    for link in chain["before"]:
        end = by_state[link["laterState"]]["event"]
        start = by_state[link["earlierState"]]["event"]
        proofs[end][start] = link["proof"]
    rows = []
    for event, states in groups.items():
        state = states[0]
        entry = all_events[event]
        # A shared episode can describe another person's action. Use the displayed subject's own role.
        summary = list(dict.fromkeys(s["description"] for s in states))
        heading = summary[0].rstrip(".")
        passages = [b["token"].split("#")[0] for s in states for b in s["basis"]]
        tags = list(
            dict.fromkeys(
                s["presence"]["status"].capitalize()
                for s in states
                if s.get("presence")
            )
        )
        level = state["orderLevel"]
        marker = f"Step {level}" if level else "Order open"
        tags_html = "".join(
            f'<span class="status {tag.lower()}">{tag}</span>' for tag in tags
        )
        body = [
            f'<li class="event" data-absent="{str("Absent" in tags).lower()}"><div class="meta">{marker} {tags_html}</div><h3>{escape(heading)}</h3>'
        ]
        body.extend(f"<p>{escape(v)}</p>" for v in summary[1:])
        body.append(f'<p class="refs">{refs(passages)}</p>')
        if any(s.get("witness") for s in states):
            chosen = {s["verse"] for s in states if s.get("witness")}
            body.extend(
                witness(w) for w in entry["witnesses"] if w["focus"]["verse"] in chosen
            )
        basis = []
        for s in states:
            anchors = ", ".join(
                escape(b["token"]) + (" " + escape(b["form"]) if "form" in b else "")
                for b in s["basis"]
            )
            method = s.get("method")
            how = escape(s["derivation"]) + (
                f" · identity: {escape(method)}" if method else ""
            )
            if s.get("confidence") is not None:
                how += " (" + escape(str(s["confidence"])) + ")"
            basis.append(f"<li>{how}. <code>{anchors}</code></li>")
        body.append(
            details("How this state was identified", "<ul>" + "".join(basis) + "</ul>")
        )
        for start, proof in proofs[event].items():
            why = "".join(
                f"<li>{escape(edge['reason'])} {refs(v['verse'] for v in edge['basis'])}</li>"
                for edge in proof
            )
            body.append(
                details(
                    "Why this follows “"
                    + escape(groups[start][0]["description"].rstrip("."))
                    + "”",
                    "<ol>" + why + "</ol>",
                )
            )
        rows.append("".join(body) + "</li>")
    filters = ""
    if any(s.get("presence", {}).get("status") == "absent" for s in chain["states"]):
        filters = '<label class="absence-filter" hidden><input type="checkbox" id="absences"> Show explicit absences only</label>'
    content = f'<h2 id="timeline">Timeline</h2><p>Follow “Why this follows” to see which events come earlier. Separate branches can share a step. “Order open” means the relative time is unresolved.</p>{filters}<ol class="timeline">{"".join(rows)}</ol>'
    if names:
        content += "<h2>Names used in the text</h2>" + "".join(
            f"<p>{ref_link(n['verse'])} {escape(n['reading'])}</p>" for n in names
        )
    if seq and seq["entries"]:
        reading = []
        for e in seq["entries"]:
            reading.append(
                details(escape(e["title"]), "".join(witness(w) for w in e["witnesses"]))
            )
        content += f'<h2 id="witnesses">Passage readings</h2><p>Read each witness in its own setting, including letters, speeches and visions.</p>{"".join(reading)}'
        if seq.get("openComparisons"):
            content += details(
                "Where the order remains open",
                "".join(
                    "<p>" + escape(item["reason"]) + "</p>"
                    for item in seq["openComparisons"]
                ),
            )
        for item in seq.get("indirect", []):
            content += details(
                "Open identification · " + ref_link(item["focus"]["verse"]),
                "<p>" + escape(item["reason"]) + "</p>",
            )
    if seq:
        content += '<h2 id="passages">Passage index</h2><p>These are references to investigate. A mention can occur in a quotation, memory or prophecy.</p>'
        for book, positions in seq["accounts"].items():
            if not positions:
                continue
            chapters = defaultdict(list)
            for row in positions:
                chapters[row["verse"].split(".")[1]].append(row["verse"])
            blocks = "".join("<p>" + refs(vs) + "</p>" for vs in chapters.values())
            content += details(f"{BOOKS[book]} · {len(positions):,} references", blocks)
    return content


def generate(snapshot, output):
    cohort = read(snapshot / "cohort.json")
    rev = cohort["skills_revision"]
    attribution = cohort["source"]["attribution"]
    cases = read(snapshot / "name-cases.json")
    if cases["revision"] != rev:
        raise ValueError("Mixed input revisions")
    all_events = {}
    rows = []
    for f in sorted(
        [
            *snapshot.glob("dossiers/*/time-chain.json"),
            *snapshot.glob("participants/*/time-chain.json"),
        ]
    ):
        chain = read(f)
        who = chain["subject"]
        seqfile = f.with_name("sequence.json")
        seq = read(seqfile) if seqfile.exists() else None
        key = who.rsplit("#", 1)[1]
        if seq:
            evidence = f.with_name("history-evidence.json")
            if evidence.exists():
                seq["indirect"] = read(evidence).get("indirect", [])
            if seq["summary"]["revision"] != rev or seq["summary"]["person"] != who:
                raise ValueError(who)
            prefix = f"urn:scripture:history:sequence:{rev}:{key}:entry:"
            for e in seq["entries"]:
                all_events[prefix + e["id"]] = e
        if not chain["states"]:
            continue
        state = chain["states"][0]
        label = state["label"]
        if seq and seq["entries"] and seq["entries"][0]["id"] == "early":
            label = seq["entries"][0]["section"]
        elif key == "person-John_Mat.4.21-Rev":
            label = "John, son of Zebedee"
        elif key == "person-James_Mat.10.3-Act":
            label = "James, son of Alphaeus"
        elif key == "person-Judas_Mat.10.3-Act":
            label = "Thaddaeus (indexed as Judas)"
        elif key == "person-James_Mat.4.21-Act":
            label = "James, son of Zebedee"
        if key == "person-Paul_Act.7.58-2Pe":
            label = "Saul / Paul"
        slug = {
            "person-Jesus_Isa.7.14-Rev": "jesus",
            "person-Paul_Act.7.58-2Pe": "paul",
            "person-Thomas_Mat.10.3-Act": "thomas",
            "person-Peter_Mat.4.18-2Pe": "peter",
        }.get(key, key.lower().replace("_", "-"))
        if not re.fullmatch("[a-z0-9.-]+", slug):
            raise ValueError(key)
        names = [n for n in cases["cases"] if n["person"] == who]
        rows.append((label, slug, chain, seq, names))
    if len(rows) != len({r[1] for r in rows}):
        raise ValueError("Duplicate public person path")
    index = []
    counts = Counter()
    for label, slug, chain, seq, names in sorted(rows, key=lambda r: r[0].casefold()):
        group = chain["states"][0]["kind"] == "group"
        kind = "Groups" if group else "People"
        counts[kind] += 1
        n = len({s["event"] for s in chain["states"]})
        searched = " ".join(
            [
                label,
                *(
                    v["label"]
                    for case in names
                    for v in case["names"]
                    if v.get("label")
                ),
            ]
        )
        note = f"{n} recorded {'episode' if n == 1 else 'episodes'}"
        index.append(
            (
                kind,
                f'<li data-name="{escape(searched.casefold())}"><a href="/people/{slug}/"><strong>{escape(label)}</strong><small>{note}</small></a></li>',
            )
        )
        summary = f"{note.capitalize()}."
        if seq:
            summary += f" The passage index includes {seq['summary']['sourcePositions']:,} references."
        intro = f'<h1>{escape(label)}</h1><p class="lead">{summary}</p><p class="standing">Editorial reconstruction · awaiting review</p>'
        if seq:
            intro += (
                '<nav class="jump" aria-label="Sections"><a href="#timeline">Timeline</a>'
                + (
                    '<a href="#witnesses">Passage readings</a>'
                    if seq["entries"]
                    else ""
                )
                + '<a href="#passages">Passage index</a></nav>'
            )
        body = subject_page(chain, seq, all_events, names)
        dest = output / slug
        dest.mkdir(parents=True, exist_ok=True)
        (dest / "index.html").write_text(page(label, intro + body, attribution, rev))
    start = f'<h1>People histories</h1><p class="lead">Follow {counts["People"]} people through the New Testament. Open a history to see what happened and which passages establish the order.</p>'
    by_slug = {slug: label for label, slug, *_ in rows}
    featured = "".join(
        f'<a href="/people/{slug}/">{escape(by_slug[slug])}</a>'
        for slug in ("jesus", "paul", "peter", "thomas")
        if slug in by_slug
    )
    if featured:
        start += (
            '<nav class="jump" aria-label="Featured histories">' + featured + "</nav>"
        )
    start += '<label class="search" hidden>Find a person or group<input type="search" id="search" placeholder="Name or alias" autocomplete="off"></label><p id="no-results" hidden>No matches. Try another name.</p>'
    for kind in ["People", "Groups"]:
        start += f'<section class="directory"><h2>{kind}</h2><ul>{"".join(html for k, html in index if k == kind)}</ul></section>'
    (output / "index.html").write_text(
        page("People histories", start, attribution, rev)
    )
    print(
        f"Published {counts['People']} individuals and {counts['Groups']} groups from {rev}."
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    parser.add_argument(
        "--out",
        type=Path,
        default=Path(__file__).resolve().parents[1] / "apps/reader-web/public/people",
    )
    args = parser.parse_args()
    generate(args.snapshot, args.out)
