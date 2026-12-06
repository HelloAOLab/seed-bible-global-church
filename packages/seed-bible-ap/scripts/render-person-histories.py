"""Publish reader pages from a single prepared Scripture person-history snapshot."""

import argparse
import gzip
import hashlib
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
    tokens = w["focus"].get("tokens", {})
    anchors = " · ".join(
        escape(w["focus"]["verse"] + "#" + pos) + " " + escape(form)
        for pos, form in tokens.items()
    )
    evidence = (
        details("Greek words at the focal verse", f'<p lang="grc">{anchors}</p>')
        if tokens
        else ""
    )
    return (
        f'<p>{ref_link(w["passage"])} <span class="voice">({escape(w["voice"])})</span> {escape(w["reading"])}{note}</p>'
        + evidence
    )


def book_pages(dest, slug, label, history, greek, english, attribution, rev):
    by_book = defaultdict(list)
    for item in history["passages"]:
        by_book[item["verse"].split(".")[0]].append(item)
    links = []
    for book, passages in by_book.items():
        book_name = BOOKS[book]
        links.append(
            f'<a href="/people/{slug}/{book.lower()}/">{book_name} ({len(passages)})</a>'
        )
        title = f"{label} in {book_name}"
        body = [
            f'<a href="/people/{slug}/">← {escape(label)}’s history</a><h1>{escape(title)}</h1>',
            "<p>Read in the order this book presents the passages. Expand the Greek evidence to see which words the index connected to this identity. A name, a speech and a narrated action carry different kinds of evidence.</p>",
        ]
        for item in passages:
            verse = item["verse"]
            body.append(
                f'<section id="v-{verse.split(".", 1)[1]}"><h2>{ref_link(verse)}</h2>'
            )
            if verse in english:
                body.append(f"<p>{escape(english[verse])} <small>BSB</small></p>")
            roles = []
            for r in item["roles"]:
                arguments = ", ".join(
                    escape(t + " " + form)
                    for t, form in zip(
                        r["argument"],
                        r.get("argumentForms", [""] * len(r["argument"])),
                        strict=True,
                    )
                )
                times = " · ".join(
                    escape(t["form"]) + " " + escape(t["token"])
                    for t in r.get("timeEvidence", [])
                )
                time_html = (
                    " Time expression <code>" + times + "</code>." if times else ""
                )
                roles.append(
                    f'<li><strong>{escape(r["role"])}</strong> · {escape(r["scope"])} · <span lang="grc">{escape(r["form"])}</span> <code>{escape(r["predicate"])}</code>. Participant evidence <code>{arguments}</code>. Identification method <code>{escape(r["method"])}</code>.{time_html}</li>'
                )
            evidence = (
                f'<p lang="grc">{escape(greek[verse])}</p>'
                if verse in greek
                else "<p>This indexed reference has no verse text in the pinned Greek packets.</p>"
            )
            for mention in item.get("personalNames", []):
                words = " · ".join(escape(t["form"] + " " + t["token"]) for t in mention["name"])
                evidence += "<p>Qualified Greek name <strong>" + words + "</strong>. The person’s name record lists this verse, and the chapter identifies this participant.</p>"
                if mention["competingTokenBindings"]:
                    alternatives = ", ".join(escape(t + " → " + ident.rsplit("#", 1)[-1]) for t, ids in mention["competingTokenBindings"].items() for ident in ids)
                    evidence += details("Competing token identifications", "<p>" + alternatives + "</p>")
            for role in item.get("witnessRoles", []):
                text = escape(role["role"] + " · " + role["route"] + " · " + role["voice"] + " · " + role["occurrence"] + " · " + role["polarity"])
                roles.append(f'<li>{text} · <span lang="grc">{escape(role["form"])}</span> <a href="/people/source-discovery/{slug}/#c-{escape(role["candidate"])}">Inspect this clause and its Greek evidence</a></li>')
            if roles:
                evidence += "<ul>" + "".join(roles) + "</ul>"
            elif item.get("coverage") == "role-only":
                evidence += "<p>Indexed scene context. The review assigns no individual action to this person in this verse.</p>"
            else:
                evidence += "<p>The index links this passage to the identity. The clause review has no uniquely assigned personal role here.</p>"
            body.append(
                details("Greek and participant evidence", evidence) + "</section>"
            )
        output = dest / book.lower()
        output.mkdir(parents=True, exist_ok=True)
        credit = (
            attribution
            + " Greek word forms come from the frozen Berean Greek table. The project compares this text with Nestle 1904 and STEPBible."
            + (
                " English reading text from the Berean Standard Bible (public domain)."
                if english
                else ""
            )
        )
        (output / "index.html").write_text(page(title, "".join(body), credit, rev))
    return (
        '<h2 id="books">Witness history by book</h2><p>Each book opens the passages in reading order with the Greek text and the evidence for this person’s role.</p><nav class="jump" aria-label="Books">'
        + "".join(links)
        + "</nav>"
    )


def reader_text(path):
    if path is None:
        return {}
    raw = path.read_bytes()
    if (
        hashlib.sha256(raw).hexdigest()
        != "4ff20e60a9e12e2150b49caaa5e757936751c142a3ca0926ac82e11152f7676f"
    ):
        raise ValueError(
            "Verify the BSB edition and attribution before changing the pinned reading text"
        )
    books = {v: k for k, v in BOOKS.items()}
    readings = {}
    for line in raw.decode("utf-8-sig").splitlines():
        match = re.fullmatch(r"(.+) (\d+):(\d+)\t(.+)", line)
        if match and match[1] in books:
            readings[f"{books[match[1]]}.{match[2]}.{match[3]}"] = match[4]
    return readings


ROLE_LABELS = {
    "agent": "actor", "recipient": "recipient", "patient": "person acted upon",
    "experiencer": "person experiencing the event", "addressee": "person addressed",
    "beneficiary": "person who benefits", "comitative": "companion", "source": "source",
    "theme": "person the action concerns",
}


