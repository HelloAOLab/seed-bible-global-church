// THE VERSE AS ONTOLOGY — one verse's dossier (the scripture agent's `verse-dossier` skill) read as a graph of ontology
// objects, each placed in its box:
//   T-box  the schema: the classes the objects are instances of and the properties that relate them (scripture.ttl,
//          writings.ttl, bible-translation.ttl, agentic-trust/tbox.ttl), with their definitions;
//   C-box  the controlled vocabularies: dictionary senses, theological concepts, closed value sets (natural gender …);
//   A-box  the individuals: the verse, its source words, the clauses, the people and places of the knowledge base, the
//          scene, the edition's decisions and the writings placed on the verse.
// Nothing here decides anything about the text: every node carries the record it came from, its licence and status, and a
// term the data uses but no T-box declares is kept and marked `declared: false`, so a gap in the schema is visible.
export type Box = "T" | "C" | "A";

export interface Term {
  box: Box;
  kind: string;
  iri: string;
  label?: string | null;
  comment?: string | null;
  type?: string[];
  subClassOf?: string[];
  subPropertyOf?: string[];
  domain?: string[];
  range?: string[];
  broader?: string[];
  related?: string[];
  facts?: Record<string, string[]>;
}
export interface Terms {
  prefixes: Record<string, string>;
  terms: Record<string, Term>;
}
export interface AboxCard {
  iri: string;
  type: string[];
  label: string | null;
  brief?: string | null;
  facts?: Record<string, string[]>;
  links?: Record<string, string[]>;
  xrefs?: Array<{
    scheme: string | null;
    value: string | null;
    relation: string | null;
    confidence: number | null;
    basis: string | null;
  }>;
  wkt?: string;
  nameForms?: number;
}

export interface OntNode {
  id: string;
  label: string;
  box: Box;
  /** what kind of object, in plain words (a source word, a person, a dictionary sense …) */
  kind: string;
  /** the group it is drawn in */
  group: Group;
  /** its class (a T-box CURIE) where one is known */
  classes: string[];
  /** a CURIE when the object has one */
  curie?: string;
  /** false: the data uses this term and no T-box declares it */
  declared?: boolean;
  /** the record it came from, for the detail panel */
  detail: Array<[string, string]>;
  text?: string;
  url?: string | null;
  status?: string;
}
export interface OntEdge {
  from: string;
  to: string;
  /** the property (a CURIE where the data names one) or a plain relation */
  prop: string;
  box: Box;
  status?: string;
  declared?: boolean;
}
export interface OntGraph {
  center: string;
  nodes: OntNode[];
  edges: OntEdge[];
  /** dossier items this model does not draw, by kind, so nothing is silently dropped */
  notDrawn: Record<string, number>;
  omitted: string[];
}

export type Group =
  | "verse"
  | "words"
  | "senses"
  | "clauses"
  | "people"
  | "concepts"
  | "values"
  | "story"
  | "edition"
  | "writings"
  | "context"
  | "schema";
export const GROUPS: Array<{ id: Group; label: string; box: Box }> = [
  { id: "words", label: "Source words", box: "A" },
  { id: "senses", label: "Dictionary senses", box: "C" },
  { id: "clauses", label: "Clauses", box: "A" },
  { id: "people", label: "People and places", box: "A" },
  { id: "concepts", label: "Concepts", box: "C" },
  { id: "values", label: "Values", box: "C" },
  { id: "story", label: "Story", box: "A" },
  { id: "edition", label: "Edition decisions", box: "A" },
  { id: "writings", label: "Writings", box: "A" },
  { id: "context", label: "Context verses", box: "A" },
  { id: "schema", label: "Schema (T-box)", box: "T" },
];

/** The dossier as the skill answers it; only the fields read here are typed. */
export interface Dossier {
  osis: string;
  edition?: string;
  items: Array<
    Record<string, any> & {
      id: string;
      kind: string;
      section: string;
      layer: string;
      title: string;
      text: string;
    }
  >;
  omitted?: string[];
  navigation?: {
    scene?: { label: string; from: string; to: string } | null;
    parallels?: Array<{ osis?: string; ref?: string; label?: string }>;
  };
}

