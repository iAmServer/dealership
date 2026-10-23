-- The assistant's provider (Groq) and models are set by the platform's environment (ADR-0010):
-- dealerships no longer choose models or store their own AI keys.

-- DropTable
DROP TABLE "AISettings";

-- DropTable
DROP TABLE "DealershipAIKey";

-- DropEnum
DROP TYPE "AIKeyStatus";
