import { LibraryView } from '@/components/library/library-view';

export const metadata = {
  title: '牌谱工作台',
  description: '把 PBN 文件导入浏览器本地牌库，随时编辑、做双明手分析并投屏演示。',
};

export default function LibraryPage() {
  return <LibraryView />;
}