const CURIE = /^[a-z][a-z0-9]*:[^\s]+$/i;
/** RDF's own vocabulary: declared by the standards, never by the skills repo. */
const BUILT_IN = /^(rdf|rdfs|owl|xsd|skos):/;
const SENSE_CURIE = (id: string) =>
  id
    .replace(/^ubs-greek:/, "ubs:sense-grc-")
    .replace(/^ubs-hebrew:/, "ubs:sense-hbo-");

export function buildGraph(
  d: Dossier,
  terms: Terms | null,
  cards: Record<string, AboxCard> = {}
): OntGraph {
  const nodes = new Map<string, OntNode>();
  const edges: OntEdge[] = [];
  const notDrawn: Record<string, number> = {};
  const term = (c: string) => terms?.terms[c];
  const declared = (c: string) => (terms ? !!term(c) : undefined);
  const add = (n: OntNode) => {
    const had = nodes.get(n.id);
    if (had) {
      for (const c of n.classes)
        if (!had.classes.includes(c)) had.classes.push(c);
      return had;
    }
    nodes.set(n.id, n);
    return n;
  };
  const link = (
    from: string,
    to: string,
    prop: string,
    box: Box,
    status?: string
  ) => {
    if (
      from === to ||
      edges.some((e) => e.from === from && e.to === to && e.prop === prop)
    )
      return;
    edges.push({
      from,
      to,
      prop,
      box,
      status,
      ...(CURIE.test(prop) && terms && !BUILT_IN.test(prop)
        ? { declared: !!term(prop) }
        : {}),
    });
  };
  /** a CURIE the data names: a C-box value, a concept, a person or place, a sense — placed by what the terms and cards say */
  const valueNode = (c: string): OntNode => {
    const t = term(c);
    const card = cards[c];
    if (card) {
      return add({
        id: c,
        curie: c,
        label: card.label ?? c,
        box: "A",
        group: "people",
        kind: card.type.includes("at:Person")
          ? "person"
          : "knowledge-base entity",
        classes: [...card.type],
        declared: true,
        text: card.brief ?? undefined,
        detail: cardDetail(card),
      });
    }
    if (
      c.startsWith("skb:person-") ||
      c.startsWith("skb:place-") ||
      c.startsWith("skb:group-")
    ) {
      return add({
        id: c,
        curie: c,
        label: labelOfKb(c),
        box: "A",
        group: "people",
        kind: c.split(":")[1]!.split("-")[0]!,
        classes: [],
        detail: [["identifier", c]],
      });
    }
    if (c.startsWith("ubs:sense-") || c.startsWith("ubs-")) {
      return add({
        id: SENSE_CURIE(c),
        curie: SENSE_CURIE(c),
        label: SENSE_CURIE(c).split(":")[1]!,
        box: "C",
        group: "senses",
        kind: "dictionary sense",
        classes: ["scr:LexicalSense"],
        detail: [["identifier", c]],
      });
    }
    if (t) {
      return add({
        id: c,
        curie: c,
        label: t.label ?? c,
        box: t.box,
        group:
          t.kind === "concept"
            ? "concepts"
            : t.box === "T"
              ? "schema"
              : "values",
        kind: t.kind === "concept" ? "concept" : t.kind,
        classes: t.type ?? [],
        declared: true,
        text: t.comment ?? undefined,
        detail: termDetail(c, t),
      });
    }
    return add({
      id: c,
      curie: c,
      label: c.split(":")[1] ?? c,
      box: "C",
      group: "values",
      kind: "value",
      classes: [],
      declared: terms ? false : undefined,
      detail: [
        ["identifier", c],
        [
          "declared",
          terms
            ? "no T-box or C-box file declares this term"
            : "terms not loaded",
        ],
      ],
    });
  };

  const center = `verse:${d.osis}`;
  for (const it of d.items) {
    switch (it.kind) {
      case "scripture": {
        const id = `verse:${it.id.split(":").pop()}`;
        const isCenter = id === center;
        add({
          id,
          label: (it.id.split(":").pop() ?? it.id)
            .replace(/\./g, " ")
            .replace(/ (\d+) (\d+)$/, " $1:$2"),
          box: "A",
          group: isCenter ? "verse" : "context",
          kind: isCenter ? "the verse" : "context verse",
          classes: ["scr:Verse"],
          text: it.text,
          detail: [
            ["edition", it.title],
            ...(it.licence
              ? [["licence", String(it.licence)] as [string, string]]
              : []),
            ...(it.attribution
              ? [["attribution", String(it.attribution)] as [string, string]]
              : []),
          ],
        });
        if (!isCenter) link(center, id, "in context of", "A");
        break;
      }
      case "source-tokens": {
        const grammar = new Map<string, any>(
          (it.sourceGrammar ?? []).map((g: any) => [g.tokenId, g])
        );
        for (const tk of (it.sourceTokens ?? []) as any[]) {
          const g = grammar.get(tk.id) ?? {};
          const f = g.features ?? {};
          add({
            id: tk.id,
            label: tk.form,
            box: "A",
            group: "words",
            kind: "source word (no T-box class for a single token)",
            classes: [],
            detail: [
              ["position", String(tk.position)],
              ["lemma (Strong's)", tk.lexicalId ?? "—"],
              ["parsing", g.parsing ?? "—"],
              ["transliteration", g.transliteration ?? "—"],
              ...Object.entries(f).map(
                ([k, v]) => [k, String(v)] as [string, string]
              ),
              ["source", String(it.attribution ?? "")],
            ],
          });
          link(center, tk.id, "has source word", "A");
          if (tk.lexicalId) {
            const lid = `lemma:${tk.lexicalId}`;
            add({
              id: lid,
              label: tk.lexicalId,
              box: "A",
              group: "words",
              kind: "lexical entry",
              classes: ["scr:LexicalEntry"],
              detail: [["Strong's number", tk.lexicalId]],
            });
            link(tk.id, lid, "form of", "A");
          }
        }
        break;
      }
      case "source-senses": {
        for (const t of (it.sourceSenses?.tokens ?? []) as any[])
          for (const s of (t.senses ?? []) as any[]) {
            const id = SENSE_CURIE(s.id);
            add({
              id,
              curie: id,
              label: `${s.lemma ?? ""} · ${(s.glosses ?? [])[0] ?? ""}`.trim(),
              box: "C",
              group: "senses",
              kind: "dictionary sense",
              classes: ["scr:LexicalSense"],
              text: s.definition ?? undefined,
              status: t.open ? "left open by the dictionary" : undefined,
              detail: [
                ["sense", s.id],
                ["lemma", s.lemma ?? "—"],
                ["glosses", (s.glosses ?? []).join("; ") || "—"],
                ["Louw–Nida domain", s.ln ?? "—"],
                ["part of speech", s.pos ?? "—"],
                ["licence", String(it.licence ?? "")],
              ],
            });
            link(
              t.tokenId,
              id,
              "scr:hasSense",
              "C",
              t.open ? "open" : undefined
            );
          }
        break;
      }
      case "source-syntax": {
        const sx = it.sourceSyntax ?? {};
        for (const c of (sx.clauses ?? []) as any[]) {
          const id = `clause:${c.id}`;
          add({
            id,
            label: `${c.clauseType ?? c.rule ?? "clause"}${c.role ? ` (${c.role})` : ""}`,
            box: "A",
            group: "clauses",
            kind: "clause",
            classes: ["scr:Clause"],
            detail: [
              ["clause", c.id],
              ["rule", c.rule ?? "—"],
              ["role", c.role ?? "—"],
              ["type", c.clauseType ?? "—"],
              ["source", String(it.attribution ?? "")],
            ],
          });
          if (c.parent) link(id, `clause:${c.parent}`, "part of", "A");
        }
        for (const t of (sx.tokens ?? []) as any[])
          if (t.clause)
            link(
              t.tokenId,
              `clause:${t.clause}`,
              `in clause${t.roles?.length ? ` as ${t.roles.join("/")}` : ""}`,
              "A"
            );
        break;
      }
      case "source-obligations": {
        for (const o of (it.sourceObligations?.items ?? []) as any[]) {
          for (const v of (o.values ?? []) as string[]) {
            if (!CURIE.test(v)) continue;
            const n = valueNode(v);
            // The compiled record packs a referent's gender and number with the referent under ONE relation (scr:refersTo); drawn
            // as the data states it, and marked, since the T-box declares those values on a story's cast entry, not a source word.
            const packed = n.box === "C" && o.relation === "scr:refersTo";
            const status = packed
              ? [o.status, "a value packed with the referent"]
                  .filter(Boolean)
                  .join(" · ")
              : o.status;
            for (const a of (o.anchors ?? []) as string[])
              link(a, n.id, o.relation, n.box === "A" ? "A" : "C", status);
          }
        }
        break;
      }
      case "kb-fact": {
        const c = it.id.replace(/^kb:/, "");
        const n = valueNode(c);
        if (!n.text) n.text = it.text;
        n.detail.push(["source", String(it.attribution ?? "")]);
        link(center, n.id, "names", "A");
        break;
      }
      case "edition-decision": {
        if (it.id.startsWith("concept:")) {
          const c = it.id.replace(/^concept:/, "");
          const n = valueNode(c);
          if (!n.text) n.text = it.text;
          link(center, n.id, "concept rule of this edition", "C");
        } else {
          const id = it.id;
          add({
            id,
            label: it.title.replace(/^[A-Z]+: /, "").slice(0, 80),
            box: "A",
            group: "edition",
            kind: "interpretation decision",
            classes: ["scr:InterpretationQuestion"],
            text: it.text,
            status: /Status: open/.test(it.text) ? "open" : undefined,
            detail: [["record", id]],
          });
          link(center, id, "decision at", "A");
        }
        break;
      }
      case "story-state": {
        const id = `scene:${d.navigation?.scene?.from ?? d.osis}`;
        add({
          id,
          label: d.navigation?.scene?.label?.slice(0, 80) ?? "Scene",
          box: "A",
          group: "story",
          kind: "scene",
          classes: ["scr:Scene"],
          text: it.text,
          detail: [
            [
              "verses",
              d.navigation?.scene
                ? `${d.navigation.scene.from} – ${d.navigation.scene.to}`
                : "—",
            ],
            ["source", String(it.attribution ?? "")],
          ],
        });
        link(center, id, "in scene", "A");
        break;
      }
      case "meaning": {
        add({
          id: it.id,
          label: it.title,
          box: "A",
          group: "story",
          kind: "what the scene does (no T-box class)",
          classes: [],
          text: it.text,
          detail: [["source", String(it.attribution ?? "")]],
        });
        link(
          `scene:${d.navigation?.scene?.from ?? d.osis}`,
          it.id,
          "meaning",
          "A"
        );
        break;
      }
      case "writing":
      case "writing-record":
      case "quotation": {
        add({
          id: it.id,
          label: it.title.split(" — ")[0]!.slice(0, 70),
          box: "A",
          group: "writings",
          kind:
            it.kind === "writing"
              ? "writing"
              : it.kind === "quotation"
                ? "quotation"
                : "work record",
          classes: [],
          text: it.text,
          url: it.url ?? null,
          detail: [
            ["passage", it.title],
            ["date", it.date?.text ?? "undated"],
            ["date basis", it.date?.basis ?? "—"],
            ...(it.bookTime !== undefined
              ? [
                  [
                    "against the book's time",
                    String(it.bookTime ?? "unknown"),
                  ] as [string, string],
                ]
              : []),
            ...(it.licence
              ? [["licence", String(it.licence)] as [string, string]]
              : []),
            ...(it.attribution
              ? [["attribution", String(it.attribution)] as [string, string]]
              : []),
          ],
        });
        link(it.id, center, it.kind === "quotation" ? "quotes" : "cites", "A");
        break;
      }
      default:
        notDrawn[it.kind] = (notDrawn[it.kind] ?? 0) + 1;
    }
  }
  // THE T-BOX behind what is drawn: each class an object is an instance of, and each property an edge names, with their parents
  if (terms) {
    const schema = (c: string, kind: string) => {
      const t = term(c);
      return add({
        id: `T:${c}`,
        curie: c,
        label: t?.label ?? c,
        box: "T",
        group: "schema",
        kind: t ? t.kind : kind,
        classes: [],
        declared: !!t,
        text: t?.comment ?? undefined,
        detail: t
          ? termDetail(c, t)
          : [
              ["identifier", c],
              ["declared", "used by the data; no T-box file declares it"],
            ],
      });
    };
    for (const n of [...nodes.values()])
      if (n.box !== "T")
        for (const c of n.classes) {
          const cls = schema(c, "class");
          link(n.id, cls.id, "rdf:type", "T");
          for (const sup of term(c)?.subClassOf ?? []) {
            schema(sup, "class");
            link(cls.id, `T:${sup}`, "rdfs:subClassOf", "T");
          }
        }
    for (const p of new Set(
      edges.map((e) => e.prop).filter((p) => CURIE.test(p) && !BUILT_IN.test(p))
    )) {
      const pn = schema(p, "property");
      for (const r of [...(term(p)?.domain ?? []), ...(term(p)?.range ?? [])]) {
        schema(r, "class");
        link(
          pn.id,
          `T:${r}`,
          (term(p)?.domain ?? []).includes(r) ? "rdfs:domain" : "rdfs:range",
          "T"
        );
      }
    }
  }
  // A dictionary sense is defined by its own inventory (UBS), not by the skills Turtle: never counted as undeclared.
  for (const n of nodes.values())
    if (n.declared === undefined && n.curie)
      n.declared = n.curie.startsWith("ubs:") ? true : declared(n.curie);
  return {
    center,
    nodes: [...nodes.values()],
    edges,
    notDrawn,
    omitted: d.omitted ?? [],
  };
}

