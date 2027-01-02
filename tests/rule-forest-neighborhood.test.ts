import { describe, expect, it } from 'vitest';
import { flowLayout, neighborhoodOf } from '@/components/systems/rule-forest-neighborhood';

/**
 * 需求对应：D9/D11（规则森林用局部流转图查看当前局面的来路和去路）。
 */
describe('neighborhoodOf (D9/D11)', () => {
  it('只返回当前局面的上一手和下一手，不把无关入口堆在一起', () => {
    const graph = neighborhoodOf({
      selectedKey: 'main-resp_1h',
      nodes: [
        { key: 'main-st_opening', title: 'st_opening' },
        { key: 'main-resp_1h', title: 'resp_1h' },
        { key: 'main-rebid_1h_1nt', title: 'rebid_1h_1nt' },
        { key: 'main-overcall_1s', title: 'overcall_1s' },
      ],
      edges: [
        { from: 'main-st_opening', to: 'main-resp_1h', labels: ['1♥'] },
        { from: 'main-resp_1h', to: 'main-rebid_1h_1nt', labels: ['1NT'] },
      ],
    });
    expect(graph.current?.key).toBe('main-resp_1h');
    expect(graph.parents.map((n) => n.key)).toEqual(['main-st_opening']);
    expect(graph.children.map((n) => n.key)).toEqual(['main-rebid_1h_1nt']);
    expect(graph.parents.concat(graph.children).some((n) => n.key === 'main-overcall_1s')).toBe(false);
  });

  it('窄屏把流转图改成上下排列，当前局面落在可视宽度内', () => {
    const wide = flowLayout({ containerWidth: 900, parentCount: 1, childCount: 8 });
    expect(wide.orientation).toBe('horizontal');
    expect(wide.width).toBeGreaterThan(640);

    const narrow = flowLayout({ containerWidth: 360, parentCount: 1, childCount: 8 });
    expect(narrow.orientation).toBe('vertical');
    expect(narrow.width).toBeLessThanOrEqual(360);
    expect(narrow.current.x).toBeGreaterThanOrEqual(0);
    expect(narrow.current.x + narrow.nodeW).toBeLessThanOrEqual(360);
    expect(narrow.parents[0]!.y).toBeLessThan(narrow.current.y);
    expect(narrow.children[0]!.y).toBeGreaterThan(narrow.current.y);
  });
});