def clause_timeline(rows, english, slug, coverage=None, passages=()):
    if not rows and coverage is None:
        return ""
    books = defaultdict(lambda: defaultdict(list))
    for r in rows:
        books[r["verse"].split(".")[0]][r["verse"]].append(r)
    sections = ['<h2 id="clause-timeline">What the Greek clauses record</h2>']
    if rows:
        sections.append('<p>These passages describe an action or experience and identify this person’s part in it. Each book follows its own passage order. Where a Greek expression establishes a sequence, the two actions are linked.</p>')
    elif coverage and coverage["scopedClauses"]:
        sections.append('<p>The Greek places this person in the clauses below. Open a reading to see whether the writer describes a report, instruction, intention, or another kind of statement. A completed event still needs supporting evidence.</p>')
    elif coverage and coverage["mentions"]:
        sections.append('<p>The Greek name can be located in the passages below. The clause review has yet to establish this person’s part in an action.</p>')
    else:
        sections.append('<p>The clause review has yet to resolve a Greek name or personal role for this identity.</p>')
        if passages:
            sections.append("<p>Indexed passages to investigate include " + refs([p["verse"] for p in passages[:3]]) + ".</p>")
    for book, verses in books.items():
        items = []
        for v, actions in verses.items():
            items.append("<li>" + ref_link(v))
            if v in english:
                items.append("<p>" + escape(english[v]) + " <small>BSB</small></p>")
            for r in actions:
                dest = " ".join(t["form"] for t in r["destination"])
                heading = escape(r["form"] + (" · " + dest if dest else ""))
                candidate_link = ""
                if r["candidates"]:
                    candidate_link = '<p><a href="/people/source-discovery/' + slug + '/#c-' + escape(r["candidates"][0]) + '">Inspect the discovery evidence</a></p>'
                identity = " · ".join(
                    ref_link(t["token"])
                    + ' <span lang="grc">'
                    + escape(t["form"])
                    + "</span>"
                    for t in r["nameEvidence"]
                )
                basis = " · ".join(escape(t["form"]) + " (" + escape(t["token"]) + ")" for t in r["basis"])
                items.append(
                    details(
                        '<span lang="grc">'
                        + heading
                        + "</span> · "
                        + escape(ROLE_LABELS.get(r.get("role","agent"), r.get("role","actor"))) + " · " + escape(r["sourceVoice"]),
                        "<p>"
                        + escape(r["identityMethod"].capitalize())
                        + " · "
                        + identity
                        + '</p><p lang="grc">'
                        + basis
                        + "</p>" + candidate_link,
                    )
                )
                if r.get("followingSpeech"):
                    speech=r["followingSpeech"]
                    items.append('<p>The narrator describes this before the quotation beginning at ' + ref_link(speech["token"]) + ' · <span lang="grc">' + escape(speech["form"]) + "</span>.</p>")
                if r.get("timeEvidence"):
                    items.append('<p>Time in this clause · <span lang="grc">' +
                        escape(" ".join(t["form"] for t in r["timeEvidence"])) + "</span></p>")
                if r.get("after"):
                    items.append(
                        "<p>"
                        + escape(r["after"]["reading"])
                        + ' <span lang="grc">'
                        + escape(" · ".join(t["form"] for t in r["after"]["basis"]))
                        + "</span></p>"
                    )
            items.append("</li>")
        sections.append(
            details(
                escape(BOOKS[book]) + f" · {sum(map(len,verses.values()))} clause readings",
                "<ol>" + "".join(items) + "</ol>",
            )
        )
    if coverage:
        scoped = defaultdict(list)
        for r in coverage["scopedClauses"]:
            verse = r["predicate"].split("#")[0]
            role = ROLE_LABELS.get(r["role"], r["role"])
            words = " · ".join(escape(t["form"]) + " (" + escape(t["token"]) + ")" for t in r["basis"])
            name = " · ".join(ref_link(t["token"]) + ' <span lang="grc">' + escape(t["form"]) + "</span>" for t in r["name"])
            text = "<p>" + escape(english[verse]) + " <small>BSB</small></p>" if verse in english else ""
            scoped[verse.split(".")[0]].append("<li>" + ref_link(verse) + details(
                escape(r["scope"].capitalize()) + " · " + escape(role) + ' · <span lang="grc">' + escape(r["form"]) + "</span>",
                text + "<p>" + escape(r["method"].capitalize()) + " · " + name + '</p><p lang="grc">' + words + "</p>") + "</li>")
        if scoped:
            sections.append("<h3>Other clause evidence</h3>")
            for book, items in scoped.items():
                sections.append(details(escape(BOOKS[book]) + f" · {len(items)} readings", "<ol>" + "".join(items) + "</ol>"))
        mentions = defaultdict(list)
        for t in coverage["mentions"]:
            mentions[t["token"].split("#")[0]].append('<span lang="grc">' + escape(t["form"]) + "</span>")
        if mentions:
            sections.append(details(f"Greek name references · {len(mentions)} passages", "<ul>" + "".join(
                "<li>" + ref_link(v) + " · " + ", ".join(forms) + "</li>" for v, forms in mentions.items()) + "</ul>"))
    return "".join(sections)


