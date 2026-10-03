import { Suspense, type ReactNode } from 'react';
import { AuthGate } from '@/components/shell/AuthGate';
import { Sidebar } from '@/components/shell/Sidebar';
import { TopBar } from '@/components/shell/TopBar';
import styles from '@/components/shell/shell.module.scss';

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGate>
      <div className={styles.layout}>
        <TopBar />
        <Sidebar />
        <main className={styles.main}>
          {/* List pages keep their filters in the URL (useSearchParams). */}
          <Suspense>{children}</Suspense>
        </main>
      </div>
    </AuthGate>
  );
}
