import { AppointmentDetailView } from '@/features/appointments/AppointmentDetailView';

export default async function Page({ params }: PageProps<'/[locale]/appointments/[id]'>) {
  const { id } = await params;
  return <AppointmentDetailView id={id} />;
}