def subject_page(chain, seq, all_events, names, clause_section=""):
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
    linked = set(proofs) | {k for earlier in proofs.values() for k in earlier}
    periods = defaultdict(list)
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
        marker = escape(entry.get("eventScope", ""))
        tags_html = "".join(
            f'<span class="status {tag.lower()}">{tag}</span>' for tag in tags
        )
        body = [
            f'<li class="event" id="event-{escape(entry["id"])}" data-absent="{str("Absent" in tags).lower()}"><div class="meta">{marker} {tags_html}</div><h3>{escape(heading)}</h3>'
        ]
        body.extend(f"<p>{escape(v)}</p>" for v in summary[1:])
        body.append(f'<p class="refs">{refs(passages)}</p>')
        if entry.get("partOf"):
            parent = all_events[event.rsplit(":", 1)[0] + ":" + entry["partOf"]]
            body.append("<p>Part of “" + escape(parent["title"]) + "”.</p>")
        if "temporalAnchor" in entry:
            a = entry["temporalAnchor"]
            phrase = " ".join(t["form"] for t in a["tokens"])
            body.append(
                f'<p><strong>{escape(a["label"])}</strong> · <span lang="grc">{escape(phrase)}</span> · {ref_link(a["verse"])}</p>'
            )
        if any(s.get("witness") for s in states):
            chosen = {s["verse"] for s in states if s.get("witness")}
            body.extend(
                witness(w)
                for w in entry["witnesses"]
                if w["focus"]["verse"] in chosen
                or w["voice"] == "context for identification"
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
        period = entry.get("period") or ""
        periods[period].append(
            (event in linked, level or 10**6, "".join(body) + "</li>")
        )
    filters = ""
    if any(s.get("presence", {}).get("status") == "absent" for s in chain["states"]):
        filters = '<label class="absence-filter" hidden><input type="checkbox" id="absences"> Show explicit absences only</label>'
    content = ""
    period_order = [
        "Birth and childhood",
        "Ministry and journey to Jerusalem",
        "Final meal, arrest, death and burial",
        "Resurrection and appearances",
        "After the ascension in the witness accounts",
        "Paul’s testimony about an appearance",
        "",
    ]
    if periods:
        content = (
            '<h2 id="timeline">Timeline</h2><p>“Why this follows” opens the passages that establish an earlier and a later event. Where that link is missing, the relative order stays open.</p>'
            + filters
        )
        for period in dict.fromkeys([*period_order, *periods]):
            if period not in periods:
                continue
            if period:
                content += f"<h3>{escape(period)}</h3>"
            elif len(periods) > 1:
                content += "<h3>Other witness accounts</h3>"
            for has_order in [True, False]:
                section = [
                    (level, html)
                    for linked_to_others, level, html in periods[period]
                    if linked_to_others == has_order
                ]
                if not section:
                    continue
                if not has_order:
                    content += "<h4>Relative order still open</h4>"
                content += (
                    '<ol class="timeline">'
                    + "".join(
                        html for _, html in sorted(section, key=lambda item: item[0])
                    )
                    + "</ol>"
                )
    content += clause_section
    if seq:
        for item in seq.get("intervalNotes", []):
            content += details(
                "Interval with limited narrative evidence",
                f"<p>{escape(item['reading'])} {refs([item['from'], item['to']])}</p>",
            )
        if seq.get("identityNotes"):
            content += details(
                "Which accounts might describe the same event?",
                "".join(
                    f"<p>{escape(item['reading'])} {refs(item['passages'])}</p>"
                    for item in seq["identityNotes"]
                ),
            )
    if names:
        content += "<h2>Names used in the text</h2>" + "".join(
            f"<p>{ref_link(n['verse'])} {escape(n['reading'])}</p>" for n in names
        )
    if seq and seq["entries"]:
        reading = []
        for e in seq["entries"]:
            reading.append(
                f'<div id="reading-{escape(e["id"])}">'
                + details(
                    escape(e["title"]),
                    (
                        "<p>Related context in this person’s history.</p>"
                        if e.get("relatedOnly")
                        else ""
                    )
                    + "".join(witness(w) for w in e["witnesses"]),
                )
                + "</div>"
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


def origin_section(report):
    groups = [
        ("previous timeline", "Already on the earlier timeline"),
        (
            "existing reading promoted",
            "Existing reading added to the timeline after review",
        ),
        ("submitted review candidate", "Episode proposed in the submitted review"),
        (
            "additional editorial selection",
            "Selected after inspecting gaps in the Greek index",
        ),
    ]
    c, pub = report["control"], report["published"]
    html = f'<h2 id="provenance">Where the episodes came from</h2><p>Editors selected the {pub["timelineEpisodes"]} episodes. We reran the ingest across {c["allChapters"]} chapters with the episode lists, timing rules and submitted review withheld. It reproduced {c["nativeClauseRoles"]:,} roles linked to Jesus, including {c["roleTypes"]["speaker"]:,} speaker roles. That run produced {c["namedEpisodes"]} named timeline episodes and {c["personalOrderLinks"]} personal timeline links.</p>'
    for key, label in groups:
        items = [e for e in report["episodes"] if e["origin"] == key]
        links = "".join(
            f'<li><a href="../#event-{escape(e["episode"])}">{escape(e["title"])}</a></li>'
            for e in items
        )
        html += details(f"{len(items)} · {label}", "<ul>" + links + "</ul>")
    overlaps = report["editorialStateRoleOverlap"]
    html += f"<h3>How closely the Greek evidence matches</h3><p>Several witnesses can support one episode. Of {pub['episodeStateRecords']} timeline state records, {overlaps['selected predicate']} have an independently extracted Jesus role on a Greek predicate selected for the claim. For {overlaps['focal verse only']} others the match is elsewhere in the focal verse, and for {overlaps['surrounding passage only']} it is elsewhere in the passage. For {overlaps['no automatic role in this passage']} the extractor found no Jesus role within that witness passage. Each reading still requires a judgment about who did what.</p>"
    syntax = report["syntaxControl"]
    html += f'<p>The Greek syntax gives another check. In {len(syntax["predicates"])} verbs with Jesus explicitly named as subject, the role extractor attached that name to the same verb in {syntax["counts"]["named argument"]} cases. For example, the syntax identifies Jesus in <span lang="grc">Ἀπεκρίθη Ἰησοῦς</span> (“Jesus answered”), but the clause review omits the verb. {ref_link("John.1.48")}</p>'
    return (
        html
        + '<p><a href="origin.json">Open the full evidence report for all episodes and tested verbs (JSON)</a></p>'
    )


def source_relationships(snapshot, output, people, attribution, rev, repair_plan):
    report_file = snapshot / "greek-relation-verification.json"
    if not report_file.is_file():
        return {}
    report = read(report_file)
    native = report["nativeGrammar"]
    record_file = snapshot / "greek-source-subjects.jsonl.gz"
    if report["revision"] != rev or hashlib.sha256(record_file.read_bytes()).hexdigest() != native["recordsSHA256"]:
        raise ValueError("Greek relationship evidence and person snapshot differ")
    with gzip.open(record_file, "rt") as f:
        records = [json.loads(line) for line in f]
    by_person = defaultdict(list)
    for r in records:
        by_person[r["person"]].append(r)
    if len(records) != native["bindings"] or len(by_person) != native["people"]:
        raise ValueError("Incomplete Greek relationship evidence")
    folder = output / "greek-relationships"
    folder.mkdir(exist_ok=True, parents=True)
    body = f'<h1>Who is the subject of the Greek verb?</h1><p>The ingest checked {native["chaptersScanned"]} New Testament chapters. It found {len(records)} links between an explicit Greek subject and its verb for {len(by_person)} indexed identities. The earlier clause index omitted the verb in {native["previous"].get("predicate omitted", 0)} of those links.</p>'
    body += '<p>Each row gives the noun and verb in the source edition. A grammatical subject can act, receive an action or appear inside quoted speech. Open the passage to read it in context. The identity comes from the cited chapter annotation.</p>'
    body += '<p><a href="evidence.json">Download all Greek words, identity evidence and review decisions (JSON)</a> · <a href="processes.json">Ingest process register (JSON)</a></p>'
    outcomes = {"same named argument": "Already linked to this verb", "different argument or role": "Earlier index recorded another role", "no personal role at predicate": "Earlier index had the verb without this person", "predicate omitted": "Verb missing from earlier clause index"}
    if repair_plan:
        from markdown import markdown
        plan_source = repair_plan.read_text()
        source_dir = "../../evaluations/bible-translation/nt-person-histories/"
        for original, published in {
            "jesus-origin-d30ac587.json": "/people/jesus/coverage/origin.json",
            "d30ac587-all.tar.gz": "/people/jesus/coverage/",
            "greek-relations-r1": "/people/greek-relationships/evidence.json",
        }.items():
            plan_source = plan_source.replace("(" + source_dir + original + ")", "(" + published + ")")
        plan = markdown(plan_source, extensions=["tables"]).replace("<table>", '<div class="case-table"><table>').replace("</table>", "</table></div>")
        plan_folder = folder / "next-ingest"
        plan_folder.mkdir(exist_ok=True)
        (plan_folder / "index.html").write_text(page("Next NT ingest repairs", plan, attribution, rev))
        body += '<p><a href="next-ingest/">Read the repair list and its Greek test passages for the next ingest</a></p>'
    ordered = sorted(by_person, key=lambda k: (people[k][0].casefold(), k))
    repeated = Counter(people[k][0] for k in ordered)
    labels = {k: people[k][0] + (" · " + k.rsplit("_", 1)[-1] if repeated[people[k][0]] > 1 else "") for k in ordered}
    jump = " · ".join(f'<a href="#{people[k][1]}">{escape(labels[k])}</a>' for k in ordered)
    body += details("Find a person in this evidence", "<p>" + jump + "</p>")
    for who in ordered:
        label, slug = labels[who], people[who][1]
        rows = by_person[who]
        body += f'<section id="{slug}"><h2><a href="../{slug}/">{escape(label)}</a></h2><p>{len(rows)} Greek subject–verb links. The earlier index omitted the verb in {native["byPerson"][who].get("predicate omitted", 0)}.</p>'
        for book in BOOKS:
            group = sorted((r for r in rows if r["predicate"].split(".")[0] == book),
                           key=lambda r: tuple(map(int, re.split(r"[.#]", r["predicate"])[1:])))
            if not group:
                continue
            cells = []
            for r in group:
                cells.append(f'<tr><th scope="row">{ref_link(r["predicate"])}</th><td lang="grc">{escape(r["subjectForm"])}</td><td lang="grc">{escape(r["verbForm"])}</td><td>{escape(outcomes[r["previous"]])}</td></tr>')
            table = '<div class="case-table"><table><thead><tr><th>Verse</th><th>Subject</th><th>Verb</th><th>Earlier coverage</th></tr></thead><tbody>' + "".join(cells) + '</tbody></table></div>'
            body += details(f'{BOOKS[book]} · {len(group)} subject–verb links', table)
        body += '</section>'
    decisions = [r for key, r in report["reviewed"].items() if key in report["admissions"]]
    body += '<h2 id="readings">What the Greek supports in context</h2><p>Two separate model sessions read the same Greek independently. One parsed each proposed relationship and the other challenged the actor, scope and direction. The following readings passed both checks.</p><ul>'
    for r in decisions:
        body += '<li>' + ref_link(r["claim"]["right"]) + ' · ' + escape(r["scope"].replace("-", " ")) + '. ' + escape(r["reviews"][0]["reason"]) + '</li>'
    body += '</ul>'
    (folder / "index.html").write_text(page("Greek subjects and verified readings", body, attribution, rev))
    (folder / "evidence.json").write_text(json.dumps(dict(revision=rev, attribution=attribution, subjects=records, verification=report), ensure_ascii=False, separators=(",", ":")) + "\n")
    (folder / "processes.json").write_text(json.dumps(read(snapshot / "producer-manifest.json")["processRegistry"], indent=2) + "\n")
    return by_person


def coverage_page(dest, label, who, seq, audit, attribution, rev, origin, has_subjects):
    if audit["revision"] != rev:
        raise ValueError("Coverage audit and source revision differ")
    entries = {e["id"]: e for e in seq["entries"]}
    leads = audit["gospelUnitsOutsideNamedReadings"].get(who, [])
    rows = []
    for case in audit["reviewCases"]:
        e = entries[case["episode"]]
        passages = [p.split("@")[0] for p in case["passages"].split(",")]
        rows.append(
            f'<tr><th scope="row"><a href="../#reading-{escape(e["id"])}">{escape(e["title"])}</a></th><td>{escape(case["disposition"])}</td><td>{refs(passages)}</td></tr>'
        )
    body = f"""<a href="../">← {escape(label)}’s history</a><h1>What the history covers</h1>
<p>The ingest reopened {audit["gospelChapters"]} Gospel chapters. Jesus’ history has {audit["jesusTimelineEpisodes"]} timeline episodes, {audit["jesusNamedReadings"]} named readings and {audit["jesusTemporalAnchors"]} time markers with Greek evidence. Related events can appear in the readings even when the actor is someone else.</p>
{origin_section(origin) if origin else ""}
{'<p><a href="/people/greek-relationships/#jesus">See the reprocessed Greek subject and verb links for Jesus</a></p>' if has_subjects else ""}
<h2>What needs another reading</h2><p>In {len(leads)} Gospel discourse units, the Greek role index identifies Jesus as a participant or speaker in verses outside every named passage reading. A reviewer can open these verses to decide whether they supply a new event, an additional witness, or context for an existing episode. One episode can span several units.</p>"""
    for book in ("Matt", "Mark", "Luke", "John"):
        chosen = [
            v for lead in leads for v in lead["verses"] if v.split(".")[0] == book
        ]
        if chosen:
            body += details(
                BOOKS[book] + " · passages to review", "<p>" + refs(chosen) + "</p>"
            )
    body += (
        f'<h2>Decisions from the submitted review</h2><p>These {len(rows)} candidate records were checked against the Greek packets. Open a title for the wording and its evidence. A nested episode also belongs to a broader episode.</p><div class="case-table"><table><thead><tr><th>Candidate</th><th>Disposition</th><th>Passages</th></tr></thead><tbody>'
        + "".join(rows)
        + "</tbody></table></div>"
    )
    gap = [
        v
        for v in audit["versesWithoutReviewedPredicate"]
        if v.split(".")[0] in {"Matt", "Mark", "Luke", "John"}
    ]
    body += (
        "<h2>Limits of this check</h2><p>The audit checks passage coverage, word addresses and links. A Greek word match alone cannot decide event identity across Gospels. These Gospel verses have text but no separately annotated predicate in the current source release.</p><p>"
        + refs(gap)
        + "</p>"
    )
    output = dest / "coverage"
    output.mkdir(exist_ok=True)
    if origin:
        (output / "origin.json").write_text(
            json.dumps(origin, ensure_ascii=False, indent=2) + "\n"
        )
    (output / "index.html").write_text(
        page("Coverage of Jesus’ history", body, attribution, rev)
    )


def narrative_overview(account, greek):
    body = [
        '<section id="gospel-history"><h2>'
        + escape(account["title"])
        + "</h2><p>"
        + escape(account["sequence"])
        + "</p>"
    ]
    for step in account["milestones"]:
        forms = defaultdict(list)
        for anchor in step["anchors"]:
            verse, pos = anchor["token"].split("#")
            if greek[verse].split()[int(pos) - 1] != anchor["form"]:
                raise ValueError(
                    "Overview differs from the Greek edition at " + anchor["token"]
                )
            forms[verse].append(escape(anchor["form"]))
        evidence = "".join(
            "<li>"
            + ref_link(verse)
            + ' · <span lang="grc">'
            + " ".join(words)
            + "</span></li>"
            for verse, words in forms.items()
        )
        body.append(
            "<h3>"
            + escape(step["heading"])
            + "</h3><p>"
            + escape(step["summary"])
            + "</p><p>"
            + refs(forms)
            + "</p>"
            + details("Greek words for this reading", "<ul>" + evidence + "</ul>")
        )
    return "".join(body) + "</section>"


def narrative_role_reading(anchor):
    body = []
    for role in anchor["roles"]:
        if "evidence" not in role:
            continue
        route = role["route"]
        if route == "chapter participant":
            reason = "The chapter review follows the same participant from a named mention to these words."
            if role.get("fullArgument") != role["argument"]:
                reason += " The Greek groups several participants. This link applies to the individual named here."
        elif route == "continued speaking turn":
            reason = "The review traces the storyteller to the earlier speaking turn. Characters inside the story keep their own roles."
        elif route == "identity reported in speech":
            reporter = role.get("reporter")
            who = (
                reporter.split("#person-", 1)[-1].split("_")[0]
                if reporter
                else "a speaker"
            )
            reason = (
                "The chapter connects the title and personal name in a statement reported by "
                + escape(who)
                + "."
            )
        elif route == "open reference alternatives":
            reason = (
                "The Greek review leaves the reference open. It records these possible antecedents: "
                + " or ".join(
                    " / ".join(escape(x["form"]) for x in choice["antecedents"])
                    for choice in role["alternatives"]
                )
                + "."
            )
        elif "nameWitness" in role:
            explanations = {
                "participant in named group": "The chapter links this argument to a group whose members are named together in the Greek.",
                "qualified personal name": "The Greek name and its identifying qualifier agree with the person’s name record for this verse.",
                "named antecedent of relative pronoun": "The Greek relative pronoun belongs to the same individual as the named participant in this unit.",
                "coordinated grammatical subject": "The Greek subject annotation joins nominative personal names with a conjunction and a plural verb.",
                "attributed speech with audience": "The speech annotation identifies who speaks and who hears this report.",
                "named letter speaker and first-person verb": "The letter names the speaker. The verb is first-person singular and the clause identifies the speaker as its actor."
            }
            reason = explanations[route]
            for field, label in [("roster", "Named group"), ("audienceEvidence", "Audience"), ("speakerBasis", "Speaker evidence")]:
                if role.get(field):
                    reason += " " + label + " · " + " · ".join(escape(x["form"] + " " + x["token"]) for x in role[field]) + "."
        else:
            continue
        evidence = " · ".join(
            ref_link(x["token"])
            + ' <span lang="grc">'
            + escape(x["form"])
            + "</span> (word "
            + escape(x["token"].split("#")[1])
            + ")"
            for x in role["evidence"]
        )
        body.append(
            "<p>"
            + reason
            + "</p><p>"
            + escape(role["role"].capitalize())
            + ' · <span lang="grc">'
            + " ".join(map(escape, role["argumentForms"]))
            + "</span> · "
            + escape(role["standing"])
            + "</p><p>"
            + evidence
            + "</p>"
        )
    return (
        details(
            "Greek evidence for the personal link · " + escape(anchor["form"]),
            "".join(body),
        )
        if body
        else ""
    )


def cited_role_reading(anchor, english):
    participants = anchor.get("contextParticipants", [])
    if not participants:
        return ""
    verse = anchor["predicate"].split("#")[0]
    body = "<p>" + ref_link(verse)
    if verse in english:
        body += " · " + escape(english[verse]) + " <small>BSB</small>"
    body += "</p><ul>"
    cited = {}
    labels = {
        "agent": "Person performing the action",
        "patient": "Person affected",
        "recipient": "Recipient",
        "experiencer": "Person experiencing it",
        "addressee": "Person addressed",
    }
    for person in participants:
        local = " · ".join(
            escape(f"{form} (word {addr.split('#')[1]})")
            for addr, form in zip(
                person["argument"], person["argumentForms"], strict=True
            )
        )
        sources = []
        for word in person["contextEvidence"]:
            ref = word["token"].split("#")[0]
            cited[ref] = True
            sources.append(
                f'{ref_link(ref)} <span lang="grc">{escape(word["form"])}</span> (word {escape(word["token"].split("#")[1])})'
            )
        reasons = []
        if person["sameParticipantEvidence"]:
            reasons.append("The review identifies the same participant at the cited words in the other clause.")
        for proof in person["sharedPredicateEvidence"]:
            other_role = labels.get(proof["role"], proof["role"]).lower()
            reasons.append(
                f'The other clause uses the same Greek verb and identifies the same {escape(other_role)}. '
                f'The review classifies that use as {escape(proof["occurrence"])}.'
            )
        body += f'<li><strong>{escape(labels.get(person["role"], person["role"].capitalize()))}</strong> · <span lang="grc">{local}</span><br>Evidence cited by the Greek review · {", ".join(sources)}<br>{" ".join(dict.fromkeys(reasons))}<br>Source assessment · {escape(person["standing"])}</li>'
    body += "</ul>"
    for ref in cited:
        if ref != verse and ref in english:
            body += (
                f"<p>{ref_link(ref)} · {escape(english[ref])} <small>BSB</small></p>"
            )
    return details(
        "How the Greek review connects the participants · " + anchor["form"], body
    )


def discovery_pages(folder, output, people, attribution, revision, cohort_path, english):
    summary = read(folder / "source-episode-coverage.json")
    records = folder / "source-episode-candidates.jsonl.gz"
    sha = hashlib.sha256(records.read_bytes()).hexdigest()
    if (
        summary["revision"] != revision
        or sha != summary["recordsSHA256"]
        or hashlib.sha256(cohort_path.read_bytes()).hexdigest()
        != summary["inputSHA256"]["cohort"]
    ):
        raise ValueError("Source discovery and person history releases differ")
    by_person = defaultdict(list)
    with gzip.open(records, "rt") as stream:
        for line in stream:
            row = json.loads(line)
            by_person[row["person"]].append(row)
    dest = output / "source-discovery"
    dest.mkdir(parents=True, exist_ok=True)
    (dest / records.name).write_bytes(records.read_bytes())
    (dest / "coverage.json").write_bytes(
        (folder / "source-episode-coverage.json").read_bytes()
    )
    body = "<h1>What the Greek ingest found for each person</h1>"
    total, covered = summary["people"], summary["peopleWithCandidates"]
    body += f"<p>Across {summary['bookCount']} books, the ingest proposed {summary['candidates']:,} passage readings for {covered} of {total} indexed identities. For {total - covered} identities it has no candidate. A candidate collects consecutive verses in one source unit that link a person to a predicate. Separate rows preserve the voice, role and polarity recorded in the Greek review.</p>"
    body += "<p>The producer uses Greek words, local participants and previously recorded clause roles. It can run with every editorial episode list withheld. These candidates still need verification before they can establish an event or its place in a person’s timeline.</p>"
    body += '<p><a href="coverage.json">Coverage by identity (JSON)</a> · <a href="source-episode-candidates.jsonl.gz" download>Download all candidates with Greek word addresses and evidence (gzip)</a></p>'
    manifest_file = folder / "producer-manifest.json"
    if manifest_file.exists():
        manifest = read(manifest_file)
        if manifest["scriptureRevision"] != revision or manifest["products"].get(records.name) != sha:
            raise ValueError("Discovery manifest describes different candidates")
        (dest / "producer-manifest.json").write_bytes(manifest_file.read_bytes())
        body += '<p><a href="producer-manifest.json">Open the process register, source hashes and replay manifest (JSON)</a></p>'
    else:
        (dest / "producer-manifest.json").unlink(missing_ok=True)
    graph_receipt = folder / "witness-graph.json"
    if graph_receipt.exists():
        receipt = read(graph_receipt)
        graph_file = folder / "proposed-witness-links.nq.gz"
        if receipt["sourceSHA256"] != sha or hashlib.sha256(graph_file.read_bytes()).hexdigest() != receipt["sha256"]:
            raise ValueError("Witness RDF and frozen candidates differ")
        for asset in (graph_file, graph_receipt, folder / "qualified-person-mentions.jsonl.gz"):
            (dest / asset.name).write_bytes(asset.read_bytes())
        body += f'<p><a href="proposed-witness-links.nq.gz" download>Download {receipt["relationships"]:,} proposed witness relationships as RDF</a> · <a href="witness-graph.json">Graph checksum and readback</a> · <a href="qualified-person-mentions.jsonl.gz" download>Download qualified Greek name records</a></p>'
    if (folder/"clause-timelines.json").exists():
        for asset in ("clause-timelines.json","clause-timelines.nq.gz"):
            (dest/asset).write_bytes((folder/asset).read_bytes())
        timelines = read(folder / "clause-timelines.json")
        if "coverage" in timelines:
            coverage_counts = Counter(v["status"] for v in timelines["coverage"].values())
            body += "<h2>What reached the person histories</h2><p>All " + str(len(timelines["coverage"])) + " indexed identities were checked. Each identity appears once below, under the strongest evidence the clause review found.</p><ul>" + "".join(
                "<li>" + label + " · " + str(coverage_counts[key]) + "</li>" for key, label in [
                    ("event reading", "An action or experience in a passage"), ("other clause evidence", "Other clause evidence, such as a report or instruction"),
                    ("name reference", "A Greek name reference"), ("unresolved", "Personal identification still open")]) + "</ul>"
        body += '<p>Download the <a href="clause-timelines.json">clause-based timelines and Greek evidence</a> or their <a href="clause-timelines.nq.gz" download>RDF graph</a>.</p>'
    comparison = folder / "comparison.json"
    if comparison.exists():
        d = read(comparison)
        if d["frozenCandidatesSHA256"] != sha or d["revision"] != revision:
            raise ValueError("Comparison describes different candidates")
        (dest / "comparison.json").write_bytes(comparison.read_bytes())
        body += "<h2>How the passage checks did</h2><p>These checks are replayed as regressions. Philip in Acts 8:38 was missed in the original additional-passage check and informed the cross-clause repair. Each check looks for a specific person, predicate, role, polarity and, where specified, the status of the action. All tested misses are shown.</p>"
        for group, label in [
            ("held-out", "Additional passages"),
            ("development", "Development passages"),
        ]:
            outcomes = d["bySet"][group]
            body += f"<p><strong>{label}.</strong> Found {outcomes.get('found', 0)} of {outcomes.get('missed', 0) + outcomes.get('found', 0)} expected links. Withheld {outcomes.get('withheld', 0)} of {outcomes.get('withheld', 0) + outcomes.get('false link', 0)} tested wrong links.</p>"
            items = []
            for r in d["targeted"]:
                if r["set"] != group:
                    continue
                verdict = (
                    ("Found" if r["passed"] else "Missed")
                    if r["expected"] == "yes"
                    else ("Correctly withheld" if r["passed"] else "Incorrectly linked")
                )
                items.append(
                    f"<li>{escape(verdict)} · {ref_link(r['predicate'])} · {escape(r['reading'])}</li>"
                )
            body += details(
                label + " and their results", "<ul>" + "".join(items) + "</ul>"
            )
        body += '<section id="jesus-audit"><h2>What the Greek ingest found for the Jesus audit</h2><p>Each episode is counted once, under its closest match. A role on a selected Greek word supports part of the episode. Other details and the order of events need their own evidence.</p>'
        for category, label in [
            ("participant on selected predicate", "Jesus has a participant role on a selected action"),
            ("speaker on selected predicate", "Jesus is the speaker on a selected action"),
            ("subject syntax on selected predicate", "Jesus is the grammatical subject on a selected action"),
            ("open alternative on selected predicate", "Jesus is a possible referent on a selected action"),
            ("focal verse only", "A Jesus link elsewhere in the focal verse"),
            ("surrounding passage only", "A Jesus link elsewhere in the passage"),
            ("open alternative elsewhere in passage", "An open Jesus reference elsewhere in the passage"),
            ("no personal candidate in passage", "No Jesus candidate in the passage"),
        ]:
            cases = [case for case in d["episodes"] if case["strongest"] == category]
            if cases:
                lines = []
                for case in cases:
                    example = case.get("example")
                    link = f' · <a href="jesus/#c-{escape(example["candidate"])}">Read the evidence</a>' if example else ""
                    lines.append("<li>" + escape(case["title"]) + link + "</li>")
                body += details(f"{len(cases)} · {label}", "<ul>" + "".join(lines) + "</ul>")
        body += "</section>"
        body += '<p><a href="comparison.json">Open all checks, including the comparison with the 106 Jesus audit candidates (JSON)</a></p>'
    else:
        (dest / "comparison.json").unlink(missing_ok=True)
    person_rows = []
    labels = Counter(people[who][0] for who in summary["byPerson"])
    for who in sorted(summary["byPerson"], key=lambda k: (people[k][0].casefold(), k)):
        name, slug = people[who]
        if labels[name] > 1:
            name += " · " + who.rsplit("_", 1)[-1]
        rows = by_person.get(who, [])
        if Counter(r["track"] for r in rows) != Counter(summary["byPerson"][who]):
            raise ValueError("Person candidate counts differ for " + who)
        if not rows:
            person_rows.append(
                f'<li id="{slug}" data-name="{escape(name.casefold())}"><a href="/people/{slug}/"><strong>{escape(name)}</strong><small>No candidate · open indexed passages</small></a></li>'
            )
            continue
        person_rows.append(
            f'<li id="{slug}" data-name="{escape(name.casefold())}"><a href="{slug}/"><strong>{escape(name)}</strong><small>{len(rows):,} passage candidates</small></a></li>'
        )
        intro = f'<a href="../">← Source discovery for all people</a><h1>Greek passage candidates for {escape(name)}</h1><p>{len(rows):,} candidates in witness reading order. Open a passage to read the text. The complete record includes the underlying word addresses and identity evidence for each role.</p><p><a href="/people/{slug}/">Open the full person history</a></p>'
        by_book = defaultdict(list)
        for r in rows:
            by_book[r["first"].split(".")[0]].append(r)
        for b in BOOKS:
            if b not in by_book:
                continue
            items = []
            for r in sorted(
                by_book[b],
                key=lambda x: tuple(
                    map(int, re.split(r"[.#]", x["anchors"][0]["predicate"])[1:])
                ),
            ):
                evidence = []
                for a in r["anchors"]:
                    roles = ", ".join(dict.fromkeys(s["role"] for s in a["roles"]))
                    evidence.append(
                        f'<span lang="grc">{escape(a["form"])}</span> ({escape(roles)})' + cited_role_reading(a, english) + narrative_role_reading(a)
                    )
                text_range = refs([r["first"], r["last"]])
                description = (
                    "grammatical subject only"
                    if r["track"] == "grammar"
                    else " · ".join([("Open identity alternative" if r["track"] == "open" else r["track"]), r["occurrence"], r["polarity"]])
                )
                items.append(
                    f'<li id="c-{r["id"]}">{text_range} · {escape(description)}<br>{" · ".join(evidence)}</li>'
                )
            intro += details(
                f"{BOOKS[b]} · {len(items)} candidates",
                "<ul>" + "".join(items) + "</ul>",
            )
        path = dest / slug
        path.mkdir(exist_ok=True)
        (path / "index.html").write_text(
            page("Greek discovery for " + name, intro, attribution, revision)
        )
    body += (
        '<h2>Results by person</h2><label class="search" hidden>Find a person<input type="search" id="search"></label><p id="no-results" hidden>No matches.</p><section class="directory"><ul>'
        + "".join(person_rows)
        + "</ul></section>"
    )
    (dest / "index.html").write_text(
        page("Greek source discovery", body, attribution, revision)
    )
    active = {people[who][1] for who, rows in by_person.items() if rows}
    for old in dest.glob("*/index.html"):
        if old.parent.name not in active and "<title>Greek discovery for " in old.read_text():
            old.unlink()
            if not any(old.parent.iterdir()):
                old.parent.rmdir()
    return summary["byPerson"]


def register_comparison(dest, path, baseline_file, baseline, attribution, rev):
    audit = read(path)
    if (
        audit["schema"] != "nt-paul-register-comparison/1"
        or audit["person"] != baseline["person"]
        or audit["revision"] != rev
        or audit["baselineSHA256"]
        != hashlib.sha256(baseline_file.read_bytes()).hexdigest()
        or audit["candidateSHA256"] != baseline["candidateSHA256"]
    ):
        raise ValueError("Comparison belongs to a different frozen person dossier")
    count = audit["counts"]
    witnesses = sum(
        n for kind, n in count["rowTypes"].items() if kind != "Diagnostic control"
    )
    concordance = audit["nameConcordance"]
    by_disposition = {}
    for kind, decisions in count["decisions"].items():
        if kind != "Diagnostic control":
            for label, total in decisions.items():
                by_disposition[label] = by_disposition.get(label, 0) + total
    title = "Paul and Saul · comparing the audits with the Greek"
    body = [
        f'<p><a href="../">Paul’s history</a> · <a href="../evidence-audit.json">Frozen dossier</a> · <a href="evidence.json">Download comparison and word addresses (JSON)</a></p><h1>{escape(title)}</h1>',
        f'<p>The independent name search found {concordance["tokens"]} occurrences of the apostle’s names in {concordance["distinctVerses"]} verses. The frozen index contains {concordance["indexedVerses"]} of those verses. It published {audit["baseline"]["episodes"]} timeline episodes. The examples below show what falls between those two measures.</p>',
        '<nav class="jump" aria-label="Comparison sections"><a href="#examples">Greek evidence</a><a href="#comparison">Independent reviews</a><a href="#register">Inspect each record</a></nav>',
        '<h2 id="examples">What the Greek supports and where the ingest loses it</h2>',
    ]
    for ex in audit["examples"]:
        body.append(
            f'<p><strong>{ref_link(ex["verse"])}</strong> · <span lang="grc">{escape(ex["phrase"])}</span><br>{escape(ex["description"])}</p>'
        )
    body.append("<h2>Where the canonical evidence ends</h2><ul>")
    body.extend("<li>" + escape(item) + "</li>" for item in audit["limits"])
    body.append('</ul><h2 id="comparison">What the independent reviews found</h2>')
    body.append(
        f'<p>Before seeing the submitted register, the full-NT Greek review proposed {audit["independent"]["corpusClauses"]} Paul clauses, and the person-specific audit nominated {audit["independent"]["individualNominations"]} episodes. Among the {witnesses} submitted biographical records, the first review cited the same focal verse for {count["sameFocus"]["corpus"]}, the second for {count["sameFocus"]["individual"]}, and at least one for {count["sameFocus"]["either"]}. The same verse can contain several actions. A review can also describe the same scene from a neighboring verse.</p>'
    )
    diff = count["greek"]["berean"]["fullVerse"].get("unmatched", 0)
    body.append(
        f'<p>We compared the register against the pinned Nestle 1904 transcription and against the Berean Greek words used by the Reader. {count["greek"]["nestle"]["fullVerse"].get("exact Greek", 0)} of {len(audit["rows"])} submitted full verses reproduce the Nestle transcription exactly. For {diff} records the complete verse differs in the Reader even after disregarding accents, punctuation and case.</p>'
    )
    body.append(
        "<p>Across the "
        + str(witnesses)
        + " biographical witness records, the review returned "
        + escape(
            ", ".join(
                f"{n} {label}"
                for label, n in sorted(by_disposition.items(), key=lambda x: -x[1])
            )
        )
        + ". The diagnostic controls have their own counts below.</p>"
    )
    body.append(
        '<h2 id="register">Record-by-record comparison</h2><p>Open a row for the submitted passage, the reviewer’s narrower reading, reservations, and the Greek it cited. Each verdict concerns the submitted title and account within the supplied passages. Order was assessed separately. A held row lacked uniquely located Greek evidence for part of the decision. These are review results. The ontology requires its own admission checks.</p>'
    )
    for kind in count["rowTypes"]:
        rows = [r for r in audit["rows"] if r["kind"] == kind]
        statuses = count["decisions"][kind]
        body.append(
            "<h3>"
            + escape(kind)
            + f" ({len(rows)})</h3><p>"
            + escape(" · ".join(f"{n} {label}" for label, n in statuses.items()))
            + "</p>"
        )
        for r in rows:
            v = r["verification"]
            verdict = v.get("disposition")
            if not verdict:
                raise ValueError("Comparison has an unreviewed record")
            info = [
                f'<p>{ref_link(r["anchor"])} · Frozen index: {escape(r["index"])}.</p>',
                '<p>Submitted Greek focus: <span lang="grc">'
                + escape(r["submittedFocus"])
                + "</span>. Match in the Reader: "
                + escape(r["editions"]["berean"]["focus"])
                + ".</p>",
            ]
            if r["timelinePassages"]:
                info.append(
                    "<p>Published timeline passages containing this verse: "
                    + escape(", ".join(r["timelinePassages"]))
                    + ".</p>"
                )
            else:
                info.append(
                    "<p>No published timeline passage contains this focal verse.</p>"
                )
            for key, label in [
                ("berean", "Reader · Berean Greek"),
                ("nestle", "Nestle 1904"),
            ]:
                if "fullText" in r["editions"][key]:
                    info.append(
                        "<p>"
                        + label
                        + '<br><span lang="grc">'
                        + escape(r["editions"][key]["fullText"])
                        + "</span></p>"
                    )
            if v.get("reading"):
                info.append(
                    "<p><strong>Reviewer’s reading</strong> · "
                    + escape(v["reading"])
                    + "</p>"
                )
            if v.get("limitation") or v.get("reason"):
                info.append(
                    "<p><strong>Limit</strong> · "
                    + escape(v.get("limitation") or v["reason"])
                    + "</p>"
                )
            for e in v.get("unresolvedCitations", []):
                info.append(
                    "<p>Source check: "
                    + escape(e["verse"] + " · " + e["quote"] + " · " + e["reason"])
                    + ".</p>"
                )
            if v.get("missingEvidenceRoles"):
                info.append(
                    "<p>Missing word evidence: "
                    + escape(", ".join(v["missingEvidenceRoles"]))
                    + "</p>"
                )
            if v.get("order"):
                info.append("<p>Order: " + escape(v["order"]) + ".</p>")
            if v.get("evidence"):
                info.append(
                    "<ul>"
                    + "".join(
                        "<li>"
                        + ref_link(e["verse"])
                        + ' · <span lang="grc">'
                        + escape(e["quote"])
                        + "</span> · "
                        + escape(e["function"])
                        + "</li>"
                        for e in v["evidence"]
                    )
                    + "</ul>"
                )
            body.append(
                details(
                    escape(f'{r["id"]} · {r["submittedTitle"]} · {verdict}'),
                    "".join(info),
                )
            )
    out = dest / "audit-comparison"
    out.mkdir(parents=True,exist_ok=True)
    (out/"index.html").write_text(page(title,"".join(body),attribution,rev))
    (out/"evidence.json").write_bytes(path.read_bytes())


def generate(snapshot, output, reading_text=None, origin_report=None, repair_plan=None, discovery=None, review_baselines=(), comparisons=(), ask_comparisons=None):
    cohort = read(snapshot / "cohort.json")
    rev = cohort["skills_revision"]
    attribution = cohort["source"]["attribution"]
    origin = read(origin_report) if origin_report else None
    if origin:
        source = next(
            d
            for d in read(snapshot / "people-index.json")["people"]
            if d["subject"] == origin["person"]
        )
        folder = snapshot / source["path"]
        if origin["revision"] != rev or any(
            hashlib.sha256((folder / filename).read_bytes()).hexdigest()
            != origin[field]
            for filename, field in [
                ("time-chain.json", "timelineSHA256"),
                ("sequence.json", "sequenceSHA256"),
            ]
        ):
            raise ValueError("Episode origin report and the supplied timeline differ")
    directory = {r["canonical_id"]: r for r in cohort["people"]}
    english = reader_text(reading_text)
    greek_file = snapshot / "greek-passages.json.gz"
    greek = {}
    if greek_file.exists():
        with gzip.open(greek_file, "rt") as f:
            packet = json.load(f)
        if packet["revision"] != rev:
            raise ValueError("Mixed Greek editions")
        greek = packet["verses"]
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
                source_evidence = read(evidence)
                seq["indirect"] = source_evidence.get("indirect", [])
                account = source_evidence.get("account", {})
                if isinstance(account, dict) and account.get("showOnPersonPage"):
                    if account["person"] != who or account["revision"] != rev:
                        raise ValueError("Overview belongs to another person or edition")
                    seq["overview"] = account
            if seq["summary"]["revision"] != rev or seq["summary"]["person"] != who:
                raise ValueError(who)
            prefix = f"urn:scripture:history:sequence:{rev}:{key}:entry:"
            for e in seq["entries"]:
                all_events[prefix + e["id"]] = e
        history_file = f.with_name("witness-history.json")
        history = read(history_file) if history_file.exists() else None
        if history and (history["subject"] != who or history["revision"] != rev):
            raise ValueError("Mixed witness history")
        if not chain["states"] and not history:
            continue
        label = (
            directory[who]["label"] if who in directory else chain["states"][0]["label"]
        ).replace("_", " ")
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
            "person-Mary_Magdalene_Mat.27.56-Jhn": "mary-magdalene",
        }.get(key, key.lower().replace("_", "-"))
        if not re.fullmatch("[a-z0-9.-]+", slug):
            raise ValueError(key)
        names = [n for n in cases["cases"] if n["person"] == who]
        rows.append((label, slug, chain, seq, names, history))
    if len(rows) != len({r[1] for r in rows}):
        raise ValueError("Duplicate public person path")
    if discovery is None and (snapshot / "source-episode-coverage.json").exists():
        discovery = snapshot
    candidate_counts = {}
    if discovery:
        candidate_counts = discovery_pages(discovery, output, {r[2]["subject"]: (r[0], r[1]) for r in rows}, attribution, rev, snapshot / "cohort.json", english)
    ask_people=set()
    comparison_links=""
    if ask_comparisons:
        from person_history_audit_pages import publish_ask_comparisons
        ask_people, comparison_links=publish_ask_comparisons(ask_comparisons,output,{r[2]["subject"]:(r[0],r[1]) for r in rows},attribution,rev,page,details,ref_link)
    audit_people=set()
    if discovery and (discovery/"person-audits"/"index.json").is_file():
        from person_history_audit_pages import publish_history_audits
        audit_people=publish_history_audits(discovery,output,{r[2]["subject"]:(r[0],r[1]) for r in rows},attribution,rev,page,details,ref_link,BOOKS,comparison_links)
    clause_people={}
    clause_coverage={}
    if discovery and (discovery/"clause-timelines.json").is_file():
        timelines=read(discovery/"clause-timelines.json")
        if timelines["revision"]!=rev or timelines["candidatesSHA256"]!=read(discovery/"source-episode-coverage.json")["recordsSHA256"]:
            raise ValueError("Clause timeline and discovery witnesses differ")
        clause_people=timelines["people"]
        clause_coverage=timelines.get("coverage", {})
        if "coverage" in timelines and set(clause_coverage) != set(directory):
            raise ValueError("Incomplete person coverage in Greek clause release")
    subjects = source_relationships(snapshot, output, {r[2]["subject"]: (r[0], r[1]) for r in rows}, attribution, rev, repair_plan)
    index = []
    counts = Counter()
    comparison_by_person = {}
    for file in comparisons:
        who=read(file)["person"]
        if who in comparison_by_person:
            raise ValueError("Repeated person comparison")
        comparison_by_person[who]=file
    baselines = {}
    for baseline_file in review_baselines:
        baseline = read(baseline_file)
        if baseline["revision"] != rev or baseline["person"] in baselines:
            raise ValueError("Mismatched or repeated person review baseline")
        baselines[baseline["person"]] = (baseline_file, baseline)
    if comparison_by_person.keys() - baselines.keys():
        raise ValueError("A comparison needs its original frozen baseline")
    witness_audit = None
    if discovery and (discovery / "person-witness-audit.json").exists():
        witness_audit = read(discovery / "person-witness-audit.json")
        if witness_audit["candidateSHA256"] != read(discovery / "source-episode-coverage.json")["recordsSHA256"] or witness_audit["revision"] != rev:
            raise ValueError("Person audit describes a different Greek release")
    duplicate = Counter(r[0] for r in rows)
    for label, slug, chain, seq, names, history in sorted(
        rows, key=lambda r: r[0].casefold()
    ):
        group = chain["subject"] not in directory or label in {
            "Hebrews",
            "Scythians",
            "Parthians",
        }
        if duplicate[label] > 1 and history:
            label += " · " + chain["subject"].split("#person-")[1].split("_")[-1]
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
        dest = output / slug
        dest.mkdir(parents=True, exist_ok=True)
        books = ""
        if history:
            passages = history["passages"]
            count = len(passages)
            note = (
                (note + " · " if n else "")
                + f"{count:,} source "
                + ("passage" if count == 1 else "passages")
            )
            books = book_pages(
                dest, slug, label, history, greek, english, attribution, rev
            )
        actions=clause_people.get(chain["subject"],[])
        if actions:
            note += f" · {len(actions)} Greek clause " + ("reading" if len(actions)==1 else "readings")
        elif chain["subject"] in clause_coverage:
            standing = clause_coverage[chain["subject"]]["status"]
            note += " · " + {
                "other clause evidence": "Other Greek clause evidence",
                "name reference": "Greek name reference",
                "unresolved": "Personal clause evidence unresolved",
            }[standing]
        index.append(
            (
                kind,
                f'<li data-name="{escape(searched.casefold())}"><a href="/people/{slug}/"><strong>{escape(label)}</strong><small>{note}</small></a></li>',
            )
        )
        summary = f"{note.capitalize()}."
        if history and not n:
            summary += " The available history is arranged by passage within each book."
        intro = f'<h1>{escape(label)}</h1><p class="lead">{summary}</p><p class="standing">Editorial reconstruction · awaiting review</p>'
        if chain["subject"] in ask_people:
            intro += '<p><a href="ask-audit/">Compare the live Ask answers and inspect the Greek audit</a></p>'
        if chain["subject"] in audit_people:
            intro += '<p><a href="ingest-audit/">Read the detailed person history, witness register and ingest audit</a></p>'
        if chain["subject"] in baselines:
            path, baseline = baselines[chain["subject"]]
            if baseline["slug"] != slug:
                raise ValueError("Personal review baseline and published identity disagree")
            if chain["subject"] not in comparison_by_person and (baseline["published"]["indexedPassages"] != len(history["passages"]) or baseline["timelineEpisodes"] != n or hashlib.sha256((snapshot/"source-episode-candidates.jsonl.gz").read_bytes()).hexdigest() != baseline["candidateSHA256"]):
                raise ValueError("Current dossier and comparison input disagree")
            # register_comparison checks the historical candidate and baseline fingerprints.

            (dest / "evidence-audit.json").write_bytes(path.read_bytes())
            intro += '<p><a href="evidence-audit.json">Open the pre-review evidence audit (JSON)</a></p>'
            if chain["subject"] in comparison_by_person:
                register_comparison(dest, comparison_by_person[chain["subject"]], path, baseline, attribution, rev)
                intro += '<p><a href="audit-comparison/">Compare the independent audits with the Greek evidence</a></p>'
        if seq:
            intro += (
                '<nav class="jump" aria-label="Sections">'
                + ('<a href="#timeline">Timeline</a>' if n else "")
                + ('<a href="#clause-timeline">Greek clause evidence</a>' if chain["subject"] in clause_people or chain["subject"] in clause_coverage else "")
                + ('<a href="#books">Witness history by book</a>' if history else "")
                + (
                    '<a href="#witnesses">Passage readings</a>'
                    if seq["entries"]
                    else ""
                )
                + '<a href="#passages">Passage index</a></nav>'
            )
        if chain["subject"] in candidate_counts:
            count = sum(candidate_counts[chain["subject"]].values())
            if count:
                intro += f'<p><a href="/people/source-discovery/{slug}/">Inspect {count:,} passage candidates from the Greek ingest</a></p>'
            else:
                intro += f'<p><a href="/people/source-discovery/#{slug}">Source discovery found no personal passage candidate for this identity</a></p>'
        if chain["subject"] in subjects:
            intro += f'<p><a href="/people/greek-relationships/#{slug}">Greek subject and verb evidence ({len(subjects[chain["subject"]])} links)</a></p>'
        if slug == "jesus" and (snapshot / "coverage-audit.json").exists():
            audit = read(snapshot / "coverage-audit.json")
            coverage_page(
                dest, label, chain["subject"], seq, audit, attribution, rev, origin, chain["subject"] in subjects
            )
            intro += '<p><a href="coverage/">See coverage, review decisions and passages still to investigate</a></p>'
        if witness_audit and witness_audit["person"] == chain["subject"]:
            audit = witness_audit
            (dest / "evidence-audit.json").write_bytes((discovery / "person-witness-audit.json").read_bytes())
            audit_rows = "".join("<tr><td>" + escape(row["passage"]) + "</td><td>" + escape(row["question"]) + "</td><td>" + escape(row["disposition"]) + "</td></tr>" for row in audit["decisions"])
            audit_body = "<p>The prior passage index contained " + str(audit["baseline"]["nameVerses"]) + " of the " + str(len(audit["epithetVerses"])) + " verses that call Mary Magdalene by her epithet. The rebuilt index contains " + str(audit["current"]["nameVerses"]) + ". With Mark’s longer ending set aside, it contains all " + str(audit["shorterWitness"]["epithetVerses"]) + ".</p>"
            audit_body += f'<p>The source-only index contains {audit["current"]["indexedPassages"]} verses. The published index contains {audit["published"]["indexedPassages"]}. An editor also included Matthew 27:55, where Matthew starts describing the women he names in verse 56.</p>'
            audit_body += f'<p>The Greek ingest supplied {audit["sourceCandidates"]} passage candidates. The timeline presents {audit["timelineEpisodes"]} editorially selected episodes. The separate subject–verb count covers singular named subjects. The new evidence also covers coordinated subjects, group members, speakers, audiences and a named antecedent of a relative pronoun.</p>'
            audit_body += "<p>The Greek ingest independently proposes links between people and clauses. Editors selected and ordered the timeline episodes. The supplied workbook was compared after the extraction.</p><div class='case-table'><table><thead><tr><th>Witness</th><th>Reading under review</th><th>Publication decision</th></tr></thead><tbody>" + audit_rows + "</tbody></table></div><p><a href='evidence-audit.json'>Download the evidence checks, Greek word addresses and release hashes</a></p>"
            audit_body = audit_body.replace("href='evidence-audit.json'", f"href='/people/{slug}/evidence-audit.json'")
            coverage = dest / "coverage"
            coverage.mkdir(exist_ok=True)
            (coverage / "index.html").write_text(page(label + " · Canonical evidence audit", f'<p><a href="/people/{slug}/">← {escape(label)}’s history</a></p><h1>Canonical evidence audit</h1>' + audit_body, attribution, rev))
            intro += '<p id="evidence-audit"><a href="coverage/">Read the canonical evidence audit and all 25 passage decisions</a></p>'
        overview = narrative_overview(seq["overview"], greek) if seq and seq.get("overview") else ""
        if overview:
            intro += '<p><a href="#gospel-history">Read the four-Gospel overview</a></p>'
        body = subject_page(chain, seq, all_events, names, clause_timeline(actions,english,slug,clause_coverage.get(chain["subject"]),history["passages"] if history else []))
        dest = output / slug
        dest.mkdir(parents=True, exist_ok=True)
        (dest / "index.html").write_text(
            page(
                label,
                intro + overview + books + body,
                attribution + " Indexed identity " + chain["subject"],
                rev,
            )
        )
    start = f'<h1>People histories</h1><p class="lead">Browse {counts["People"]} indexed identities and {counts["Groups"]} groups in the New Testament. Read the passages for each name and follow the timeline where the text establishes an order.</p>'
    if discovery:
        start += '<p><a href="/people/source-discovery/">See what the Greek ingest found for each person without an episode checklist</a></p>'
    if subjects:
        start += '<p><a href="/people/greek-relationships/">Explore Greek subject and verb evidence by person</a></p>'
    by_slug = {slug: label for label, slug, *_ in rows}
    featured = "".join(
        f'<a href="/people/{slug}/">{escape(by_slug[slug])}</a>'
        for slug in ("jesus", "paul", "peter", "mary-magdalene", "thomas")
        if slug in by_slug
    )
    if featured:
        start += (
            '<nav class="jump" aria-label="Featured histories">' + featured + "</nav>"
        )
    start += '<label class="search" hidden>Find a person or group<input type="search" id="search" placeholder="Name or alias" autocomplete="off"></label><p id="no-results" hidden>No matches. Try another name.</p>'
    if audit_people:
        start += '<p><a href="/people/history-audits/">Explore the detailed person histories and ingest audits</a></p>'
    for kind in ["People", "Groups"]:
        start += f'<section class="directory"><h2>{kind}</h2><ul>{"".join(html for k, html in index if k == kind)}</ul></section>'
    (output / "index.html").write_text(
        page("People histories", start, attribution, rev)
    )
    print(
        f"Published {counts['People']} personal identities and {counts['Groups']} groups from {rev}."
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    parser.add_argument(
        "--out",
        type=Path,
        default=Path(__file__).resolve().parents[1] / "apps/reader-web/public/people",
    )
    parser.add_argument(
        "--reader-text",
        type=Path,
        help="Optional public-domain BSB text for reading alongside Greek evidence",
    )
    parser.add_argument(
        "--origin-report",
        type=Path,
        help="Verified source-only comparison for this snapshot",
    )
    parser.add_argument("--repair-plan", type=Path, help="Skills NT repair list in Markdown. Rendering it requires Python-Markdown.")
    parser.add_argument("--source-discovery", type=Path, help="Frozen source candidates and optional independent comparison")
    parser.add_argument("--review-baseline", action="append", type=Path, default=[], help="Frozen person evidence for an independent comparison")
    parser.add_argument("--register-comparison", action="append", type=Path, default=[], help="Reviewed external register tied to an exact person baseline")
    parser.add_argument("--ask-comparisons", type=Path, help="Person-specific live Ask answers and measured Greek findings")
    args = parser.parse_args()
    generate(args.snapshot, args.out, args.reader_text, args.origin_report, args.repair_plan, args.source_discovery, args.review_baseline, args.register_comparison, args.ask_comparisons)
