'use client';

import type { LeadClosing } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/Badge';
import { DetailList } from '@/components/ui/DetailList';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useFormat } from '@/hooks/useFormat';

/** The deal the customer agreed with the assistant, and their credit application consent (Stage 5.3). */
export function LeadClosingPanel({ leadId }: { leadId: string }) {
  const t = useTranslations('Leads');
  const tStructure = useTranslations('Enums.DealStructure');
  const tFulfilment = useTranslations('Enums.Fulfilment');
  const tCredit = useTranslations('Enums.CreditCheckStatus');
  const tChannel = useTranslations('Enums.NotificationChannel');
  const tFrequency = useTranslations('Enums.PaymentFrequency');
  const format = useFormat();
  const query = useApiQuery<LeadClosing>(`/leads/${encodeURIComponent(leadId)}/closing`);
  const closing = query.data;
  if (!closing || (!closing.deal && !closing.creditChecks.length)) return null;
  const { deal, creditChecks } = closing;

  return (
    <section className={uiStyles.card} aria-labelledby="agreed-deal">
      <h2 id="agreed-deal">{t('dealTitle')}</h2>
      {deal && (
        <DetailList
          items={[
            [t('vehicle'), deal.vehicleLabel],
            [t('dealStructure'), tStructure(deal.structure)],
            [t('dealPrice'), format.money(deal.listPrice - deal.discount)],
            ...(deal.payment !== null
              ? ([
                  [
                    t('dealPayment'),
                    t('dealPaymentValue', {
                      payment: format.money(deal.payment),
                      frequency: deal.frequency ? tFrequency(deal.frequency as 'weekly') : '',
                      term: deal.termMonths ?? 0,
                    }),
                  ],
                ] as [string, string][])
              : []),
            [
              t('dealProducts'),
              deal.products.length
                ? deal.products.map((p) => `${p.name} (${format.money(p.price)})`).join(', ')
                : t('dealNoProducts'),
            ],
            [
              t('dealFulfilment'),
              deal.fulfilment === 'DELIVERY'
                ? `${tFulfilment('DELIVERY')}: ${deal.deliveryAddress ?? ''} (${format.money(deal.deliveryFee)})`
                : tFulfilment('PICKUP'),
            ],
            [t('dealTiming'), deal.preferredTiming ?? '—'],
            [t('created'), format.dateTime(deal.createdAt)],
          ]}
        />
      )}
      {creditChecks.length > 0 && (
        <>
          <h3>{t('creditTitle')}</h3>
          <ul>
            {creditChecks.map((check) => (
              <li key={check.id}>
                <Badge tone={check.status === 'CONSENTED' ? 'positive' : 'neutral'}>
                  {tCredit(check.status)}
                </Badge>{' '}
                {tChannel(check.channel)} {check.destination} · {format.dateTime(check.createdAt)}
                {check.customerReply && (
                  <div className={`${uiStyles.muted} ${uiStyles.small}`}>
                    {t('creditReply', { reply: check.customerReply })}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
