import { ConversationDetailView } from '@/features/conversations/ConversationDetailView';

export default async function Page({ params }: PageProps<'/[locale]/conversations/[id]'>) {
  const { id } = await params;
  return <ConversationDetailView id={id} />;
}