const labelOfKb = (c: string) =>
  c.replace(/^skb:(person|place|group)-/, "").replace(/_.*$/, "");

export function termDetail(c: string, t: Term): Array<[string, string]> {
  const out: Array<[string, string]> = [
    ["identifier", c],
    ["box", boxName(t.box)],
    ["kind", t.kind],
  ];
  for (const [k, v] of [
    ["is a", t.type],
    ["subclass of", t.subClassOf],
    ["subproperty of", t.subPropertyOf],
    ["domain", t.domain],
    ["range", t.range],
    ["broader", t.broader],
    ["related", t.related],
  ] as const)
    if (v?.length) out.push([k, v.join(", ")]);
  for (const [k, v] of Object.entries(t.facts ?? {}))
    out.push([k, v.join("; ")]);
  return out;
}
export function cardDetail(card: AboxCard): Array<[string, string]> {
  const out: Array<[string, string]> = [
    ["identifier", card.iri],
    ["is a", card.type.join(", ")],
  ];
  for (const [k, v] of Object.entries(card.facts ?? {}))
    out.push([k, v.join("; ")]);
  for (const x of card.xrefs ?? [])
    out.push([
      `${x.scheme ?? "xref"} (${x.relation ?? "match"})`,
      `${x.value ?? "—"}${x.confidence != null ? ` · confidence ${x.confidence}` : ""}${x.basis ? ` · ${x.basis}` : ""}`,
    ]);
  if (card.wkt) out.push(["geometry", card.wkt]);
  if (card.nameForms) out.push(["name forms", String(card.nameForms)]);
  return out;
}
export const boxName = (b: Box) =>
  b === "T"
    ? "T-box (schema)"
    : b === "C"
      ? "C-box (vocabulary)"
      : "A-box (individuals)";

