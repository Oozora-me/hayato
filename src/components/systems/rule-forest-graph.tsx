'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { SysTemplate, SysTree, SystemDoc } from '@hayato/bridge-system';
import { flowLayout, neighborhoodOf } from './rule-forest-neighborhood';
import { ruleVisible, stateVisible } from './convention-path';

type Selection =
  | { kind: 'state'; treeId: string; stateId: string }
  | { kind: 'template'; templateId: string; stateId: string };

interface GraphNode {
  key: string;
  kind: 'state' | 'templateGroup' | 'templateState';
  title: string;
  pattern: string;
  auctionPattern: string;
  meta: string;
  tooltip: string;
  selection?: Selection;
  order: number;
  parentKey?: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface GraphEdge {
  from: string;
  to: string;
  labels: string[];
  dashed: boolean;
}

const SUIT_SYM: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };

function callLabel(call: string): string {
  if (call === 'P') return 'Pass';
  if (call === 'X') return 'X';
  if (call === 'XX') return 'XX';
  const m = /^([1-7])(NT|C|D|H|S)$/.exec(call);
  return m ? `${m[1]}${m[2] === 'NT' ? 'NT' : SUIT_SYM[m[2]!]}` : call;
}

export default function RuleForestGraph({ doc, selection, onSelect }: { doc: SystemDoc; selection: Selection; onSelect: (sel: Selection) => void }) {
  const trees = doc.trees ?? [];
  const shared = doc.sharedTrees ?? {};
  if (trees.length === 0) {
    return <div className="rounded-xl border border-dashed border-line p-6 text-center text-sm text-ink-2">该体系暂无规则森林。</div>;
  }
  return (
    <div className="space-y-5" data-testid="rule-forest-graph">
      {trees.map((tree) => (
        <TreeGraph key={tree.id} tree={tree} sharedTrees={shared} conventions={doc.conventions ?? {}} selection={selection} onSelect={onSelect} />
      ))}
      <div className="flex flex-wrap items-center gap-4 text-[11px] text-ink-3">
        <span>图里只画当前局面的来路和去路。点图上的节点，图会跟着走。</span>
      </div>
    </div>
  );
}

function TreeGraph({
  tree, sharedTrees, conventions, selection, onSelect,
}: {
  tree: SysTree;
  sharedTrees: Record<string, SysTemplate>;
  conventions: SystemDoc['conventions'];
  selection: Selection;
  onSelect: (sel: Selection) => void;
}) {
  const layout = useMemo(() => buildLayout(tree, sharedTrees, conventions, selection), [tree, sharedTrees, conventions, selection]);

  const allNodes = [...layout.nodes, ...layout.isolated];
  const selectedNode = allNodes.find((node) => nodeActive(node, selection));
  const nextEdges = layout.edges.filter((edge) => selectedNode && edge.from === selectedNode.key);
  const neighborhood = neighborhoodOf({
    selectedKey: selectedNode?.key ?? '',
    nodes: allNodes.map((node) => ({ key: node.key, title: node.title })),
    edges: layout.edges.map((edge) => ({ from: edge.from, to: edge.to, labels: edge.labels })),
  });

  return (
    <div data-testid={`forest-graph-${tree.id}`}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{tree.title || tree.id}</span>
        <span className="text-xs text-ink-3">{tree.states.length} 个局面 · {layout.edges.length} 条后续</span>
      </div>
      <FlowNeighborhood
        nodes={allNodes}
        neighborhood={neighborhood}
        edges={layout.edges}
        selection={selection}
        onSelect={onSelect}
      />
      {selectedNode && nextEdges.length === 0 && (
        <p className="mt-2 text-[11px] text-ink-3">这个局面没有再往下的跳转。规则在本页下方。</p>
      )}
    </div>
  );
}

