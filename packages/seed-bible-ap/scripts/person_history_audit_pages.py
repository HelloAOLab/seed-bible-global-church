"""Publish the audit dossiers with their Greek evidence, competing readings and measured ingest stages."""

from collections import defaultdict
from hashlib import sha256
from html import escape
import json
import re
from pathlib import Path

LABELS = {
    "person-John_Mat.3.1-Act": "John the Baptist",
    "person-John_Mat.4.21-Rev": "John son of Zebedee",
}


def public_roles(rows):
    return ", ".join(" · ".join(pair) for pair in rows) or "No clause reading here"


def publish_history_audits(
    folder, output, people, attribution, revision, page, details, ref_link, books, comparison_links=""
):
    audits = folder / "person-audits"
    if not (audits / "index.json").is_file():
        return set()
    read = lambda f: json.loads(f.read_bytes())
    index = read(audits / "index.json")
    if (
        index["revision"] != revision
        or index["currentReleaseSHA256"]
        != sha256((folder / "clause-timelines.json").read_bytes()).hexdigest()
    ):
        raise ValueError("Audit and displayed clause releases differ")

    def ref(v):
        if (
            re.fullmatch(r"[1-3]?[A-Za-z]+\.[1-9]\d*\.[1-9]\d*(?:#[1-9]\d*)?", v)
            and v.split(".")[0] in books
        ):
            return ref_link(v)
        return escape(v)

    directory = output / "history-audits"
    directory.mkdir(parents=True, exist_ok=True)
    workbook = (audits / "person-history-audits.xlsx").read_bytes()
    if sha256(workbook).hexdigest() != index["workbookSHA256"]:
        raise ValueError("Audit workbook and index fingerprints differ")
    (directory / "person-history-audits.xlsx").write_bytes(workbook)
    guides = (
        read(audits / "passage-guide.json")
        if (audits / "passage-guide.json").is_file()
        else {}
    )
    cards = []
    owners = set()
    for audit in index["people"]:
        key = audit["person"]
        owner = "https://skills.demo/scripture/kb#" + key
        name, slug = people[owner]
        name = LABELS.get(key, name)
        owners.add(owner)
        src = audits / key
        dest = output / slug / "ingest-audit"
        dest.mkdir(parents=True, exist_ok=True)
        if (
            sha256((src / "register.json").read_bytes()).hexdigest()
            != audit["registerSHA256"]
        ):
            raise ValueError("Different witness register for " + key)
        for filename in (
            "witness-register.csv",
            "ingest-findings.csv",
            "register.json",
            "readback.json",
        ):
            (dest / filename).write_bytes((src / filename).read_bytes())
        data = read(src / "register.json")
        diagnostics = read(src / "readback.json")
        proposals = read(src / "turn.json")["answer"]
        if (
            data["person"] != key
            or data["revision"] != revision
            or len(diagnostics) != audit["count"]
        ):
            raise ValueError("Wrong identity, revision or finding count in audit")
        body = [
            f'<p><a href="/people/{slug}/">← {escape(name)}’s history</a> · <a href="/people/history-audits/">All history audits</a></p>',
            f"<h1>{escape(name)} · History and evidence audit</h1>",
            f"<p>{audit['episodes']} proposed episodes · {audit['witnesses']} passage witnesses · {len(diagnostics)} detailed ingest findings</p>",
            '<nav class="jump" aria-label="Audit sections"><a href="#witness-register">History by book</a><a href="#findings">Ingest findings</a><a href="#sequence">Order and gaps</a><a href="#controls">Claims to withhold</a></nav>',
            '<p><a href="witness-register.csv" download>Download the witness register (CSV)</a> · <a href="ingest-findings.csv" download>Download findings and proposed repairs (CSV)</a> · <a href="register.json">Detailed history and order evidence (JSON)</a> · <a href="readback.json">Audit findings and Greek word addresses (JSON)</a></p>',
            '<h2 id="witness-register">History by book</h2><p>Each entry gives the audit’s proposed reading and the passage for checking it. Several passages may witness one episode. The comparison shows what the ingest located at the specific Greek word. Earlier episode reviews, where available, apply to the episode as a whole.</p>'
            + "<p>Origin of this register · " + escape(data["origin"]) + ".</p>",
        ]
        guide = guides.get(key, [])
        if guide:
            body.insert(
                -1,
                "<h2>Following the witnesses</h2>"
                + "".join(
                    "<p>"
                    + escape(para["text"])
                    + " "
                    + " · ".join(ref(v) for v in para["verses"])
                    + "</p>"
                    for para in guide
                ),
            )
        groups = defaultdict(list)
        for w in data["witnesses"]:
            groups[w["verse"].split(".")[0]].append(w)
        for book, rows in sorted(
            groups.items(),
            key=lambda pair: list(books).index(pair[0]) if pair[0] in books else 999,
        ):
            entries = []

            def verse_order(w):
                parts = w["verse"].split(".")
                return (
                    tuple(map(int, parts[1:]))
                    if len(parts) == 3 and all(n.isdigit() for n in parts[1:])
                    else (10000, 10000)
                )

            for w in sorted(rows, key=verse_order):
                earlier = w["earlierEpisodeReview"]
                entries.append(
                    "<li>"
                    + ref(w["verse"])
                    + details(
                        escape(w["witness"] or w["episode"]),
                        "<p>"
                        + escape(w["episode"])
                        + "</p><p>"
                        + escape(w["voice"])
                        + " · "
                        + escape(w["role"])
                        + "</p>"
                        + '<p lang="grc">'
                        + escape(w["greek"] or "Greek verse unavailable")
                        + "</p><p>Focal wording · "
                        + escape(w["proposedGreek"] or "unspecified")
                        + " · "
                        + escape(w["match"])
                        + (
                            "</p><p>Focal word · " + escape(w["predicate"])
                            if w["predicate"]
                            else ""
                        )
                        + (
                            "</p><p>This verse was outside the supplied audit window."
                            if w.get("withinDiscoveryWindow") is False
                            else ""
                        )
                        + "</p><p>Discovery · "
                        + escape(w["roleComparison"])
                        + ". Clause publication · "
                        + escape(public_roles(w["currentPublication"]))
                        + (
                            "</p><p>Existing history also cites this passage · "
                            + escape(" · ".join(w["existingStateDescriptions"]))
                            if w.get("existingStateDescriptions") else ""
                        )
                        + ".</p>"
                        + (
                            "<p><strong>Audit finding</strong> "
                            + escape(w["diagnosticFinding"])
                            + " <strong>Proposed repair</strong> "
                            + escape(w["proposedRepair"])
                            + "</p>"
                            if w.get("diagnosticFinding")
                            else ""
                        )
                        + (
                            "<p>Earlier Greek review of the episode · "
                            + escape(earlier["verdict"])
                            + ". "
                            + escape(earlier["reason"])
                            + "</p>"
                            if earlier
                            else "<p>Episode verification · awaiting an independent reading.</p>"
                        ),
                    )
                    + "</li>"
                )
            body.append(
                details(
                    escape(books.get(book, book)) + f" · {len(rows)} passage witnesses",
                    "<ol>" + "".join(entries) + "</ol>",
                )
            )
        independent = []
        for obs in data["sourceFirstObservations"]:
            claim = obs["proposal"]
            independent.append(
                "<li>" + ref(claim["verse"]) + " · " + escape(claim["claim"])
                + '<p lang="grc">' + escape(claim["quote"]) + "</p><p>"
                + escape(obs["quote"]["match"]) + ". Identity evidence · "
                + ref(claim["identityVerse"]) + ' <span lang="grc">'
                + escape(claim["identityQuote"]) + "</span>. "
                + escape(obs["comparison"]["status"]) + ".</p></li>"
            )
        body.append(
            "<h2>Earlier whole-NT Greek review</h2><p>This separate review started from the Greek corpus. Each observation shows the proposed claim, the words identifying the person and the result of looking those words up again.</p>"
            + details(f"{len(independent)} observations", "<ol>" + "".join(independent) + "</ol>")
            + "<p>" + escape(data["sourceFirstLimits"]) + "</p>"
        )
        body.append('<h2 id="findings">Where the ingest can improve</h2>')
        for row in diagnostics:
            p = row["proposal"]
            evidence = "".join(
                "<p>"
                + title
                + " · "
                + ", ".join(
                    escape(t["token"])
                    + ' <span lang="grc">'
                    + escape(t["form"] or "unlocated")
                    + "</span>"
                    for t in row["sourceEvidence"][k]
                )
                + "</p>"
                for title, k in [
                    ("Identity", "identityTokens"),
                    ("Clause", "supportTokens"),
                    ("Control", "controlTokens"),
                ]
                if row["sourceEvidence"][k]
            )
            changed = row["baselinePublication"] != row["currentPublication"]
            body.append(
                details(
                    escape(p["predicate"])
                    + " · "
                    + escape(p["greekForm"])
                    + " · "
                    + escape(p["standing"]),
                    "<p>"
                    + ref(p["predicate"])
                    + " · "
                    + escape(p["reading"])
                    + "</p><p>Proposed personal role · "
                    + escape(p["role"])
                    + "</p><p><strong>Audit finding</strong> "
                    + escape(p["issue"])
                    + "</p><p><strong>Proposed repair</strong> "
                    + escape(p["repair"])
                    + "</p><p><strong>Contrasting case</strong> "
                    + escape(p["control"])
                    + "</p>"
                    + "<p>Baseline readback · "
                    + escape(row["ingestStage"])
                    + ".</p>"
                    + (
                        "<p><strong>Changed in this release</strong> "
                        + escape(public_roles(row["baselinePublication"]))
                        + " → "
                        + escape(public_roles(row["currentPublication"]))
                        + "</p>"
                        if changed
                        else ""
                    )
                    + evidence,
                )
            )
        body.append(
            '<h2 id="sequence">Proposed order and open intervals</h2><p>The audit proposes these links for review. Each link carries its source and its stated degree of certainty.</p>'
        )
        episodes = {e["id"]: e["episode"] for e in data["episodes"]}
        temporal = [
            "<li>"
            + ref(e["verse"])
            + " · "
            + escape(e["standing"])
            + (" · unresolved episode reference" if not e["endpointsLocated"] else "")
            + details(
                escape(e["reason"]),
                "<p>"
                + escape(episodes.get(e["earlier"], e["earlier"]))
                + " → "
                + escape(episodes.get(e["later"], e["later"]))
                + '</p><p lang="grc">'
                + escape(e["greek"])
                + "</p>",
            )
            + "</li>"
            for e in data["order"]
        ]
        body.append(
            details(
                f"{len(temporal)} proposed links", "<ol>" + "".join(temporal) + "</ol>"
            )
        )
        body.extend("<p>" + escape(i) + "</p>" for i in data["openIntervals"])
        body.append('<h2 id="controls">Claims to withhold</h2>')
        body.extend(
            "<p>"
            + ref(c["verse"])
            + " · "
            + escape(c["claimToWithhold"])
            + " "
            + escape(c["why"])
            + "</p>"
            for c in data["controls"]
        )
        body.append(
            "<h2>Recommended ingest changes</h2><ol>"
            + "".join("<li>" + escape(p) + "</li>" for p in proposals["priorities"])
            + "</ol><p>"
            + escape(proposals["limits"])
            + "</p>"
        )
        (dest / "index.html").write_text(
            page(name + " · Evidence audit", "".join(body), attribution, revision)
        )
        cards.append(
            f'<li><a href="/people/{slug}/ingest-audit/"><strong>{escape(name)}</strong><small>{audit["episodes"]} proposed episodes · {audit["witnesses"]} passage witnesses</small></a></li>'
        )
    body = (
        '<p><a href="/people/">← People histories</a></p><h1>New Testament history audits</h1><p>These dossiers compare person histories with the Greek passage evidence and identify where the ingest lost a name, role, source voice or time relationship. The five highest-ranked people in the NT index were reviewed, with Mary Magdalene as a comparison case. The ranking measures indexed references.</p><p><a href="person-history-audits.xlsx" download>Download all six audits as an Excel workbook</a></p><section class="directory"><ul>'
        + "".join(cards)
        + "</ul></section><p>Each dossier combines a detailed person audit with a separate GPT-6.2 Astra xhigh inspection of selected Greek passages and the current ingest. Word addresses are checked against the frozen Berean Greek table. Proposed historical claims and temporal links carry their review standing.</p>"
    )
    verification = read(folder / "timeline-verification.json")
    body += (
        "<h2>What changed in the histories</h2><p>The shared ingest recovered "
        + str(verification["added"]) + " additional readings across "
        + str(verification["peopleWithAddedReadings"])
        + " people. Running it again with the editorial episode lists withheld produced identical clause histories.</p>"
        + '<ul><li><a href="/people/peter/#clause-timeline">Peter at the tomb, John 20:6</a> · Both names in “Simon Peter” identify the man who arrives and goes inside.</li>'
        + '<li><a href="/people/peter/ingest-audit/#findings">Peter remembers, Luke 22:61</a> · The narrator describes Peter remembering. The quoted prediction that follows has its own speaker.</li>'
        + '<li><a href="/people/mary-magdalene/#clause-timeline">The women at the tomb, Mark 16:6–8</a> · The instruction to the women and the narrator’s account of their response carry different labels.</li></ul>'
        + "<h2>A recurring gap</h2><p>Greek can express an ongoing action with two words. The current histories can lose the action when the parser records the form of “to be” separately from its participle. Compare John baptizing in John 3:23, Peter sleeping in Acts 12:6, and the two Marys sitting opposite the tomb in Matthew 27:61.</p>"
    )
    (directory / "index.html").write_text(
        page("New Testament history audits", body+comparison_links, attribution, revision)
    )
    return owners


