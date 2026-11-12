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
        <strong className="sb-onto-title">
          {osis.replace(/\.(\d+)\.(\d+)$/, " $1:$2")}
        </strong>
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
          onSelect={setSelected}
        />
      ) : (
        <TextView
          graph={graph}
          shown={shown}
          selected={selected}
          onSelect={setSelected}
        />
      )}
      {node && (
        <Detail
          graph={graph}
          node={node}
          onSelect={setSelected}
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

/** A sector per group (sized by how many it holds), nodes spread along it; the T-box on the outer ring, beside what uses it. */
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
      const r =
        items.length > 14
          ? i % 2
            ? RING.outer
            : RING.inner + 40
          : RING.inner + ((i % 3) * (RING.outer - RING.inner)) / 3;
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
  const { pos, sectors } = useMemo(
    () => layout(shown, graph.center),
    [shown, graph.center]
  );
  const [zoom, setZoom] = useState(1);
  const near = new Set<string>(
    selected
      ? graph.edges
          .filter((e) => e.from === selected || e.to === selected)
          .flatMap((e) => [e.from, e.to])
      : []
  );
  const vw = W / zoom,
    vx = (W - vw) / 2;
  return (
    <div className="sb-onto-graph">
      <div className="sb-onto-zoom">
        <button
          className="sb-note-button"
          onClick={() => setZoom(Math.min(4, zoom * 1.4))}
          aria-label="Zoom in"
        >
          +
        </button>
        <button
          className="sb-note-button"
          onClick={() => setZoom(Math.max(1, zoom / 1.4))}
          aria-label="Zoom out"
        >
          −
        </button>
      </div>
      <svg
        viewBox={`${vx} ${vx} ${vw} ${vw}`}
        role="img"
        aria-label="Ontology graph of the verse"
      >
        {sectors.map((s) => (
          <text
            key={s.id}
            className="sb-onto-sector"
            x={CX + (RING.inner - 40) * Math.cos(s.a)}
            y={CY + (RING.inner - 40) * Math.sin(s.a)}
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
              <g key={i}>
                <line
                  className={`sb-onto-edge sb-onto-edge-${e.box}${on ? " is-on" : ""}${e.declared === false ? " is-undeclared" : ""}`}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                />
                {on && (
                  <text
                    className="sb-onto-edge-label"
                    x={(a.x + b.x) / 2}
                    y={(a.y + b.y) / 2}
                  >
                    {e.prop}
                  </text>
                )}
              </g>
            );
          })}
        {shown.map((n) => {
          const p = pos.get(n.id);
          if (!p) return null;
          const dim = selected && selected !== n.id && !near.has(n.id);
          return (
            <g
              key={n.id}
              className={`sb-onto-node sb-onto-node-${n.box}${n.id === graph.center ? " is-center" : ""}${selected === n.id ? " is-selected" : ""}${dim ? " is-dim" : ""}${n.declared === false ? " is-undeclared" : ""}`}
              transform={`translate(${p.x},${p.y})`}
              onClick={() => onSelect(n.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(ev) => ev.key === "Enter" && onSelect(n.id)}
            >
              {n.box === "T" ? (
                <rect x={-6} y={-6} width={12} height={12} />
              ) : n.box === "C" ? (
                <polygon points="0,-8 8,0 0,8 -8,0" />
              ) : (
                <circle r={n.id === graph.center ? 16 : 7} />
              )}
              <text y={n.id === graph.center ? 30 : 18} textAnchor="middle">
                {n.label.length > 22 ? `${n.label.slice(0, 21)}…` : n.label}
              </text>
            </g>
          );
        })}
      </svg>
      <p className="sb-onto-legend">
        <span className="sb-onto-key sb-onto-key-A">●</span> A-box individual ·{" "}
        <span className="sb-onto-key sb-onto-key-C">◆</span> C-box vocabulary ·{" "}
        <span className="sb-onto-key sb-onto-key-T">■</span> T-box class or
        property · dashed: undeclared
      </p>
    </div>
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
