export interface NeighborhoodNode {
  key: string;
  title: string;
}

export interface NeighborhoodEdge {
  from: string;
  to: string;
  labels: string[];
}

export function neighborhoodOf(input: {
  selectedKey: string;
  nodes: NeighborhoodNode[];
  edges: NeighborhoodEdge[];
}): {
  current: NeighborhoodNode | null;
  parents: NeighborhoodNode[];
  children: NeighborhoodNode[];
  incoming: NeighborhoodEdge[];
  outgoing: NeighborhoodEdge[];
} {
  const byKey = new Map(input.nodes.map((node) => [node.key, node]));
  const current = byKey.get(input.selectedKey) ?? null;
  const incoming = input.edges.filter((edge) => edge.to === input.selectedKey && byKey.has(edge.from));
  const outgoing = input.edges.filter((edge) => edge.from === input.selectedKey && byKey.has(edge.to));
  const parents = incoming.map((edge) => byKey.get(edge.from)!).filter((node, index, list) => list.findIndex((item) => item.key === node.key) === index);
  const children = outgoing.map((edge) => byKey.get(edge.to)!).filter((node, index, list) => list.findIndex((item) => item.key === node.key) === index);
  return { current, parents, children, incoming, outgoing };
}

export interface FlowBox {
  x: number;
  y: number;
}

export function flowLayout(input: {
  containerWidth: number;
  parentCount: number;
  childCount: number;
}): {
  orientation: 'horizontal' | 'vertical';
  width: number;
  height: number;
  nodeW: number;
  nodeH: number;
  current: FlowBox;
  parents: FlowBox[];
  children: FlowBox[];
} {
  const nodeW = 168;
  const nodeH = 54;
  const pad = 12;
  const rowGap = 18;
  const colGap = 108;
  const vertical = input.containerWidth > 0 && input.containerWidth < 640;
  if (!vertical) {
    const rows = Math.max(input.parentCount, input.childCount, 1);
    const width = pad * 2 + nodeW * 3 + colGap * 2;
    const height = pad * 2 + rows * nodeH + (rows - 1) * rowGap;
    const colX = [pad, pad + nodeW + colGap, pad + (nodeW + colGap) * 2];
    const yOf = (index: number, count: number) => {
      const block = count * nodeH + Math.max(0, count - 1) * rowGap;
      const top = pad + (height - pad * 2 - block) / 2;
      return top + index * (nodeH + rowGap);
    };
    return {
      orientation: 'horizontal',
      width,
      height,
      nodeW,
      nodeH,
      current: { x: colX[1]!, y: yOf(0, 1) },
      parents: Array.from({ length: input.parentCount }, (_, index) => ({ x: colX[0]!, y: yOf(index, input.parentCount) })),
      children: Array.from({ length: input.childCount }, (_, index) => ({ x: colX[2]!, y: yOf(index, input.childCount) })),
    };
  }

  const width = Math.max(input.containerWidth, nodeW + pad * 2);
  const x = Math.max(pad, (width - nodeW) / 2);
  const parents = Array.from({ length: input.parentCount }, (_, index) => ({
    x,
    y: pad + index * (nodeH + rowGap),
  }));
  const currentY = pad + (input.parentCount > 0 ? input.parentCount * (nodeH + rowGap) + 16 : 0);
  const childrenTop = currentY + nodeH + 16;
  const children = Array.from({ length: input.childCount }, (_, index) => ({
    x,
    y: childrenTop + index * (nodeH + rowGap),
  }));
  const last = children.at(-1) ?? { y: currentY };
  return {
    orientation: 'vertical',
    width,
    height: last.y + nodeH + pad,
    nodeW,
    nodeH,
    current: { x, y: currentY },
    parents,
    children,
  };
}
