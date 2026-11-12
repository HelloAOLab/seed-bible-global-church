// THE ONTOLOGY PANE — one verse as ontology objects, drawn two ways that share one selection:
//   Graph  the verse at the centre; its A-box and C-box objects in sectors around it by group; the T-box classes and
//          properties behind them on the outer ring. Tap a node to read it; tap a person or place to draw its own links.
//   Text   the same objects listed by box (T · C · A) and group, each with its definition or record.
// Boxes can be hidden, and a term the data uses that no T-box declares is drawn dashed and listed as undeclared.
import { signal } from "@preact/signals";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { ReaderState } from "../../state";
import { useI18n } from "../../i18n";
import {
  buildGraph,
  expandCard,
  boxName,
  GROUPS,
  kbCuries,
  type AboxCard,
  type Box,
  type OntGraph,
  type OntNode,
} from "./model";
import { loadCards, loadDossier, loadTerms, osisOf } from "./data";

/** The verse the explorer is on (set by the verse tool). */
export const ontologyVerse = signal<{
  chapterRef: string;
  verse: number;
} | null>(null);

type View = "graph" | "text";

export function OntologyPane({ state }: { state: ReaderState }) {
  const { t } = useI18n();
  const at = ontologyVerse.value;
  const osis = at ? osisOf(at.chapterRef, at.verse) : null;
  const [graph, setGraph] = useState<OntGraph | null | undefined>(undefined);
  const [cards, setCards] = useState<Record<string, AboxCard>>({});
  const [selected, setSelected] = useState<string | null>(null);
  /** Every object viewed before this one, from any view or link (graph, text, detail panel): Back walks it. */
  const [history, setHistory] = useState<string[]>([]);
  const select = (id: string) => {
    if (id === selected) return;
    if (selected) setHistory((h) => [...h, selected].slice(-100));
    setSelected(id);
  };
  const back = () => {
    const prev = history[history.length - 1];
    if (!prev) return;
    setHistory(history.slice(0, -1));
    setSelected(prev);
  };
  const [view, setView] = useState<View>("graph");
  const [boxes, setBoxes] = useState<Record<Box, boolean>>({
    T: true,
    C: true,
    A: true,
  });
  useEffect(() => {
    if (!osis) return;
    let live = true;
    setGraph(undefined);
    setSelected(null);
    setHistory([]);
    Promise.all([loadDossier(osis, state.stores.chapters), loadTerms()])
      .then(async ([d, terms]) => {
        if (!d) return live && setGraph(null);
        const c = await loadCards(kbCuries(d));
        if (!live) return;
        setCards(c);
        const g = buildGraph(d, terms, c);
        setGraph(g);
        setSelected(g.center);
      })
      .catch(() => live && setGraph(null));
    return () => {
      live = false;
    };
  }, [osis]);

  if (!osis)
    return (
      <p className="sb-pane-empty">
        {t("ontology-empty", {
          defaultValue: "Tap a verse, then Ontology in the verse toolbar.",
        })}
      </p>
    );
  if (graph === undefined)
    return (
      <p className="sb-pane-empty">
        {t("ontology-loading", {
          defaultValue: "Reading the verse's ontology…",
        })}
      </p>
    );
  if (graph === null)
    return (
      <p className="sb-pane-empty">
        {t("ontology-none", {
          defaultValue: "The scripture agent holds no dossier for this verse.",
        })}
      </p>
    );

  const shown = graph.nodes.filter(
    (n) => boxes[n.box] || n.id === graph.center
  );
  const ids = new Set(shown.map((n) => n.id));
  const node = graph.nodes.find((n) => n.id === selected) ?? null;
  const expand = async (n: OntNode) => {
    const card = cards[n.id] ?? (await loadCards([n.id]))[n.id];
    if (!card) return;
    const targets = Object.values(card.links ?? {}).flat();
    const more = await loadCards(targets);
    const all = { ...cards, ...more, [n.id]: card };
    setCards(all);
    setGraph(expandCard(graph, n.id, card, all));
  };
  const counts = { T: 0, C: 0, A: 0 } as Record<Box, number>;
  for (const n of graph.nodes) counts[n.box]++;
  const undeclared =
    graph.nodes.filter((n) => n.declared === false).length +
    new Set(graph.edges.filter((e) => e.declared === false).map((e) => e.prop))
      .size;

  return (
    <div className="sb-onto">
      <div className="sb-onto-bar">
        <div className="sb-onto-tabs">
          <button
            className="sb-onto-tab sb-onto-back"
            disabled={!history.length}
            onClick={back}
            title={
              history.length
                ? `Back to ${graph.nodes.find((n) => n.id === history[history.length - 1])?.label ?? "the previous object"}`
                : "Nothing viewed before this"
            }
          >
            ← Back
          </button>
          <strong className="sb-onto-title">
            {osis.replace(/\.(\d+)\.(\d+)$/, " $1:$2")}
          </strong>
        </div>
        <div className="sb-onto-tabs" role="tablist">
          {(["graph", "text"] as View[]).map((v) => (
            <button
              key={v}
              role="tab"
              aria-selected={view === v}
              className={`sb-onto-tab${view === v ? " is-on" : ""}`}
              onClick={() => setView(v)}
            >
              {v === "graph"
                ? t("ontology-graph", { defaultValue: "Graph" })
                : t("ontology-text", { defaultValue: "Text" })}
            </button>
          ))}
        </div>
      </div>
      <div className="sb-onto-boxes">
        {(["T", "C", "A"] as Box[]).map((b) => (
          <label
            key={b}
            className={`sb-onto-box sb-onto-box-${b}`}
            title={boxName(b)}
          >
            <input
              type="checkbox"
              checked={boxes[b]}
              onChange={() => setBoxes({ ...boxes, [b]: !boxes[b] })}
            />
            {b}-box <span className="sb-onto-count">{counts[b]}</span>
          </label>
        ))}
        {undeclared > 0 && (
          <span
            className="sb-onto-undeclared"
            title="Used by the data; declared in no T-box or C-box file"
          >
            {undeclared} undeclared
          </span>
        )}
      </div>
      {view === "graph" ? (
        <GraphView
          graph={graph}
          shown={shown}
          ids={ids}
          selected={selected}
          onSelect={select}
        />
      ) : (
        <TextView
          graph={graph}
          shown={shown}
          selected={selected}
          onSelect={select}
        />
      )}
      {node && (
        <Detail
          graph={graph}
          node={node}
          onSelect={select}
          onExpand={node.group === "people" ? () => expand(node) : null}
        />
      )}
      {(Object.keys(graph.notDrawn).length > 0 || graph.omitted.length > 0) && (
        <details className="sb-onto-notes">
          <summary>
            {t("ontology-not-shown", {
              defaultValue: "What the dossier left out",
            })}
          </summary>
          <ul>
            {Object.entries(graph.notDrawn).map(([k, n]) => (
              <li key={k}>
                {n} × {k} (not drawn)
              </li>
            ))}
            {graph.omitted.map((o) => (
              <li key={o}>{o}</li>
            ))}
          </ul>
        </details>
      )}
      <p className="sb-onto-credit">
        {t("ontology-credit", {
          defaultValue:
            "From the scripture agent's verse dossier and the skills ontology (scripture, writings, bible-translation, agentic-trust). Each object keeps its own source and licence.",
        })}
      </p>
    </div>
  );
}