function FlowNeighborhood({
  nodes, neighborhood, edges, selection, onSelect,
}: {
  nodes: GraphNode[];
  neighborhood: ReturnType<typeof neighborhoodOf>;
  edges: Array<GraphEdge & { path?: string }>;
  selection: Selection;
  onSelect: (sel: Selection) => void;
}) {
  const byKey = new Map(nodes.map((node) => [node.key, node]));
  const parents = neighborhood.parents.map((item) => byKey.get(item.key)).filter((node): node is GraphNode => Boolean(node));
  const children = neighborhood.children.map((item) => byKey.get(item.key)).filter((node): node is GraphNode => Boolean(node));
  const current = neighborhood.current ? byKey.get(neighborhood.current.key) : undefined;
  const boxRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(900);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const update = () => setContainerWidth(el.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const layout = flowLayout({ containerWidth, parentCount: parents.length, childCount: children.length });
  const placed = [
    ...parents.map((node, index) => ({ node, ...layout.parents[index]! })),
    ...(current ? [{ node: current, ...layout.current }] : []),
    ...children.map((node, index) => ({ node, ...layout.children[index]! })),
  ];
  const pos = new Map(placed.map((item) => [item.node.key, item]));
  const vertical = layout.orientation === 'vertical';

  return (
    <div ref={boxRef} className="overflow-x-auto rounded-2xl border border-line bg-surface-2/40">
      <svg data-testid="forest-flow-svg" data-orientation={layout.orientation} width={layout.width} height={layout.height} viewBox={`0 0 ${layout.width} ${layout.height}`} className="block max-w-full" role="img" aria-label="当前局面的叫牌流转">
        {edges.filter((edge) => pos.has(edge.from) && pos.has(edge.to)).map((edge) => {
          const a = pos.get(edge.from)!;
          const b = pos.get(edge.to)!;
          const x1 = vertical ? a.x + layout.nodeW / 2 : a.x + layout.nodeW;
          const y1 = vertical ? a.y + layout.nodeH : a.y + layout.nodeH / 2;
          const x2 = vertical ? b.x + layout.nodeW / 2 : b.x;
          const y2 = vertical ? b.y : b.y + layout.nodeH / 2;
          const path = vertical
            ? `M ${x1} ${y1} C ${x1} ${y1 + 16}, ${x2} ${y2 - 16}, ${x2} ${y2}`
            : `M ${x1} ${y1} C ${x1 + Math.max(24, (x2 - x1) / 2)} ${y1}, ${x2 - Math.max(24, (x2 - x1) / 2)} ${y2}, ${x2} ${y2}`;
          return (
            <g key={`${edge.from}-${edge.to}`}>
              <path d={path} fill="none" stroke="var(--line-strong)" strokeWidth="1.5" />
              <text x={vertical ? x2 + 10 : x2 - 8} y={vertical ? (y1 + y2) / 2 : y2 - 8} textAnchor={vertical ? 'start' : 'end'} className="fill-[var(--ink-2)]" fontSize="10">{edge.labels.join(' / ')}</text>
            </g>
          );
        })}
        {placed.map(({ node, x, y }) => {
          const active = nodeActive(node, selection);
          return (
            <g
              key={node.key}
              transform={`translate(${x} ${y})`}
              className="cursor-pointer"
              onClick={() => node.selection && onSelect(node.selection)}
            >
              <rect width={layout.nodeW} height={layout.nodeH} rx="12" fill={active ? 'color-mix(in srgb, var(--primary) 12%, var(--surface))' : 'var(--surface)'} stroke={active ? 'var(--primary)' : 'var(--line)'} />
              <text x="12" y="22" fontSize="12" fontWeight="600" className="fill-[var(--ink)]">{node.title}</text>
              <text x="12" y="40" fontSize="10" className="fill-[var(--ink-2)]">{node.pattern.length > 22 ? `${node.pattern.slice(0, 22)}…` : node.pattern}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function nodeActive(node: GraphNode, selection: Selection): boolean {
  if (node.selection?.kind === 'state' && selection.kind === 'state') {
    return node.selection.treeId === selection.treeId && node.selection.stateId === selection.stateId;
  }
  if (node.selection?.kind === 'template' && selection.kind === 'template') {
    return node.selection.templateId === selection.templateId && node.selection.stateId === selection.stateId;
  }
  return false;
}

function buildLayout(tree: SysTree, sharedTrees: Record<string, SysTemplate>, conventions: SystemDoc['conventions'], selection: Selection) {
  const nodes: GraphNode[] = [];
  const nodeMap = new Map<string, GraphNode>();
  const edges: GraphEdge[] = [];

  const addNode = (node: Omit<GraphNode, 'x' | 'y' | 'w' | 'h'>) => {
    const full: GraphNode = { ...node, x: 0, y: 0, w: 0, h: 0 };
    nodes.push(full);
    nodeMap.set(full.key, full);
  };

  tree.states.filter((state) => stateVisible(state, conventions)).forEach((state, i) => {
    addNode({
      key: `${tree.id}-${state.id}`,
      kind: 'state',
      title: state.id,
      pattern: state.pattern === '?' && state.description ? state.description : state.pattern,
      auctionPattern: state.pattern,
      meta: `${state.rules.length} 条`,
      tooltip: state.description || state.pattern,
      selection: { kind: 'state', treeId: tree.id, stateId: state.id },
      order: i,
    });
  });

  const stateById = new Map(tree.states.filter((s) => stateVisible(s, conventions)).map((s) => [s.id, s]));
  const usedTemplates: string[] = [];
  const seenPair = new Set<string>();
  const addEdge = (from: string, to: string, label: string, dashed: boolean) => {
    if (!nodeMap.has(from) || !nodeMap.has(to)) return;
    const existing = edges.find((e) => e.from === from && e.to === to);
    if (existing) {
      if (label && !existing.labels.includes(label)) existing.labels.push(label);
      return;
    }
    const key = `${from}->${to}`;
    if (seenPair.has(key)) return;
    seenPair.add(key);
    edges.push({ from, to, labels: label ? [label] : [], dashed });
  };

  for (const state of tree.states.filter((item) => stateVisible(item, conventions))) {
    const fromKey = `${tree.id}-${state.id}`;
    for (const rule of state.rules.filter((item) => ruleVisible(item, conventions))) {
      for (const ref of rule.children ?? []) {
        if (ref.startsWith('@')) {
          const templateId = ref.slice(1);
          const tpl = sharedTrees[templateId];
          if (!tpl) continue;
          const groupKey = `tpl-${templateId}`;
          if (!nodeMap.has(groupKey)) {
            addNode({
              key: groupKey,
              kind: 'templateGroup',
              title: `@${templateId}`,
              pattern: tpl.title || `${tpl.states.length} 个状态`,
              auctionPattern: tpl.states[0]?.pattern ?? '?',
              meta: `${tpl.states.length} 状态`,
              tooltip: `共享子树 @${templateId}（${tpl.states.length} 个状态）`,
              selection: tpl.states[0] ? { kind: 'template', templateId, stateId: tpl.states[0].id } : undefined,
              order: 100 + usedTemplates.length,
            });
          }
          if (!usedTemplates.includes(templateId)) usedTemplates.push(templateId);
          addEdge(fromKey, groupKey, callLabel(rule.call ?? '…'), true);
          tpl.states.forEach((tplState, idx) => {
            const tsKey = `ts-${templateId}-${tplState.id}`;
            if (!nodeMap.has(tsKey)) {
              addNode({
                key: tsKey,
                kind: 'templateState',
                title: tplState.id,
                pattern: tplState.pattern,
                auctionPattern: tplState.pattern,
                meta: `${tplState.rules.length} 条`,
                tooltip: tplState.description || tplState.pattern,
                selection: { kind: 'template', templateId, stateId: tplState.id },
                order: 200 + idx,
                parentKey: groupKey,
              });
            }
            addEdge(groupKey, tsKey, '', true);
          });
        } else if (stateById.has(ref)) {
          addEdge(fromKey, `${tree.id}-${ref}`, callLabel(rule.call ?? '…'), false);
        }
      }
    }
  }

  // 只对与主树有连线的节点做分层布局；孤立节点（如争叫入口）单独在下方展示，避免把图拉得很乱
  const degree = new Map<string, number>();
  nodes.forEach((n) => degree.set(n.key, 0));
  for (const e of edges) {
    degree.set(e.from, (degree.get(e.from) ?? 0) + 1);
    degree.set(e.to, (degree.get(e.to) ?? 0) + 1);
  }
  const connected = nodes.filter((n) => (degree.get(n.key) ?? 0) > 0);
  const isolated = nodes.filter((n) => (degree.get(n.key) ?? 0) === 0);
  const connectedKeys = new Set(connected.map((n) => n.key));
  const connectedEdges = edges.filter((e) => connectedKeys.has(e.from) && connectedKeys.has(e.to));

  const depth = new Map<string, number>();
  connected.forEach((n) => depth.set(n.key, 0));
  const maxDepthAllowed = Math.max(1, connected.length - 1);
  for (let iter = 0; iter < connected.length; iter += 1) {
    let changed = false;
    for (const e of connectedEdges) {
      const du = depth.get(e.from) ?? 0;
      const dv = depth.get(e.to) ?? 0;
      if (dv < du + 1 && du + 1 <= maxDepthAllowed) {
        depth.set(e.to, du + 1);
        changed = true;
      }
    }
    if (!changed) break;
  }
  for (const node of connected) {
    if (node.kind === 'templateState' && node.parentKey && depth.has(node.parentKey)) {
      depth.set(node.key, (depth.get(node.parentKey) ?? 0) + 1);
    }
  }

  const maxDepth = Math.max(0, ...[...depth.values()]);
  const columns: GraphNode[][] = Array.from({ length: maxDepth + 1 }, () => []);
  for (const node of connected) columns[depth.get(node.key) ?? 0]!.push(node);
  columns.forEach((col) => col.sort((a, b) => a.order - b.order));

  const PAD = 16;
  const NODE_W = 196;
  const NODE_H = 60;
  const COL_GAP = 96;
  const ROW_GAP = 16;
  let maxRows = 0;

  columns.forEach((col, colIdx) => {
    maxRows = Math.max(maxRows, col.length);
    col.forEach((node, rowIdx) => {
      node.x = PAD + colIdx * (NODE_W + COL_GAP);
      node.y = PAD + rowIdx * (NODE_H + ROW_GAP);
      node.w = NODE_W;
      node.h = NODE_H;
    });
  });

  const width = PAD * 2 + (columns.length - 1) * (NODE_W + COL_GAP) + NODE_W;
  const height = PAD * 2 + (maxRows - 1) * (NODE_H + ROW_GAP) + NODE_H;

  const edgeList = connectedEdges.map((edge) => {
    const a = nodeMap.get(edge.from)!;
    const b = nodeMap.get(edge.to)!;
    const x1 = a.x + a.w;
    const y1 = a.y + a.h / 2;
    const x2 = b.x;
    const y2 = b.y + b.h / 2;
    const dx = Math.max(26, (x2 - x1) / 2);
    const path = x2 > x1
      ? `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2 - 2} ${y2}`
      : `M ${x1} ${y1} C ${x1 + 40} ${y1 - 30}, ${x2 - 40} ${y2 - 30}, ${x2} ${y2}`;
    const labelX = (x1 + x2) / 2;
    const labelY = (y1 + y2) / 2;
    const active =
      (selection.kind === 'state' && ((a.selection?.kind === 'state' && a.selection.stateId === selection.stateId && a.selection.treeId === selection.treeId) || (b.selection?.kind === 'state' && b.selection.stateId === selection.stateId && b.selection.treeId === selection.treeId)))
      || (selection.kind === 'template' && ((a.selection?.kind === 'template' && a.selection.templateId === selection.templateId && a.selection.stateId === selection.stateId) || (b.selection?.kind === 'template' && b.selection.templateId === selection.templateId && b.selection.stateId === selection.stateId)));
    return { ...edge, path, labelX, labelY, active };
  });

  return { nodes: connected, isolated, edges: edgeList, width, height };
}
