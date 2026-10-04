import { ServiceRequestDetailView } from '@/features/service/ServiceRequestDetailView';

export default async function Page({ params }: PageProps<'/[locale]/service/[id]'>) {
  const { id } = await params;
  return <ServiceRequestDetailView id={id} />;
}