const W = 760,
  H = 760,
  CX = W / 2,
  CY = H / 2;
const RING = { inner: 150, outer: 300, schema: 355 };
type Mode = "focus" | "overview";

/** OVERVIEW: a sector per group (sized by how many it holds), nodes spread along it; the T-box on the outer ring. */
function layout(shown: OntNode[], center: string) {
  const pos = new Map<string, { x: number; y: number; a: number }>();
  pos.set(center, { x: CX, y: CY, a: 0 });
  const groups = GROUPS.filter((g) => g.id !== "schema")
    .map((g) => ({
      g,
      items: shown.filter((n) => n.group === g.id && n.id !== center),
    }))
    .filter((x) => x.items.length);
  const total =
    groups.reduce((s, x) => s + Math.max(2, x.items.length), 0) || 1;
  let a0 = -Math.PI / 2;
  const sectors: Array<{ id: string; label: string; a: number; span: number }> =
    [];
  for (const { g, items } of groups) {
    const span = (2 * Math.PI * Math.max(2, items.length)) / total;
    sectors.push({ id: g.id, label: g.label, a: a0 + span / 2, span });
    items.forEach((n, i) => {
      const a = a0 + (span * (i + 0.5)) / items.length;
      const r = RING.inner + ((i % 3) * (RING.outer - RING.inner)) / 2;
      pos.set(n.id, { x: CX + r * Math.cos(a), y: CY + r * Math.sin(a), a });
    });
    a0 += span;
  }
  const schema = shown.filter((n) => n.group === "schema");
  schema.forEach((n, i) => {
    const a =
      -Math.PI / 2 + (2 * Math.PI * (i + 0.5)) / Math.max(1, schema.length);
    pos.set(n.id, {
      x: CX + RING.schema * Math.cos(a),
      y: CY + RING.schema * Math.sin(a),
      a,
    });
  });
  return { pos, sectors };
}

