'use client';

import type { VehicleFloorPrice as FloorPrice } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useFormat } from '@/hooks/useFormat';

/**
 * The unit's floor price (Stage 12.2): the assistant refuses offers below it and never
 * learns it. Shown only to users who manage inventory.
 */
export function VehicleFloorPrice({ vehicleId }: { vehicleId: string }) {
  const t = useTranslations('Vehicles');
  const format = useFormat();
  const path = `/vehicles/${encodeURIComponent(vehicleId)}/floor-price`;
  const query = useApiQuery<FloorPrice>(path);
  const save = useApiMutation<FloorPrice>([path]);
  const [draft, setDraft] = useState('');

  const send = (floorPrice: number | null) =>
    save.mutate({ method: 'PUT', path, body: { floorPrice } }, { onSuccess: () => setDraft('') });

  return (
    <section className={uiStyles.card} aria-labelledby="floor-price">
      <h2 id="floor-price">{t('floorPriceTitle')}</h2>
      <p className={uiStyles.muted}>{t('floorPriceHint')}</p>
      <QueryState query={query}>
        {({ floorPrice }) => (
          <>
            <p>
              {floorPrice === null
                ? t('floorPriceNone')
                : t('floorPriceCurrent', { price: format.money(floorPrice) })}
            </p>
            <form
              className={uiStyles.form}
              onSubmit={(event) => {
                event.preventDefault();
                const value = Number(draft);
                if (draft && value > 0) send(value);
              }}
            >
              <label className={uiStyles.field}>
                <span>{t('floorPriceLabel')}</span>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  inputMode="decimal"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                />
              </label>
              <div className={uiStyles.actions}>
                <button
                  type="submit"
                  className={uiStyles.primaryButton}
                  disabled={save.isPending || !draft}
                >
                  {t('floorPriceSave')}
                </button>
                {floorPrice !== null && (
                  <button
                    type="button"
                    className={uiStyles.secondaryButton}
                    disabled={save.isPending}
                    onClick={() => send(null)}
                  >
                    {t('floorPriceClear')}
                  </button>
                )}
              </div>
            </form>
          </>
        )}
      </QueryState>
      {save.isError && <ErrorMessage error={save.error} />}
    </section>
  );
}
