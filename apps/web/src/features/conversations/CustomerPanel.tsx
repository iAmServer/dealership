'use client';

import type { ConversationDetail } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { DetailList } from '@/components/ui/DetailList';
import uiStyles from '@/components/ui/ui.module.scss';
import { useFormat } from '@/hooks/useFormat';
import { Link } from '@/i18n/navigation';
import { personName, vehicleName } from '@/lib/format';

export function CustomerPanel({ conversation }: { conversation: ConversationDetail }) {
  const t = useTranslations('Conversations');
  const tLocale = useTranslations('Enums.Locale');
  const format = useFormat();
  const customer = conversation.customerDetails;
  const interest = conversation.vehicleOfInterest;

  return (
    <section className={uiStyles.card}>
      <h2>{t('customerPanel')}</h2>
      {customer ? (
        <DetailList
          items={[
            [
              t('customer'),
              <Link key="customer" href={`/customers/${customer.id}`}>
                {personName(customer)}
              </Link>,
            ],
            [
              t('contact'),
              [customer.email, customer.phone && format.phone(customer.phone)]
                .filter(Boolean)
                .join(' · ') || '—',
            ],
            [t('preferredLanguage'), tLocale(customer.preferredLocale)],
            [
              t('vehiclesOnFile'),
              customer.vehicles.map((v) => vehicleName(v)).join(', ') || t('none'),
            ],
          ]}
        />
      ) : (
        <p className={uiStyles.muted}>{t('noCustomer')}</p>
      )}
      {interest && (
        <DetailList
          items={[
            [
              t('vehicleOfInterest'),
              <Link key="vehicle" href={`/vehicles/${interest.id}`}>
                {vehicleName(interest)}
              </Link>,
            ],
          ]}
        />
      )}
    </section>
  );
}