/** FOCUS: the selected object at the centre and only its direct relations around it, ordered by group, each edge named.
 *  Up to 18 on one ring; more go on a second, so every label stays readable in a narrow pane. */
const FW = 520,
  FC = FW / 2;
function focusLayout(graph: OntGraph, ids: Set<string>, focus: string) {
  const rel = graph.edges.filter(
    (e) =>
      (e.from === focus || e.to === focus) &&
      ids.has(e.from) &&
      ids.has(e.to) &&
      e.from !== e.to
  );
  const order = new Map<string, number>(GROUPS.map((g, i) => [g.id, i]));
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const others = [
    ...new Set(rel.map((e) => (e.from === focus ? e.to : e.from))),
  ]
    .map((id) => byId.get(id)!)
    .filter(Boolean)
    .sort(
      (a, b) =>
        (order.get(a.group) ?? 99) - (order.get(b.group) ?? 99) ||
        a.label.localeCompare(b.label)
    );
  const pos = new Map<string, { x: number; y: number; a: number }>();
  pos.set(focus, { x: FC, y: FC, a: 0 });
  const rings =
    others.length > 18
      ? [
          others.slice(0, Math.ceil(others.length / 2)),
          others.slice(Math.ceil(others.length / 2)),
        ]
      : [others];
  rings.forEach((ring, k) => {
    const r = rings.length > 1 ? (k ? 225 : 140) : 190;
    ring.forEach((n, i) => {
      const a =
        -Math.PI / 2 + (2 * Math.PI * (i + (k ? 0.5 : 0))) / ring.length;
      pos.set(n.id, { x: FC + r * Math.cos(a), y: FC + r * Math.sin(a), a });
    });
  });
  return { pos, rel, others };
}

const shape = (n: OntNode, big = false) =>
  n.box === "T" ? (
    <rect
      x={big ? -10 : -6}
      y={big ? -10 : -6}
      width={big ? 20 : 12}
      height={big ? 20 : 12}
    />
  ) : n.box === "C" ? (
    <polygon points={big ? "0,-13 13,0 0,13 -13,0" : "0,-8 8,0 0,8 -8,0"} />
  ) : (
    <circle r={big ? 14 : 7} />
  );
const clip = (s: string, n: number) =>
  s.length > n ? `${s.slice(0, n - 1)}…` : s;

