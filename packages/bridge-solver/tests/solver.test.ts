import { describe, expect, it } from 'vitest';
import { cardRank, cardSuit, emptyDeal, fullDeck, parseDealPbn, SEATS, type Deal } from '@hayato/bridge-core';
import {
  DdsError, createCachedSolver, createNodeSolver, createWorkerSolver, ddCacheKey, ddsDealerIndex,
  ddsVulIndex, fromDdsTable, toDdsDeal, type DdTable, type DdsSolver, type WorkerLike,
} from '../src';

const deal = parseDealPbn('N:AKQJT98765432... E:... S:... W:...').deal;
function makeFullDeal(): Deal {
  const deck = fullDeck();
  const d = emptyDeal();
  SEATS.forEach((seat, i) => {
    for (const card of deck.slice(i * 13, i * 13 + 13)) d[seat][cardSuit(card)].push(cardRank(card));
  });
  return d;
}
const fullDeal: Deal = makeFullDeal();

const rawTable = [
  [13, 0, 0, 0], // S
  [12, 1, 0, 0], // H
  [11, 2, 0, 0], // D
  [10, 3, 0, 0], // C
  [13, 1, 0, 0], // NT
];

describe('mapping', () => {
  it('converts DDS arrays to normalized DdTable', () => {
    const t = fromDdsTable(rawTable, { score: 980, contracts: ['6S-NS'] });
    expect(t.tricks.S.N).toBe(13);
    expect(t.tricks.S.W).toBe(0);
    expect(t.tricks.NT.E).toBe(1);
    expect(t.par).toEqual({ nsScore: 980, contracts: ['6S-NS'] });
    expect(() => fromDdsTable([[1]])).toThrowError(DdsError);
    expect(() => fromDdsTable(rawTable.map((r, i) => (i === 0 ? [99, 0, 0, 0] : r)))).toThrowError(DdsError);
  });

  it('maps dealer and vulnerability indices', () => {
    expect(ddsDealerIndex('N')).toBe(0);
    expect(ddsDealerIndex('W')).toBe(3);
    expect(ddsVulIndex('None')).toBe(0);
    expect(ddsVulIndex('All')).toBe(1);
    expect(ddsVulIndex('NS')).toBe(2);
    expect(ddsVulIndex('EW')).toBe(3);
  });

  it('builds stable cache keys and rejects invalid deals', () => {
    const key1 = ddCacheKey(fullDeal, 'N', 'None');
    const key2 = ddCacheKey(fullDeal, 'N', 'None');
    expect(key1).toBe(key2);
    expect(key1).toContain('|N|None');
    expect(toDdsDeal(fullDeal).startsWith('N:')).toBe(true);
    expect(() => toDdsDeal(deal)).toThrowError(DdsError);
    expect(() => ddCacheKey(deal, 'N', 'None')).toThrowError(DdsError);
  });
});

describe('cached solver', () => {
  it('hits cache, dedupes in-flight and does not cache failures', async () => {
    let calls = 0;
    const base: DdsSolver = {
      async ddTable() {
        calls += 1;
        await new Promise((r) => setTimeout(r, 5));
        return fromDdsTable(rawTable);
      },
    };
    const store = new Map<string, DdTable>();
    const cache = { get: (k: string) => store.get(k), set: (k: string, v: DdTable) => void store.set(k, v) };
    const solver = createCachedSolver(base, cache);
    const [a, b] = await Promise.all([solver.ddTable(fullDeal, 'E', 'NS'), solver.ddTable(fullDeal, 'E', 'NS')]);
    expect(a).toEqual(b);
    expect(calls).toBe(1);
    await solver.ddTable(fullDeal, 'E', 'NS');
    expect(calls).toBe(1);
    expect(store.size).toBe(1);

    let failCalls = 0;
    const failing = createCachedSolver(
      { async ddTable() { failCalls += 1; throw new DdsError('DDS_ERROR', 'boom'); } },
      cache,
    );
    await expect(failing.ddTable(fullDeal, 'S', 'All')).rejects.toThrowError(DdsError);
    await expect(failing.ddTable(fullDeal, 'S', 'All')).rejects.toThrowError(DdsError);
    expect(failCalls).toBe(2);
  });
});

