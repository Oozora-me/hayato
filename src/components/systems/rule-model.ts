import { auctionState, handCount, isLegalAuction, parseCall, parseHand } from '@hayato/bridge-core';
import { chooseBid, emptyKnowledge } from '@hayato/bridge-engine';
import { loadSystem, type SysRule, type SysState, type SystemDoc } from '@hayato/bridge-system';

// Identity matters: shared templates and main trees need not use the same state namespace.
export function changeRule(doc: SystemDoc, state: SysState, original: SysRule | null, draft: SysRule | null): SystemDoc {
  const rules = state.rules.slice();
  const index = original ? rules.indexOf(original) : rules.length;
  if (index < 0) throw new Error('规则已变更，请重新选择');
  rules.splice(index, original ? 1 : 0, ...(draft ? [draft] : []));
  const replace = <T extends { states: SysState[] }>(tree: T) =>
    tree.states.includes(state) ? { ...tree, states: tree.states.map(s => s === state ? { ...s, rules } : s) } : tree;
  return {
    ...doc, trees: doc.trees.map(replace),
    sharedTrees: Object.fromEntries(Object.entries(doc.sharedTrees).map(([key, tree]) => [key, replace(tree)])),
  };
}

export function trial(doc: SystemDoc, text: string, history: string) {
  const hand = parseHand(text);
  if (handCount(hand) !== 13) throw new Error('请输入 13 张牌，按 ♠.♥.♦.♣ 排列');
  const auction = history.split(/[\s,，-]+/).filter(Boolean).map(token => {
    const call = parseCall(token);
    if (!call) throw new Error(`无法识别的叫品：${token}`);
    return call;
  });
  const { turn, ended } = auctionState(auction, 'N');
  if (!isLegalAuction(auction, 'N') || ended) throw new Error('叫牌序列不合法或已经结束');
  return chooseBid({ system: loadSystem(doc), hand, auction, dealer: 'N', seat: turn, vulnerability: 'None', knowledge: emptyKnowledge() });
}
