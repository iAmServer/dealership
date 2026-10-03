import { KnowledgeSourceView } from '@/features/knowledge/KnowledgeSourceView';

export default async function Page({ params }: PageProps<'/[locale]/knowledge/[id]'>) {
  const { id } = await params;
  return <KnowledgeSourceView id={id} />;
}
