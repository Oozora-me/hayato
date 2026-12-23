/// <reference lib="webworker" />
/**
 * 双明手求解 Worker：在独立线程中加载 bridge-dds（WASM）。
 * - kind = 'dd'  ：单副牌 20 格结果表 + DealerPar
 * - kind = 'play'：某个出牌局面下，下一家所有候选牌的双明手得分（SolveBoardPBN + equals 展开）
 */
import { Dds, loadDds } from 'bridge-dds';

interface DdRequest {
  id: number;
  kind?: 'dd';
  /** DDS Deal 字符串，N 起手，如 "N:AKQ... ..." */
  deal: string;
  /** DDS 方位枚举：0=N 1=E 2=S 3=W */
  dealer: number;
  /** DDS 局况枚举：0=None 1=Both 2=NS 3=EW */
  vul: number;
}

interface PlayRequest {
  id: number;
  kind: 'play';
  /** 将牌：0=S 1=H 2=D 3=C 4=NT */
  trump: number;
  /** 当前墩首攻者：0=N 1=E 2=S 3=W */
  first: number;
  currentTrickSuit: number[];
  currentTrickRank: number[];
  /** 四家剩余牌 "N:xxx. E:... S:... W:..." */
  remainCards: string;
}

type WorkerRequest = DdRequest | PlayRequest;

const SUIT_CH = ['S', 'H', 'D', 'C'] as const;
const RANK_CH: Record<number, string> = {
  2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: 'T', 11: 'J', 12: 'Q', 13: 'K', 14: 'A',
};

let ddsPromise: Promise<Dds> | null = null;

function getDds(): Promise<Dds> {
  if (!ddsPromise) {
    ddsPromise = loadDds().then((mod) => new Dds(mod));
    ddsPromise.catch(() => {
      ddsPromise = null;
    });
  }
  return ddsPromise;
}

function solvePlay(dds: Dds, req: PlayRequest) {
  // solutions = 3：返回全部合法牌（同值牌会收进 equals 位掩码，需要展开）
  const ft = dds.SolveBoardPBN(
    {
      trump: req.trump,
      first: req.first,
      currentTrickSuit: req.currentTrickSuit,
      currentTrickRank: req.currentTrickRank,
      remainCards: req.remainCards,
    },
    -1,
    3,
    1,
  );
  const scores = new Map<string, number>();
  const count = Math.min(ft.cards, ft.suit.length, ft.rank.length, ft.score.length);
  for (let i = 0; i < count; i += 1) {
    const suit = SUIT_CH[ft.suit[i]!];
    if (!suit) continue;
    const rank = ft.rank[i]!;
    const score = ft.score[i]!;
    const rankChar = RANK_CH[rank];
    if (rankChar) scores.set(`${suit}${rankChar}`, score);
    // equals 位掩码：bit r 置位表示点数 r 的牌与主返回牌等价（同分）
    const eq = ft.equals[i] ?? 0;
    for (let r = 2; r <= 14; r += 1) {
      if ((eq & (1 << r)) !== 0) scores.set(`${suit}${RANK_CH[r]!}`, score);
    }
  }
  return Array.from(scores.entries()).map(([card, score]) => ({ card, score }));
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  const started = performance.now();
  try {
    const dds = await getDds();
    if (req.kind === 'play') {
      const cards = solvePlay(dds, req);
      self.postMessage({
        id: req.id,
        ok: true,
        result: { cards, ms: Math.round(performance.now() - started) },
      });
      return;
    }
    const tableResult = dds.CalcDDTablePBN({ cards: req.deal });
    const table: number[][] = tableResult.resTable.map((row) => [...row]);
    const par = dds.DealerPar(tableResult, req.dealer, req.vul);
    self.postMessage({
      id: req.id,
      ok: true,
      result: {
        table,
        par: { score: par.score, contracts: [...par.contracts] },
        ms: Math.round(performance.now() - started),
      },
    });
  } catch (error) {
    ddsPromise = null;
    self.postMessage({
      id: req.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
