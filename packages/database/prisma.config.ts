import { config } from 'dotenv';
import { defineConfig } from 'prisma/config';

// Prisma 7 no longer loads .env itself. The repo keeps a single .env at the root.
config({ path: '../../.env', quiet: true });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'tsx seed/seed.ts' },
  // Not needed for `prisma generate`, so builds work without a database.
  datasource: { url: process.env.DATABASE_URL },
});
