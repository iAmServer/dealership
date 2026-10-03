import { VehicleDetailView } from '@/features/vehicles/VehicleDetailView';

export default async function Page({ params }: PageProps<'/[locale]/vehicles/[id]'>) {
  const { id } = await params;
  return <VehicleDetailView id={id} />;
}
