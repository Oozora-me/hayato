/**
 * 抓取 2026 USBC（美国桥牌锦标赛）公开组 / 混合组的公开 PBN 牌谱到本地 seed/pbn/。
 * 数据来源：https://usbf.org/2026-usbcs/links-to-complete-bidding-and-play-records
 *
 * 用法：npm run fetch:seed
 * 依赖系统里的 curl（走系统代理设置）。
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PAGE_URL = 'https://usbf.org/2026-usbcs/links-to-complete-bidding-and-play-records';
const ORIGIN = 'https://usbf.org';
const OUTPUT_DIR = path.resolve(process.cwd(), 'seed');
const PBN_DIR = path.join(OUTPUT_DIR, 'pbn');

interface RoundManifest {
  title: string;
  subtitle?: string;
  file: string;
}
interface StageManifest {
  title: string;
  description?: string;
  rounds: RoundManifest[];
}
interface CollectionManifest {
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  kind: 'event';
  location: string;
  startDate: string;
  endDate: string;
  sourceUrl: string;
  accent: string;
  stages: StageManifest[];
}
interface SeedManifest {
  source: string;
  fetchedAt: string;
  collections: CollectionManifest[];
}

interface Section {
  heading: string;
  links: { label: string; href: string }[];
}

function curlText(url: string): string {
  return execFileSync('curl', ['-sS', '-m', '120', '-L', '-A', 'Mozilla/5.0 (BridgeDeck seed fetcher)', url], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

function curlFile(url: string, dest: string): void {
  execFileSync('curl', ['-sS', '-m', '180', '-L', '-A', 'Mozilla/5.0 (BridgeDeck seed fetcher)', '-o', dest, url], {
    stdio: 'pipe',
  });
}

function parseSections(html: string): Section[] {
  const body = html.slice(html.indexOf('Links to Complete Bidding'));
  const parts = body.split(/<h6[^>]*>([\s\S]*?)<\/h6>/i);
  const sections: Section[] = [];
  for (let i = 1; i + 1 < parts.length; i += 2) {
    const heading = parts[i]!.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();
    const chunk = parts[i + 1]!;
    const links: { label: string; href: string }[] = [];
    const re = /<a[^>]+href="([^"]+\.pbn)"[^>]*>([\s\S]*?)<\/a>/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(chunk))) {
      links.push({ label: m[2]!.replace(/<[^>]+>/g, '').trim(), href: m[1]! });
    }
    if (links.length) sections.push({ heading, links });
  }
  return sections;
}

function buildCollection(
  slug: 'open' | 'mixed',
  sections: Section[],
  meta: Omit<CollectionManifest, 'slug' | 'stages'>,
): { collection: CollectionManifest; downloads: { url: string; file: string }[] } {
  const rr = sections.find((s) => new RegExp(`${slug}\\s+round\\s+robin`, 'i').test(s.heading));
  const ko = sections.find((s) => new RegExp(`${slug}\\s+knockout`, 'i').test(s.heading));
  const stages: StageManifest[] = [];
  const downloads: { url: string; file: string }[] = [];
  const prefix = `usbc-2026-${slug}`;

  if (rr) {
    const rounds: RoundManifest[] = rr.links.map((link, idx) => {
      const roundNo = idx + 1;
      const file = `${prefix}/rr-${String(roundNo).padStart(2, '0')}.pbn`;
      downloads.push({ url: ORIGIN + link.href, file });
      return {
        title: `循环赛 · 第 ${roundNo} 轮`,
        subtitle: `Round Robin Round ${roundNo}`,
        file,
      };
    });
    stages.push({
      title: '循环赛',
      description: '15 轮循环赛，每轮含开室与闭室两份记录',
      rounds,
    });
  }

  if (ko) {
    // 按标签前缀分组：QF / SF / F
    const groups: { key: 'QF' | 'SF' | 'F'; label: string; en: string; links: { label: string; href: string }[] }[] = [
      { key: 'QF', label: '1/4 决赛', en: 'Quarterfinal', links: [] },
      { key: 'SF', label: '半决赛', en: 'Semifinal', links: [] },
      { key: 'F', label: '决赛', en: 'Final', links: [] },
    ];
    for (const link of ko.links) {
      if (/^QF/i.test(link.label)) groups[0]!.links.push(link);
      else if (/^SF/i.test(link.label)) groups[1]!.links.push(link);
      else groups[2]!.links.push(link);
    }
    const qfStage = slug === 'mixed' ? '1/4 决赛' : '淘汰赛';
    for (const group of groups) {
      if (!group.links.length) continue;
      const rounds: RoundManifest[] = group.links.map((link, idx) => {
        const seg = idx + 1;
        const file = `${prefix}/${group.key.toLowerCase()}-${String(seg).padStart(2, '0')}.pbn`;
        downloads.push({ url: ORIGIN + link.href, file });
        return {
          title: `${group.label} · 第 ${seg} 节`,
          subtitle: `${group.en} · Segment ${seg}`,
          file,
        };
      });
      stages.push({
        title: group.label,
        description: `${group.label}共 ${rounds.length} 节牌谱`,
        rounds,
      });
    }
  }

  return { collection: { slug: prefix, ...meta, stages }, downloads };
}

async function main() {
  console.log('抓取 USBF 页面…', PAGE_URL);
  const html = curlText(PAGE_URL);
  const sections = parseSections(html);
  console.log('发现分区：', sections.map((s) => `${s.heading}(${s.links.length})`).join(' / '));

  const openSections = sections.filter((s) => /OPEN/i.test(s.heading));
  const mixedSections = sections.filter((s) => /MIXED/i.test(s.heading));

  const common = {
    kind: 'event' as const,
    location: 'Chicago, USA',
    startDate: '2026-04-10',
    endDate: '2026-04-25',
    sourceUrl: PAGE_URL,
  };

  const open = buildCollection('open', openSections, {
    ...common,
    title: '2026 USBC 公开组',
    subtitle: 'United States Bridge Championships · Open Teams',
    description:
      '美国桥牌锦标赛（USBC）公开组 2026 年芝加哥站。循环赛 15 轮与淘汰赛阶段均提供 LoveBridge 记录的完整 PBN：四手牌、开闭室叫牌与打牌记录。',
    accent: 'emerald',
  });

  const mixed = buildCollection('mixed', mixedSections, {
    ...common,
    title: '2026 USBC 混合组',
    subtitle: 'United States Bridge Championships · Mixed Teams',
    description:
      '美国桥牌锦标赛（USBC）混合组 2026 年芝加哥站。循环赛 15 轮与淘汰赛阶段的完整 PBN 牌谱，含开闭室叫牌与打牌过程。',
    accent: 'amber',
  });

  const manifest: SeedManifest = {
    source: PAGE_URL,
    fetchedAt: new Date().toISOString(),
    collections: [open.collection, mixed.collection],
  };

  fs.mkdirSync(PBN_DIR, { recursive: true });
  const allDownloads = [...open.downloads, ...mixed.downloads];
  let done = 0;
  for (const item of allDownloads) {
    const dest = path.join(PBN_DIR, item.file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (!fs.existsSync(dest) || fs.statSync(dest).size < 200) {
      curlFile(item.url, dest);
    }
    done += 1;
    if (done % 10 === 0 || done === allDownloads.length) console.log(`已下载 ${done}/${allDownloads.length}`);
  }

  fs.writeFileSync(path.join(OUTPUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log('清单已写入 seed/manifest.json');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