/** The knowledge-base CURIEs a graph names, for fetching their A-box cards (people, places, groups). */
export const kbCuries = (d: Dossier) => {
  const out = new Set<string>();
  for (const it of d.items) {
    if (it.kind === "kb-fact") out.add(it.id.replace(/^kb:/, ""));
    if (it.kind === "source-obligations")
      for (const o of (it.sourceObligations?.items ?? []) as any[])
        for (const v of (o.values ?? []) as string[])
          if (/^skb:(person|place|group)-/.test(v)) out.add(v);
  }
  return [...out];
};

/** One A-box card's own links, as a further ring: its kin, its places, its groups (what "expand" draws). */
export function expandCard(
  g: OntGraph,
  curie: string,
  card: AboxCard,
  cards: Record<string, AboxCard>
): OntGraph {
  const nodes = [...g.nodes],
    edges = [...g.edges];
  const has = new Set(nodes.map((n) => n.id));
  for (const [prop, targets] of Object.entries(card.links ?? {}))
    for (const t of targets.slice(0, 12)) {
      if (!has.has(t)) {
        const c = cards[t];
        nodes.push({
          id: t,
          curie: t,
          label: c?.label ?? labelOfKb(t),
          box: "A",
          group: "people",
          kind: c?.type.includes("at:Person")
            ? "person"
            : "knowledge-base entity",
          classes: c ? [...c.type] : [],
          declared: true,
          text: c?.brief ?? undefined,
          detail: c ? cardDetail(c) : [["identifier", t]],
        });
        has.add(t);
      }
      if (!edges.some((e) => e.from === curie && e.to === t && e.prop === prop))
        edges.push({ from: curie, to: t, prop, box: "A" });
    }
  return { ...g, nodes, edges };
}
