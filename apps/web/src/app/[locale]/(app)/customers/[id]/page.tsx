import { CustomerDetailView } from '@/features/customers/CustomerDetailView';

export default async function Page({ params }: PageProps<'/[locale]/customers/[id]'>) {
  const { id } = await params;
  return <CustomerDetailView id={id} />;
}