function GraphView({
  graph,
  shown,
  ids,
  selected,
  onSelect,
}: {
  graph: OntGraph;
  shown: OntNode[];
  ids: Set<string>;
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const [mode, setMode] = useState<Mode>("focus");
  const focus = selected && ids.has(selected) ? selected : graph.center;
  const go = onSelect;
  return (
    <div className="sb-onto-graph">
      <div className="sb-onto-graphbar">
        <div className="sb-onto-tabs">
          {(["focus", "overview"] as Mode[]).map((m) => (
            <button
              key={m}
              className={`sb-onto-tab${mode === m ? " is-on" : ""}`}
              onClick={() => setMode(m)}
            >
              {m === "focus" ? "Focus" : "Whole verse"}
            </button>
          ))}
        </div>
        {mode === "focus" && (
          <div className="sb-onto-tabs">
            <button
              className="sb-onto-tab"
              disabled={focus === graph.center}
              onClick={() => go(graph.center)}
            >
              Verse
            </button>
          </div>
        )}
      </div>
      {mode === "focus" ? (
        <FocusGraph graph={graph} ids={ids} focus={focus} onGo={go} />
      ) : (
        <OverviewGraph
          graph={graph}
          shown={shown}
          ids={ids}
          selected={selected}
          onSelect={onSelect}
        />
      )}
      <p className="sb-onto-legend">
        <span className="sb-onto-key sb-onto-key-A">●</span> A-box individual ·{" "}
        <span className="sb-onto-key sb-onto-key-C">◆</span> C-box vocabulary ·{" "}
        <span className="sb-onto-key sb-onto-key-T">■</span> T-box class or
        property · dashed red: used but undeclared
      </p>
    </div>
  );
}

function FocusGraph({
  graph,
  ids,
  focus,
  onGo,
}: {
  graph: OntGraph;
  ids: Set<string>;
  focus: string;
  onGo: (id: string) => void;
}) {
  const { pos, rel, others } = useMemo(
    () => focusLayout(graph, ids, focus),
    [graph, ids, focus]
  );
  const node = graph.nodes.find((n) => n.id === focus)!;
  const many = others.length > 18;
  return (
    <svg
      viewBox={`0 0 ${FW} ${FW}`}
      role="img"
      aria-label={`${node.label} and its relations`}
    >
      {rel.map((e, i) => {
        const a = pos.get(e.from),
          b = pos.get(e.to);
        if (!a || !b) return null;
        const mx = (a.x + b.x) / 2,
          my = (a.y + b.y) / 2;
        return (
          <g key={i}>
            <line
              className={`sb-onto-edge sb-onto-edge-${e.box} is-on${e.declared === false ? " is-undeclared" : ""}`}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
            />
            {!many && (
              <text
                className="sb-onto-edge-label"
                x={mx}
                y={my}
                textAnchor="middle"
              >
                {clip(e.from === focus ? e.prop : `← ${e.prop}`, 26)}
              </text>
            )}
          </g>
        );
      })}
      {others.map((n) => {
        const p = pos.get(n.id)!;
        const right = Math.cos(p.a) >= -0.15;
        return (
          <g
            key={n.id}
            className={`sb-onto-node sb-onto-node-${n.box}${n.declared === false ? " is-undeclared" : ""}`}
            transform={`translate(${p.x},${p.y})`}
            onClick={() => onGo(n.id)}
            role="button"
            tabIndex={0}
            onKeyDown={(ev) => ev.key === "Enter" && onGo(n.id)}
          >
            <title>{`${n.label} — ${n.kind}${n.curie ? ` (${n.curie})` : ""}`}</title>
            {shape(n)}
            <text
              x={Math.abs(Math.cos(p.a)) < 0.3 ? 0 : right ? 11 : -11}
              y={
                Math.abs(Math.cos(p.a)) < 0.3
                  ? Math.sin(p.a) > 0
                    ? 20
                    : -12
                  : 4
              }
              textAnchor={
                Math.abs(Math.cos(p.a)) < 0.3
                  ? "middle"
                  : right
                    ? "start"
                    : "end"
              }
            >
              {clip(n.label, many ? 16 : 22)}
            </text>
          </g>
        );
      })}
      <g
        className={`sb-onto-node sb-onto-node-${node.box} is-selected is-center${node.declared === false ? " is-undeclared" : ""}`}
        transform={`translate(${FC},${FC})`}
      >
        {shape(node, true)}
        <text y={30} textAnchor="middle">
          {clip(node.label, 30)}
        </text>
      </g>
      {!others.length && (
        <text className="sb-onto-sector" x={FC} y={FC + 60} textAnchor="middle">
          No relations drawn for this object
        </text>
      )}
    </svg>
  );
}

function OverviewGraph({
  graph,
  shown,
  ids,
  selected,
  onSelect,
}: {
  graph: OntGraph;
  shown: OntNode[];
  ids: Set<string>;
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const { pos, sectors } = useMemo(
    () => layout(shown, graph.center),
    [shown, graph.center]
  );
  const near = new Set<string>(
    selected
      ? graph.edges
          .filter((e) => e.from === selected || e.to === selected)
          .flatMap((e) => [e.from, e.to])
      : []
  );
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="Every ontology object at the verse"
    >
      {sectors.map((s) => (
        <text
          key={s.id}
          className="sb-onto-sector"
          x={CX + (RING.inner - 45) * Math.cos(s.a)}
          y={CY + (RING.inner - 45) * Math.sin(s.a)}
          textAnchor="middle"
        >
          {s.label}
        </text>
      ))}
      {graph.edges
        .filter((e) => ids.has(e.from) && ids.has(e.to))
        .map((e, i) => {
          const a = pos.get(e.from),
            b = pos.get(e.to);
          if (!a || !b) return null;
          const on = selected && (e.from === selected || e.to === selected);
          return (
            <line
              key={i}
              className={`sb-onto-edge sb-onto-edge-${e.box}${on ? " is-on" : ""}${e.declared === false ? " is-undeclared" : ""}`}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
            />
          );
        })}
      {shown.map((n) => {
        const p = pos.get(n.id);
        if (!p) return null;
        const lit =
          n.id === graph.center || n.id === selected || near.has(n.id);
        return (
          <g
            key={n.id}
            className={`sb-onto-node sb-onto-node-${n.box}${n.id === graph.center ? " is-center" : ""}${selected === n.id ? " is-selected" : ""}${selected && !lit ? " is-dim" : ""}${n.declared === false ? " is-undeclared" : ""}`}
            transform={`translate(${p.x},${p.y})`}
            onClick={() => onSelect(n.id)}
            role="button"
            tabIndex={0}
            onKeyDown={(ev) => ev.key === "Enter" && onSelect(n.id)}
          >
            <title>{`${n.label} — ${n.kind}`}</title>
            {shape(n, n.id === graph.center)}
            {lit && (
              <text y={n.id === graph.center ? 30 : 18} textAnchor="middle">
                {clip(n.label, 22)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function TextView({
  graph,
  shown,
  selected,
  onSelect,
}: {
  graph: OntGraph;
  shown: OntNode[];
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="sb-onto-text">
      {(["A", "C", "T"] as Box[]).map((b) => {
        const inBox = shown.filter((n) => n.box === b);
        if (!inBox.length) return null;
        return (
          <section key={b}>
            <h4 className={`sb-onto-h sb-onto-h-${b}`}>
              {boxName(b)} · {inBox.length}
            </h4>
            {[{ id: "verse", label: "The verse" }, ...GROUPS].map((g) => {
              const rows = inBox.filter((n) => n.group === g.id);
              if (!rows.length) return null;
              return (
                <div key={g.id} className="sb-onto-group">
                  <h5>{g.label}</h5>
                  <ul>
                    {rows.map((n) => (
                      <li
                        key={n.id}
                        className={selected === n.id ? "is-selected" : ""}
                      >
                        <button
                          className="sb-onto-row"
                          onClick={() => onSelect(n.id)}
                        >
                          <span className="sb-onto-row-label">{n.label}</span>
                          <span className="sb-onto-row-kind">
                            {n.curie ?? n.kind}
                            {n.declared === false ? " · undeclared" : ""}
                            {n.status ? ` · ${n.status}` : ""}
                          </span>
                        </button>
                        {selected === n.id && n.text && (
                          <p className="sb-onto-row-text">{n.text}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </section>
        );
      })}
      <p className="sb-onto-edges-count">{graph.edges.length} relations</p>
    </div>
  );
}

function Detail({
  graph,
  node,
  onSelect,
  onExpand,
}: {
  graph: OntGraph;
  node: OntNode;
  onSelect: (id: string) => void;
  onExpand: (() => void) | null;
}) {
  const out = graph.edges.filter((e) => e.from === node.id),
    into = graph.edges.filter((e) => e.to === node.id);
  const name = (id: string) =>
    graph.nodes.find((n) => n.id === id)?.label ?? id;
  return (
    <aside className={`sb-onto-detail sb-onto-detail-${node.box}`}>
      <div className="sb-onto-detail-head">
        <span className={`sb-onto-badge sb-onto-badge-${node.box}`}>
          {node.box}-box
        </span>
        <strong>{node.label}</strong>
        <span className="sb-onto-detail-kind">{node.kind}</span>
      </div>
      {node.declared === false && (
        <p className="sb-onto-warn">
          This term is used by the data but declared in no T-box or C-box file.
        </p>
      )}
      {node.classes.length > 0 && (
        <p className="sb-onto-classes">
          is a{" "}
          {node.classes.map((c) => (
            <button
              key={c}
              className="sb-onto-link"
              onClick={() => onSelect(`T:${c}`)}
            >
              {c}
            </button>
          ))}
        </p>
      )}
      {node.text && <p className="sb-onto-detail-text">{node.text}</p>}
      <dl className="sb-onto-facts">
        {node.detail.map(([k, v], i) => (
          <div key={i}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {(out.length > 0 || into.length > 0) && (
        <ul className="sb-onto-rels">
          {out.slice(0, 40).map((e, i) => (
            <li key={`o${i}`}>
              <code>{e.prop}</code> →{" "}
              <button className="sb-onto-link" onClick={() => onSelect(e.to)}>
                {name(e.to)}
              </button>
              {e.status ? ` (${e.status})` : ""}
            </li>
          ))}
          {into.slice(0, 40).map((e, i) => (
            <li key={`i${i}`}>
              <button className="sb-onto-link" onClick={() => onSelect(e.from)}>
                {name(e.from)}
              </button>{" "}
              → <code>{e.prop}</code>
              {e.status ? ` (${e.status})` : ""}
            </li>
          ))}
        </ul>
      )}
      {node.url && (
        <a
          className="sb-onto-link"
          href={node.url}
          target="_blank"
          rel="noreferrer"
        >
          Open the published text
        </a>
      )}
      {onExpand && (
        <button className="sb-note-button" onClick={onExpand}>
          Draw this entity's own links
        </button>
      )}
    </aside>
  );
}
