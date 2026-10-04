import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import Script from 'next/script';
import { routing } from '@/i18n/routing';
import styles from './chat-demo.module.scss';

/** Seeded demo key (packages/database/seed). */
const DEMO_WIDGET_KEY = 'wk_demo_rallye_nissan';
/** The widget talks to the API directly, as it would from a dealership's own website. */
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

/** A stand-in dealership web page with the chat widget embedded (Stage 4.3). Public. */
export default async function ChatDemoPage({ params }: PageProps<'/[locale]/chat-demo'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('ChatDemo');
  return (
    <main className={styles.page}>
      <p className={styles.badge}>{t('badge')}</p>
      <h1>{t('title')}</h1>
      <p>{t('intro')}</p>
      <p>{t('howTo')}</p>
      <pre className={styles.snippet}>
        {`<script src="https://your-app/widget.min.js" data-widget-key="wk_…" async></script>`}
      </pre>
      <Script
        src="/widget.min.js"
        strategy="afterInteractive"
        data-widget-key={DEMO_WIDGET_KEY}
        data-api-url={API_URL}
        data-locale={locale}
      />
    </main>
  );
}