describe('worker adapter', () => {
  class FakeWorker implements WorkerLike {
    listeners: Record<string, Array<(e: unknown) => void>> = {};
    sent: unknown[] = [];
    postMessage(message: unknown) {
      this.sent.push(message);
      const req = message as { id: number; dealer: number; vul: number; deal: string };
      if (req.deal.includes('BAD')) {
        queueMicrotask(() => this.emit('message', { data: { id: req.id, ok: false, error: 'bad deal' } }));
        return;
      }
      setTimeout(() => this.emit('message', { data: { id: req.id, ok: true, result: { table: rawTable, par: { score: 400, contracts: ['3NT-NS'] } } } }), 1);
    }
    addEventListener(type: string, listener: (e: unknown) => void) {
      (this.listeners[type] ??= []).push(listener);
    }
    removeEventListener() {}
    emit(type: string, event: unknown) {
      for (const l of this.listeners[type] ?? []) l(event);
    }
    terminate() {}
  }

  it('resolves and rejects through the worker protocol', async () => {
    const fake = new FakeWorker();
    const solver = createWorkerSolver({ createWorker: () => fake, timeoutMs: 500 });
    const t = await solver.ddTable(fullDeal, 'E', 'All');
    expect(t.tricks.S.N).toBe(13);
    expect(t.par?.nsScore).toBe(400);
    const req = fake.sent[0] as { kind: string; dealer: number; vul: number; deal: string };
    expect(req.kind).toBe('dd');
    expect(req.dealer).toBe(1);
    expect(req.vul).toBe(1);
    expect(req.deal.startsWith('N:')).toBe(true);
    solver.dispose();
  });

  it('times out and rejects unavailable worker', async () => {
    const silent: WorkerLike = { postMessage() {}, addEventListener() {}, removeEventListener() {} };
    const solver = createWorkerSolver({ createWorker: () => silent, timeoutMs: 10 });
    await expect(solver.ddTable(fullDeal, 'N', 'None')).rejects.toMatchObject({ code: 'TIMEOUT' });
    const broken = createWorkerSolver({ createWorker: () => { throw new Error('no worker'); } });
    await expect(broken.ddTable(fullDeal, 'N', 'None')).rejects.toMatchObject({ code: 'SOLVER_UNAVAILABLE' });
  });
});

describe('node adapter with injected loader', () => {
  it('loads once and computes tables via injected dds module', async () => {
    let loads = 0;
    const solver = await createNodeSolver({
      loader: async () => ({
        loadDds: async () => { loads += 1; return { ready: true }; },
        Dds: class {
          CalcDDTablePBN() { return { resTable: rawTable }; }
          DealerPar() { return { score: 620, contracts: ['4S-NS'] }; }
        },
      }),
    });
    const t = await solver.ddTable(fullDeal, 'S', 'NS');
    expect(loads).toBe(1);
    expect(t.tricks.NT.N).toBe(13);
    expect(t.tricks.NT.E).toBe(1);
    expect(t.par).toEqual({ nsScore: 620, contracts: ['4S-NS'] });
    expect(solver.ddTableSync!(fullDeal, 'S', 'NS').tricks.D.E).toBe(2);
    await expect(createNodeSolver({ loader: async () => { throw new Error('missing'); } })).rejects.toMatchObject({ code: 'SOLVER_UNAVAILABLE' });
  });

  it('D28/D36: ddAllTricks returns declarer tricks for each opening lead', async () => {
    const solver = await createNodeSolver({
      loader: async () => ({
        loadDds: async () => ({ ready: true }),
        Dds: class {
          CalcDDTablePBN() { return { resTable: rawTable }; }
          DealerPar() { return { score: 620, contracts: ['4S-NS'] }; }
          SolveBoardPBN(deal: { trump: number; first: number }) {
            expect(deal.trump).toBe(0);
            expect(deal.first).toBe(3);
            return { cards: 2, suit: [0, 1], rank: [14, 13], equals: [0, 0], score: [4, 3] };
          }
        },
      }),
    });
    const leads = solver.ddAllTricksSync!(fullDeal, 'S', 'W');
    expect(leads.SA).toBe(9);
    expect(leads.HK).toBe(10);
  });
});
