/** Pure tree layout for the organization chart (no dependencies). Top-down tidy tree; RTL mirrors horizontally. */
import type { OrgNode } from "./types";

export const NODE_W = 232;
export const NODE_H = 104;
export const GAP_X = 28;
export const GAP_Y = 56;
/** Compact (hanging) layout: below the first level, children stack vertically under their parent with this indent and row gap. */
export const HANG_INDENT = 28;
export const HANG_GAP = 14;
export type LayoutMode = "tree" | "compact";

export interface Placed { node: OrgNode; x: number; y: number; depth: number; childCount: number; collapsed: boolean; hiddenCount: number }
export interface Edge { from: number; to: number; x1: number; y1: number; x2: number; y2: number; hang?: boolean }
export interface Layout { placed: Placed[]; edges: Edge[]; width: number; height: number; byId: Map<number, Placed> }

export function childrenMap(nodes: OrgNode[]): Map<number | null, OrgNode[]> {
  const ids = new Set(nodes.map((n) => n.id));
  const m = new Map<number | null, OrgNode[]>();
  for (const n of nodes) {
    // A node whose parent is not in the visible set is a root of the visible forest.
    const key = n.parent_id !== null && ids.has(n.parent_id) ? n.parent_id : null;
    const list = m.get(key) ?? [];
    list.push(n);
    m.set(key, list);
  }
  for (const list of m.values()) list.sort((a, b) => a.display_order - b.display_order || a.id - b.id);
  return m;
}

export function descendantIds(nodes: OrgNode[], id: number): Set<number> {
  const kids = childrenMap(nodes);
  const out = new Set<number>();
  const walk = (x: number) => { for (const c of kids.get(x) ?? []) { if (!out.has(c.id)) { out.add(c.id); walk(c.id); } } };
  walk(id);
  return out;
}

export function ancestorIds(nodes: OrgNode[], id: number): number[] {
  const by = new Map(nodes.map((n) => [n.id, n]));
  const out: number[] = [];
  let cur = by.get(id)?.parent_id ?? null;
  const seen = new Set<number>();
  while (cur !== null && by.has(cur) && !seen.has(cur)) { out.push(cur); seen.add(cur); cur = by.get(cur)!.parent_id; }
  return out;
}

export function computeLayout(nodes: OrgNode[], collapsed: ReadonlySet<number>, rtl: boolean, mode: LayoutMode = "tree"): Layout {
  if (mode === "compact") return computeCompact(nodes, collapsed, rtl);
  const kids = childrenMap(nodes);
  const width = new Map<number, number>();
  const sub = (n: OrgNode): number => {
    const cs = collapsed.has(n.id) ? [] : (kids.get(n.id) ?? []);
    const w = cs.length === 0 ? NODE_W : Math.max(NODE_W, cs.reduce((a, c) => a + sub(c), 0) + GAP_X * (cs.length - 1));
    width.set(n.id, w);
    return w;
  };
  const roots = kids.get(null) ?? [];
  const total = roots.reduce((a, r) => a + sub(r), 0) + GAP_X * Math.max(0, roots.length - 1);
  const placed: Placed[] = [];
  const edges: Edge[] = [];
  let maxDepth = 0;
  const countAll = (id: number): number => (kids.get(id) ?? []).reduce((a, c) => a + 1 + countAll(c.id), 0);
  const place = (n: OrgNode, left: number, depth: number, parent: Placed | null) => {
    const w = width.get(n.id)!;
    const x = left + (w - NODE_W) / 2;
    const y = depth * (NODE_H + GAP_Y);
    maxDepth = Math.max(maxDepth, depth);
    const direct = kids.get(n.id) ?? [];
    const p: Placed = { node: n, x, y, depth, childCount: direct.length, collapsed: collapsed.has(n.id) && direct.length > 0, hiddenCount: collapsed.has(n.id) ? countAll(n.id) : 0 };
    placed.push(p);
    if (parent) edges.push({ from: parent.node.id, to: n.id, x1: parent.x + NODE_W / 2, y1: parent.y + NODE_H, x2: x + NODE_W / 2, y2: y });
    if (!collapsed.has(n.id)) {
      let cl = left + (w - (direct.reduce((a, c) => a + width.get(c.id)!, 0) + GAP_X * Math.max(0, direct.length - 1))) / 2;
      for (const c of direct) { place(c, cl, depth + 1, p); cl += width.get(c.id)! + GAP_X; }
    }
  };
  let l = 0;
  for (const r of roots) { place(r, l, 0, null); l += width.get(r.id)! + GAP_X; }
  const height = (maxDepth + 1) * NODE_H + maxDepth * GAP_Y;
  if (rtl) {
    for (const p of placed) p.x = total - p.x - NODE_W;
    for (const e of edges) { e.x1 = total - e.x1; e.x2 = total - e.x2; }
  }
  return { placed, edges, width: Math.max(total, NODE_W), height: Math.max(height, NODE_H), byId: new Map(placed.map((p) => [p.node.id, p])) };
}

/** Department filter: keep matching nodes and their ancestors so the lines still connect. */
export function filterByDepartment(nodes: OrgNode[], departmentId: number | null): { nodes: OrgNode[]; matching: Set<number> } {
  if (departmentId === null) return { nodes, matching: new Set() };
  const matching = new Set(nodes.filter((n) => n.department_id === departmentId).map((n) => n.id));
  const keep = new Set(matching);
  for (const id of matching) for (const a of ancestorIds(nodes, id)) keep.add(a);
  return { nodes: nodes.filter((n) => keep.has(n.id)), matching };
}

