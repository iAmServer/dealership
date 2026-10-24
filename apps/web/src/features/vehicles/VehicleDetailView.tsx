'use client';

import type { Vehicle } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/Badge';
import { DetailList } from '@/components/ui/DetailList';
import { PageHeader } from '@/components/ui/PageHeader';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useCan } from '@/hooks/useCan';
import { useFormat } from '@/hooks/useFormat';
import { Link } from '@/i18n/navigation';
import { VEHICLE_STATUS_TONE, vehicleName } from '@/lib/format';
import { VehicleFloorPrice } from './VehicleFloorPrice';

export function VehicleDetailView({ id }: { id: string }) {
  const t = useTranslations('Vehicles');
  const tCommon = useTranslations('Common');
  const tStatus = useTranslations('Enums.VehicleStatus');
  const tCondition = useTranslations('Enums.VehicleCondition');
  const format = useFormat();
  const query = useApiQuery<Vehicle>(`/vehicles/${encodeURIComponent(id)}`);
  const canManage = useCan('inventory:manage');

  return (
    <QueryState query={query}>
      {(v) => (
        <>
          <PageHeader title={vehicleName(v)}>
            <Link href="/vehicles">{tCommon('backToList')}</Link>
          </PageHeader>
          {!!v.images?.length && (
            <section className={uiStyles.card} aria-labelledby="vehicle-photos">
              <h2 id="vehicle-photos">{t('photos')}</h2>
              <div className={uiStyles.photoStrip}>
                {v.images.map((src, index) => (
                  <a key={src} href={src} target="_blank" rel="noreferrer">
                    {/* Photos come from the dealership's inventory feed: any host, no Next image optimisation. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={src}
                      alt={t('photo', { n: index + 1, total: v.images!.length })}
                      loading="lazy"
                    />
                  </a>
                ))}
              </div>
            </section>
          )}
          <section className={uiStyles.card}>
            <DetailList
              items={[
                [
                  t('status'),
                  <Badge key="status" tone={VEHICLE_STATUS_TONE[v.status]}>
                    {tStatus(v.status)}
                  </Badge>,
                ],
                [t('condition'), tCondition(v.condition)],
                [t('price'), format.money(v.price)],
                [t('msrp'), format.money(v.msrp)],
                [
                  t('mileage'),
                  v.mileage === undefined ? '—' : t('km', { value: format.number(v.mileage) }),
                ],
                [t('stock'), v.stockNumber ?? '—'],
                [t('vin'), v.vin],
                [t('bodyStyle'), v.bodyStyle ?? '—'],
                [t('exterior'), v.exteriorColor ?? '—'],
                [t('interior'), v.interiorColor ?? '—'],
              ]}
            />
          </section>
          <section className={uiStyles.card}>
            <h2>{t('features')}</h2>
            {v.features.length ? (
              <ul>
                {v.features.map((feature) => (
                  <li key={feature}>{feature}</li>
                ))}
              </ul>
            ) : (
              <p className={uiStyles.muted}>{t('noFeatures')}</p>
            )}
          </section>
          {canManage && <VehicleFloorPrice vehicleId={v.id} />}
        </>
      )}
    </QueryState>
  );
}
