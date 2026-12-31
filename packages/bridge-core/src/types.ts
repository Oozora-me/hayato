/** 基础领域类型（L01）：牌张、手牌、牌局、叫品、局况、随机源端口。 */

export type Seat = 'N' | 'E' | 'S' | 'W';
export type Suit = 'S' | 'H' | 'D' | 'C';
export type Denom = Suit | 'NT';
export type Rank = 'A' | 'K' | 'Q' | 'J' | 'T' | '9' | '8' | '7' | '6' | '5' | '4' | '3' | '2';
export type Side = 'NS' | 'EW';

/** 牌张编码：花色在前（PBN 风格），如 "SA"、"HT"、"D9" */
export type Card = `${Suit}${Rank}`;

/** 局况取值与 PBN / 数据库 / DDS 既有约定一致 */
export type Vulnerability = 'None' | 'NS' | 'EW' | 'All';

/** 一手牌：每花色按大到小排列 */
export type Hand = Record<Suit, Rank[]>;
/** 一副四手牌 */
export type Deal = Record<Seat, Hand>;

export type Call = 'P' | 'X' | 'XX' | `${1 | 2 | 3 | 4 | 5 | 6 | 7}${Denom}`;

export interface Contract {
  level: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  denom: Denom;
  doubled: 0 | 1 | 2;
  declarer: Seat;
}

export interface Rng {
  /** [0, 1) 均匀随机 */
  next(): number;
  /** 派生独立子流（不推进父流） */
  fork(label: string): Rng;
}
