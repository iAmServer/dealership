import { LeadDetailView } from '@/features/leads/LeadDetailView';

export default async function Page({ params }: PageProps<'/[locale]/leads/[id]'>) {
  const { id } = await params;
  return <LeadDetailView id={id} />;
}
