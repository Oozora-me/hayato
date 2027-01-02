export type AuctionPhase = 'opening' | 'response' | 'rebid' | 'reresponse' | 'competitive' | 'later';

export const AUCTION_PHASES: Array<{ id: AuctionPhase; label: string }> = [
  { id: 'opening', label: '开叫' },
  { id: 'response', label: '应叫' },
  { id: 'rebid', label: '再叫' },
  { id: 'reresponse', label: '再应叫' },
  { id: 'competitive', label: '争叫' },
  { id: 'later', label: '后续' },
];

function partsOf(pattern: string): string[] {
  return pattern
    .split('-')
    .map((part) => part.trim())
    .filter((part) => part && part !== '...');
}

function tokensOf(pattern: string): string[] {
  return partsOf(pattern).filter((part) => part !== '?');
}

function isPass(token: string): boolean {
  return token === 'P' || token === 'Pass';
}

function isBid(token: string): boolean {
  return !isPass(token) && token !== 'X' && token !== 'XX';
}

/** 按叫牌进程把局面分到开叫、应叫、再叫、再应叫、争叫或后续。 */
export function classifyAuctionPhase(pattern: string): AuctionPhase {
  const parts = partsOf(pattern);
  const tokens = tokensOf(pattern);
  const calls = tokens.filter((token) => !isPass(token));
  if (calls.length === 0) return 'opening';
  const actorIndex = parts.lastIndexOf('?');
  const beforeActor = actorIndex >= 0 ? parts.slice(0, actorIndex) : tokens;
  const directOvercall = beforeActor.length === 1 && isBid(beforeActor[0]!);
  const balancing = beforeActor.length >= 3
    && isBid(beforeActor[0]!)
    && beforeActor.slice(1).every((token) => isPass(token));
  const competitive = directOvercall
    || balancing
    || calls.some((token) => token === 'X' || token === 'XX')
    || tokens.some((token, index) => index > 0 && isBid(token) && isBid(tokens[index - 1]!));
  if (competitive) return 'competitive';
  if (calls.length === 1) return 'response';
  if (calls.length === 2) return 'rebid';
  if (calls.length === 3) return 'reresponse';
  return 'later';
}
