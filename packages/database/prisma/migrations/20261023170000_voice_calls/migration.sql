-- Browser voice calls over LiveKit (Stage 12.2, ADR-0011).
-- CreateEnum
CREATE TYPE "VoiceCallStatus" AS ENUM ('ACTIVE', 'ENDED');

-- CreateTable
CREATE TABLE "VoiceCall" (
    "dealershipId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "chatSessionId" TEXT NOT NULL,
    "roomName" TEXT NOT NULL,
    "status" "VoiceCallStatus" NOT NULL DEFAULT 'ACTIVE',
    "endReason" TEXT,
    "toolContext" JSONB NOT NULL DEFAULT '{}',
    "aiRunId" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "VoiceCall_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VoiceCall_roomName_key" ON "VoiceCall"("roomName");

-- CreateIndex
CREATE INDEX "VoiceCall_dealershipId_conversationId_idx" ON "VoiceCall"("dealershipId", "conversationId");

-- CreateIndex
CREATE INDEX "VoiceCall_chatSessionId_status_idx" ON "VoiceCall"("chatSessionId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "VoiceCall_dealershipId_id_key" ON "VoiceCall"("dealershipId", "id");

-- AddForeignKey
ALTER TABLE "VoiceCall" ADD CONSTRAINT "VoiceCall_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VoiceCall" ADD CONSTRAINT "VoiceCall_dealershipId_conversationId_fkey" FOREIGN KEY ("dealershipId", "conversationId") REFERENCES "Conversation"("dealershipId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

