import { LibraryView } from '@/components/library/library-view';
import { ensureSeeded } from '@/lib/server/importer';
import { listUploadableCollections } from '@/lib/server/queries';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: '本地牌库',
  description: '把 PBN 文件导入浏览器本地牌库，随时编辑、做双明手分析并投屏演示。',
};

export default function LibraryPage() {
  ensureSeeded();
  const uploadTargets = listUploadableCollections();
  return <LibraryView uploadTargets={uploadTargets} />;
}