/** A branch with at most this many positions (itself included) hangs vertically; larger branches keep spreading sideways so no column grows endlessly. */
export const HANG_MAX = 14;

/**
 * Compact layout. The tree still spreads sideways for the top of the hierarchy and for any large branch, but a small branch (HANG_MAX positions or fewer)
 * hangs vertically under its head with a small indent. Wide rows of leaves become short, narrow columns, so the whole chart stays near a printable shape.
 */
function computeCompact(nodes: OrgNode[], collapsed: ReadonlySet<number>, rtl: boolean): Layout {
  const kids = childrenMap(nodes);
  const open = (n: OrgNode) => (collapsed.has(n.id) ? [] : (kids.get(n.id) ?? []));
  const countAll = (id: number): number => (kids.get(id) ?? []).reduce((a, c) => a + 1 + countAll(c.id), 0);
  const size = new Map<number, number>();
  const sz = (n: OrgNode): number => { const v = 1 + open(n).reduce((a, c) => a + sz(c), 0); size.set(n.id, v); return v; };
  const roots = kids.get(null) ?? [];
  for (const r of roots) sz(r);
  const isHang = (n: OrgNode, depth: number) => depth >= 1 && size.get(n.id)! <= HANG_MAX;
  const hw = new Map<number, number>(), hh = new Map<number, number>();
  const measureHang = (n: OrgNode): void => {
    const cs = open(n);
    for (const c of cs) measureHang(c);
    hw.set(n.id, cs.length === 0 ? NODE_W : Math.max(NODE_W, ...cs.map((c) => HANG_INDENT + hw.get(c.id)!)));
    hh.set(n.id, NODE_H + cs.reduce((a, c) => a + HANG_GAP + hh.get(c.id)!, 0));
  };
  const tw = new Map<number, number>();
  const measure = (n: OrgNode, depth: number): number => {
    if (isHang(n, depth)) { measureHang(n); tw.set(n.id, hw.get(n.id)!); return hw.get(n.id)!; }
    const cs = open(n);
    const w = cs.length === 0 ? NODE_W : Math.max(NODE_W, cs.reduce((a, c) => a + measure(c, depth + 1), 0) + GAP_X * (cs.length - 1));
    tw.set(n.id, w);
    return w;
  };
  const total = roots.reduce((a, r) => a + measure(r, 0), 0) + GAP_X * Math.max(0, roots.length - 1);
  const placed: Placed[] = [];
  const edges: Edge[] = [];
  let bottom = NODE_H;
  const mk = (n: OrgNode, x: number, y: number, depth: number): Placed => {
    const direct = kids.get(n.id) ?? [];
    const p: Placed = { node: n, x, y, depth, childCount: direct.length, collapsed: collapsed.has(n.id) && direct.length > 0, hiddenCount: collapsed.has(n.id) ? countAll(n.id) : 0 };
    placed.push(p);
    bottom = Math.max(bottom, y + NODE_H);
    return p;
  };
  const hang = (parent: Placed, depth: number) => {
    let y = parent.y + NODE_H + HANG_GAP;
    for (const c of open(parent.node)) {
      const cp = mk(c, parent.x + HANG_INDENT, y, depth);
      edges.push({ from: parent.node.id, to: c.id, x1: parent.x + 12, y1: parent.y + NODE_H, x2: cp.x, y2: cp.y + NODE_H / 2, hang: true });
      hang(cp, depth + 1);
      y += hh.get(c.id)! + HANG_GAP;
    }
  };
  const place = (n: OrgNode, left: number, y: number, depth: number, parent: Placed | null) => {
    const w = tw.get(n.id)!;
    const hanging = isHang(n, depth);
    const p = mk(n, hanging ? left : left + (w - NODE_W) / 2, y, depth);
    if (parent) edges.push({ from: parent.node.id, to: n.id, x1: parent.x + NODE_W / 2, y1: parent.y + NODE_H, x2: p.x + NODE_W / 2, y2: p.y });
    if (hanging) { hang(p, depth + 1); return; }
    const cs = open(n);
    let cl = left + (w - (cs.reduce((a, c) => a + tw.get(c.id)!, 0) + GAP_X * Math.max(0, cs.length - 1))) / 2;
    for (const c of cs) { place(c, cl, y + NODE_H + GAP_Y, depth + 1, p); cl += tw.get(c.id)! + GAP_X; }
  };
  let left = 0;
  for (const r of roots) { place(r, left, 0, 0, null); left += tw.get(r.id)! + GAP_X; }
  if (rtl) {
    for (const p of placed) p.x = total - p.x - NODE_W;
    for (const e of edges) { e.x1 = total - e.x1; e.x2 = total - e.x2; }
  }
  return { placed, edges, width: Math.max(total, NODE_W), height: Math.max(bottom, NODE_H), byId: new Map(placed.map((p) => [p.node.id, p])) };
}

/** A branch: the node and all its descendants (re-rooted so the export starts at it). */
export function branchNodes(nodes: OrgNode[], id: number): OrgNode[] {
  const d = descendantIds(nodes, id);
  return nodes.filter((n) => n.id === id || d.has(n.id)).map((n) => (n.id === id ? { ...n, parent_id: null } : n));
}
