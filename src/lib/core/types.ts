/** BridgeDeck 领域类型：一副牌（Board）的完整内存模型。 */

export type Seat = 'N' | 'E' | 'S' | 'W';
export type Suit = 'S' | 'H' | 'D' | 'C';
export type Denom = Suit | 'NT';
export type Rank = 'A' | 'K' | 'Q' | 'J' | 'T' | '9' | '8' | '7' | '6' | '5' | '4' | '3' | '2';
export type Side = 'NS' | 'EW';
export type Vulnerability = 'None' | 'NS' | 'EW' | 'All';

/** 四手牌：每家按 ♠ ♥ ♦ ♣ 分组、由大到小排列 */
export type Hands = Record<Seat, Record<Suit, Rank[]>>;

/**
 * 叫牌过程中的一个叫品。
 * call 为规范化后的值：Pass | X | XX | AP | 1C..7NT
 */
export interface AuctionCall {
  call: string;
  /** 注释文本（来自 =n= 引用或 {..} 内联注释） */
  note?: string;
  /** 感叹号/问号后缀：! ? !! ?? !? ?! */
  suffix?: string;
  /** 原始 NAG 编号（$n） */
  nags?: number[];
  /** 违规标记（^I 不足叫牌 / ^S 越序叫牌） */
  irregular?: string;
}

/** 出牌记录中的一张牌；card 为 null 表示占位 '-'（未知 / 未打） */
export interface PlayCard {
  /** 牌张编码，如 SA、HT、D9；null 表示 '-' 占位 */
  card: string | null;
  note?: string;
  suffix?: string;
  nags?: number[];
  /** 违规标记（^R 藏牌 / ^L 越序首攻） */
  irregular?: string;
}

/** 解析 / 编辑后的一副牌 */
export interface Board {
  /** PBN 标签（规范大小写，如 Event / Site / Board / Dealer / Vulnerable ...） */
  tags: Record<string, string>;
  /** 四手牌；hasDeal 为 false 时为空牌 */
  deal: Hands;
  hasDeal: boolean;
  auction: AuctionCall[];
  /** 叫牌起始方位（通常等于 Dealer） */
  auctionStart: Seat;
  play: PlayCard[];
  /** 出牌起始方位（通常为首攻者，即庄家左手） */
  playStart: Seat;
  /** 注释序号 -> 文本（[Note "1=..."]） */
  notes: Record<string, string>;
  /** 解析过程中收集到的 ; 注释 */
  comments: string[];
}

export type DiagnosticLevel = 'error' | 'warn' | 'info';

export interface Diagnostic {
  level: DiagnosticLevel;
  message: string;
  /** 1-based 源文件行号 */
  line?: number;
  /** 0-based 第几副牌 */
  boardIndex?: number;
}

export interface ParseResult {
  boards: Board[];
  diagnostics: Diagnostic[];
}

/** 双明手结果（已换算为应用坐标） */
export interface DdResult {
  /** table[strain][seat]：strain 0=S 1=H 2=D 3=C 4=NT；seat 0=N 1=E 2=S 3=W */
  table: number[][];
  /** DealerPar：score 为 NS 视角分数，contracts 为原始合约串 */
  par: { score: number; contracts: string[] };
  /** 求解耗时（毫秒） */
  ms: number;
}
