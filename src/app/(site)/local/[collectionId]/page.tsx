import { LocalCollectionView } from '@/components/library/local-collection-view';

export const metadata = {
  title: '本地牌局',
};

interface LocalPageProps {
  params: Promise<{ collectionId: string }>;
  searchParams: Promise<{ edit?: string }>;
}

export default async function LocalCollectionPage({ params, searchParams }: LocalPageProps) {
  const { collectionId } = await params;
  const sp = await searchParams;
  return <LocalCollectionView collectionId={collectionId} initialEditing={sp.edit === '1'} />;
}
