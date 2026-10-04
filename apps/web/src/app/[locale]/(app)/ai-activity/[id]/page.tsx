import { AIRunDetailView } from '@/features/ai-activity/AIRunDetailView';

export default async function Page({ params }: PageProps<'/[locale]/ai-activity/[id]'>) {
  const { id } = await params;
  return <AIRunDetailView id={id} />;
}