def publish_ask_comparisons(folder, output, people, attribution, revision, page, details, ref):
    """Render the actual before/after Ask answers beside the source-checked diagnostic findings."""
    index = json.loads((folder / "index.json").read_bytes())
    live = json.loads((folder / "live-comparison.json").read_bytes())
    if index["revision"] != revision or live["revision"] != revision:
        raise ValueError("Personal history revisions differ")
    by_person = {}
    binding_file = folder / "bindings.json"
    if binding_file.exists():
        raw = binding_file.read_bytes()
        manifest = json.loads((folder / "release.json").read_bytes())
        register = json.loads(raw)
        if sha256(raw).hexdigest() != manifest["bindingsSHA256"] or register["revision"] != revision:
            raise ValueError("Different canonical identity register")
        hub = output / "history-audits"
        hub.mkdir(parents=True, exist_ok=True)
        (hub / "bindings.json").write_bytes(raw)
        for record in register["witnesses"]:
            if record["identity"]["owner"] != record["person"]:
                raise ValueError("Witness and canonical name have different owners")
            by_person.setdefault(record["person"], []).append(record)
    cards = []
    owners = set()
    for person in index["people"]:
        key = person["person"]
        owner = "https://skills.demo/scripture/kb#" + key
        name, slug = people[owner]
        src = folder / key
        dest = output / slug / "ask-audit"
        dest.mkdir(parents=True, exist_ok=True)
        case = live["people"][key]
        raw = (src / "readback.json").read_bytes()
        if sha256(raw).hexdigest() != case["findingsSHA256"]:
            raise ValueError("Diagnostic findings differ for " + key)
        rows = json.loads(raw)
        if len(rows) != person["count"] or any(r["addressCheck"] != "addresses located" for r in rows):
            raise ValueError("Unresolved source addresses for " + key)
        (dest / "findings.json").write_bytes(raw)
        graph = (src / "sequence.nq.gz").read_bytes()
        if sha256(graph).hexdigest() != case["rdfSHA256"]:
            raise ValueError("Different person graph")
        (dest / "sequence.nq.gz").write_bytes(graph)
        body = [f'<p><a href="/people/{slug}/">← {escape(name)}’s history</a> · <a href="/people/history-audits/">All audits</a></p>',
                f'<h1>{escape(name)} in Scripture Ask</h1>', '<h2>'+escape(case["question"])+'</h2>']
        for stage, label in (("after", "Live answer after the change"), ("before", "Earlier live answer")):
            run = case[stage]
            body.append("<h3>" + label + "</h3>")
            body.extend("<p>"+escape(line)+"</p>" for line in run["answer"].split("\n\n"))
            body.append("<p><small>" + escape(run["runRef"]) + "</small></p>")
        if case.get("detail"):
            detail = case["detail"]
            body += ["<h2>A specific question</h2>", "<h3>"+escape(detail["question"])+"</h3>"]
            for part in ("before", "after") if "before" in detail else ("after",):
                a = detail[part]
                label = ("Before" if part == "before" else "After") if "before" in detail else "Live result"
                body.append("<p>"+label+" · "+escape(a["status"])+"</p>")
                body.extend("<p>"+escape(t)+"</p>" for t in a["answer"].split("\n\n"))
                body.append("<p><small>"+escape(a["runRef"])+"</small></p>")
        if owner in by_person:
            body += ["<h2>How this person is identified</h2>",
                     "<p>The full canonical person ID is <code>"+escape(owner)+"</code>. Each entry identifies the Greek name, the action and any named place. The scene, catalogue event and situation class describe the source context. A personal action needs its own evidence.</p>"]
            for fact in by_person[owner]:
                ident = fact["identity"]
                ctx = fact["context"]
                fields = [("Name in the Greek", ident["token"]+" "+ident["form"]),
                          ("Method in the pinned chapter", ident["method"]), ("Personal role", fact["role"]),
                          ("Source state", ctx["state"]), ("Source scene", ctx["scene"]),
                          ("Scene review", ctx["sceneStanding"])]
                fields += [("Named place at "+p["token"]+" "+p["form"],p["owner"]) for p in fact["placeMentions"]]
                fields += [("Catalogue event at this verse",v) for v in ctx["eventIds"]]
                fields += [("Situation class for the scene",v) for v in ctx["situationKindIds"]]
                body.append(details(escape(fact["predicate"]+" · "+fact["role"]), "<dl>"+
                                    "".join("<dt>"+escape(k)+"</dt><dd><code>"+escape(v)+"</code></dd>" for k,v in fields)+"</dl>"))
            body.append('<p><a href="/people/history-audits/bindings.json" download>Download all checked identifiers and source addresses (JSON)</a></p>')
        body += ["<h2>What the Greek review found</h2>",
                 f"<p>Astra xhigh examined {person['verses']} selected verses. Each finding gives the proposed reading, the ingest stage, and a contrasting passage or clause. Greek word locations were checked against the source packets. The interpretations remain open to review.</p>"]
        for row in rows:
            p = row["proposal"]
            anchors = " · ".join(escape(t["token"]) + " " + escape(t["form"]) for t in row["sourceEvidence"]["supportTokens"])
            body.append(details(escape(p["predicate"]+" · "+p["greekForm"]),
                                "<p>"+ref(p["predicate"])+" · "+escape(p["reading"])+"</p><p>"+escape(p["issue"])
                                +"</p><p>Ingest stage · "+escape(row["ingestStage"])+"</p><p>Proposed change · "+escape(p["repair"])
                                +"</p><p>Contrasting evidence · "+escape(p["control"])+"</p><p>"+anchors+"</p>"))
        body.append('<p><a href="findings.json" download>Download findings and Greek evidence (JSON)</a> · <a href="sequence.nq.gz" download>Download the staged person graph (N-Quads, gzip)</a></p>')
        (dest / "index.html").write_text(page(name+" in Scripture Ask","".join(body),attribution,revision))
        cards.append(f'<li><a href="/people/{slug}/ask-audit/">{escape(name)}</a></li>')
        owners.add(owner)
    links = '<h2>Testing the same questions in live Ask</h2><p>Compare the answers before and after Ask gained access to the personal witness records.</p><ul>'+''.join(cards)+'</ul>'
    if by_person:
        links += '<p><a href="/people/history-audits/bindings.json" download>Download the checked canonical IDs and Greek word addresses for these three people</a></p>'
    comparison = folder / "clause-names.json"
    if comparison.exists():
        raw = comparison.read_bytes()
        check = json.loads(raw)
        manifest = json.loads((folder / "release.json").read_bytes())
        remaining = len(check["needsOtherEvidence"])
        if (sha256(raw).hexdigest() != manifest["clauseNamesSHA256"] or check["revision"] != revision
                or check["total"] != check["matchedOnName"] + remaining):
            raise ValueError("Clause name comparison differs from its manifest")
        (output / "history-audits").mkdir(parents=True, exist_ok=True)
        (output / "history-audits" / comparison.name).write_bytes(raw)
        links += ('<h2>Identity across the existing Greek clause readings</h2><p>In '
                  +str(check["matchedOnName"])+' of '+str(check["total"])
                  +' readings, the chapter and the Greek name register identify the same person at a cited word. The other '
                  +str(remaining)+' need additional identity evidence, such as an epithet or group membership.</p>'
                  +'<p><a href="clause-names.json" download>Inspect the readings that need other identity evidence (JSON)</a></p>')
    return owners, links
