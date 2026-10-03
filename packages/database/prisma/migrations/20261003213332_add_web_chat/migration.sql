-- CreateTable
CREATE TABLE "ChatWidget" (
    "dealershipId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "allowedOrigins" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChatWidget_pkey" PRIMARY KEY ("dealershipId")
);

-- CreateTable
CREATE TABLE "ChatSession" (
    "dealershipId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "ipAddress" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ChatWidget_key_key" ON "ChatWidget"("key");

-- CreateIndex
CREATE UNIQUE INDEX "ChatSession_conversationId_key" ON "ChatSession"("conversationId");

-- CreateIndex
CREATE UNIQUE INDEX "ChatSession_tokenHash_key" ON "ChatSession"("tokenHash");

-- CreateIndex
CREATE INDEX "ChatSession_dealershipId_expiresAt_idx" ON "ChatSession"("dealershipId", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "ChatSession_dealershipId_conversationId_key" ON "ChatSession"("dealershipId", "conversationId");

-- AddForeignKey
ALTER TABLE "ChatWidget" ADD CONSTRAINT "ChatWidget_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatSession" ADD CONSTRAINT "ChatSession_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatSession" ADD CONSTRAINT "ChatSession_dealershipId_conversationId_fkey" FOREIGN KEY ("dealershipId", "conversationId") REFERENCES "Conversation"("dealershipId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

