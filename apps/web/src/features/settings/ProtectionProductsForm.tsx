'use client';

import type { ProtectionProduct } from '@dealership/types';
import { useTranslations } from 'next-intl';
import { type FormEvent } from 'react';
import { ErrorMessage } from '@/components/ui/ErrorMessage';
import { QueryState } from '@/components/ui/QueryState';
import uiStyles from '@/components/ui/ui.module.scss';
import { useApiMutation } from '@/hooks/useApiMutation';
import { useApiQuery } from '@/hooks/useApiQuery';
import { useFormat } from '@/hooks/useFormat';

const PATH = '/closing/products';

/** The protection products the assistant may offer, e.g. paint protection (Stage 5.3). */
export function ProtectionProductsForm() {
  const t = useTranslations('Settings');
  const format = useFormat();
  const products = useApiQuery<ProtectionProduct[]>(PATH);
  const save = useApiMutation<ProtectionProduct>([PATH]);

  function onAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    save.mutate(
      {
        method: 'POST',
        path: PATH,
        body: {
          name: String(form.get('name') ?? '').trim(),
          description: String(form.get('description') ?? '').trim() || null,
          price: Number(form.get('price')),
          sortOrder: products.data?.length ?? 0,
        },
      },
      { onSuccess: () => formElement.reset() },
    );
  }

  return (
    <>
      <h3>{t('productsTitle')}</h3>
      <p className={uiStyles.muted}>{t('productsHint')}</p>
      <QueryState query={products}>
        {(list) =>
          list.length ? (
            <table className={uiStyles.table}>
              <thead>
                <tr>
                  <th>{t('productName')}</th>
                  <th>{t('productPrice')}</th>
                  <th>{t('active')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.map((product) => (
                  <tr key={product.id}>
                    <td>
                      {product.name}
                      {product.description && (
                        <div className={`${uiStyles.muted} ${uiStyles.small}`}>
                          {product.description}
                        </div>
                      )}
                    </td>
                    <td>{format.money(product.price)}</td>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`${t('active')}: ${product.name}`}
                        checked={product.active}
                        onChange={(e) =>
                          save.mutate({
                            method: 'PATCH',
                            path: `${PATH}/${product.id}`,
                            body: { active: e.target.checked },
                          })
                        }
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        onClick={() =>
                          save.mutate({ method: 'DELETE', path: `${PATH}/${product.id}` })
                        }
                      >
                        {t('remove')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className={uiStyles.muted}>{t('noProducts')}</p>
          )
        }
      </QueryState>
      <form className={uiStyles.form} onSubmit={onAdd} aria-label={t('addProduct')}>
        <label className={uiStyles.field}>
          <span>{t('productName')}</span>
          <input name="name" required maxLength={80} />
        </label>
        <label className={uiStyles.field}>
          <span>{t('productDescription')}</span>
          <input name="description" maxLength={500} />
        </label>
        <label className={uiStyles.field}>
          <span>{t('productPrice')}</span>
          <input name="price" type="number" min={0} step="0.01" required />
        </label>
        <div>
          <button type="submit" className={uiStyles.primaryButton} disabled={save.isPending}>
            {t('addProduct')}
          </button>
        </div>
      </form>
      {save.isError && <ErrorMessage error={save.error} />}
    </>
  );
}
