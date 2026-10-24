-- CreateEnum
CREATE TYPE "LearningSourceType" AS ENUM ('HUMAN', 'CRM', 'TOOL', 'EVALUATION', 'SYSTEM');

-- CreateEnum
CREATE TYPE "LearningCategory" AS ENUM ('KNOWLEDGE_RETRIEVAL', 'GROUNDING', 'TOOL_SELECTION', 'TOOL_EXECUTION', 'SALES_CONVERSATION', 'LEAD_QUALIFICATION', 'BOOKING_FOLLOW_UP', 'HUMAN_HANDOFF');

-- CreateEnum
CREATE TYPE "LearningSeverity" AS ENUM ('NORMAL', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "LearningSignalStatus" AS ENUM ('OBSERVED', 'CONFIRMED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "FeedbackRating" AS ENUM ('HELPFUL', 'NOT_HELPFUL');

-- CreateEnum
CREATE TYPE "OutcomeType" AS ENUM ('LEAD_CREATED', 'LEAD_QUALIFIED', 'APPOINTMENT_SET', 'LEAD_WON', 'LEAD_LOST', 'APPOINTMENT_COMPLETED', 'APPOINTMENT_NO_SHOW', 'APPOINTMENT_CANCELLED');

-- CreateEnum
CREATE TYPE "OutcomeLink" AS ENUM ('TOOL_CALL', 'CUSTOMER');

-- AlterTable
ALTER TABLE "Message" ADD COLUMN     "aIRunId" TEXT,
ADD COLUMN     "aiRunId" TEXT;

-- AlterTable
ALTER TABLE "ToolCall" ADD COLUMN     "trace" JSONB;

-- CreateTable
CREATE TABLE "MessageFeedback" (
    "dealershipId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "rating" "FeedbackRating" NOT NULL,
    "reasons" "LearningCategory"[] DEFAULT ARRAY[]::"LearningCategory"[],
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MessageFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConversationOutcome" (
    "dealershipId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "type" "OutcomeType" NOT NULL,
    "linkedBy" "OutcomeLink" NOT NULL,
    "leadId" TEXT,
    "appointmentId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConversationOutcome_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningSignal" (
    "dealershipId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "sourceType" "LearningSourceType" NOT NULL,
    "category" "LearningCategory" NOT NULL,
    "signalType" TEXT NOT NULL,
    "severity" "LearningSeverity" NOT NULL DEFAULT 'NORMAL',
    "status" "LearningSignalStatus" NOT NULL DEFAULT 'OBSERVED',
    "evidence" JSONB NOT NULL,
    "conversationId" TEXT,
    "aiRunId" TEXT,
    "messageId" TEXT,
    "toolCallId" TEXT,
    "feedbackId" TEXT,
    "outcomeId" TEXT,
    "observedAt" TIMESTAMP(3) NOT NULL,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LearningSignal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MessageFeedback_dealershipId_updatedAt_idx" ON "MessageFeedback"("dealershipId", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "MessageFeedback_dealershipId_id_key" ON "MessageFeedback"("dealershipId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MessageFeedback_dealershipId_messageId_userId_key" ON "MessageFeedback"("dealershipId", "messageId", "userId");

-- CreateIndex
CREATE INDEX "ConversationOutcome_dealershipId_conversationId_idx" ON "ConversationOutcome"("dealershipId", "conversationId");

-- CreateIndex
CREATE INDEX "ConversationOutcome_dealershipId_type_occurredAt_idx" ON "ConversationOutcome"("dealershipId", "type", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "ConversationOutcome_dealershipId_id_key" ON "ConversationOutcome"("dealershipId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ConversationOutcome_dealershipId_sourceKey_key" ON "ConversationOutcome"("dealershipId", "sourceKey");

-- CreateIndex
CREATE INDEX "LearningSignal_dealershipId_category_signalType_observedAt_idx" ON "LearningSignal"("dealershipId", "category", "signalType", "observedAt");

-- CreateIndex
CREATE INDEX "LearningSignal_dealershipId_status_observedAt_idx" ON "LearningSignal"("dealershipId", "status", "observedAt");

-- CreateIndex
CREATE INDEX "LearningSignal_dealershipId_conversationId_idx" ON "LearningSignal"("dealershipId", "conversationId");

-- CreateIndex
CREATE UNIQUE INDEX "LearningSignal_dealershipId_id_key" ON "LearningSignal"("dealershipId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "LearningSignal_dealershipId_idempotencyKey_key" ON "LearningSignal"("dealershipId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "Message_dealershipId_aiRunId_idx" ON "Message"("dealershipId", "aiRunId");

-- CreateIndex
CREATE UNIQUE INDEX "Message_dealershipId_id_key" ON "Message"("dealershipId", "id");

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_aIRunId_fkey" FOREIGN KEY ("aIRunId") REFERENCES "AIRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MessageFeedback" ADD CONSTRAINT "MessageFeedback_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MessageFeedback" ADD CONSTRAINT "MessageFeedback_dealershipId_messageId_fkey" FOREIGN KEY ("dealershipId", "messageId") REFERENCES "Message"("dealershipId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MessageFeedback" ADD CONSTRAINT "MessageFeedback_dealershipId_userId_fkey" FOREIGN KEY ("dealershipId", "userId") REFERENCES "User"("dealershipId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConversationOutcome" ADD CONSTRAINT "ConversationOutcome_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConversationOutcome" ADD CONSTRAINT "ConversationOutcome_dealershipId_conversationId_fkey" FOREIGN KEY ("dealershipId", "conversationId") REFERENCES "Conversation"("dealershipId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningSignal" ADD CONSTRAINT "LearningSignal_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningSignal" ADD CONSTRAINT "LearningSignal_dealershipId_conversationId_fkey" FOREIGN KEY ("dealershipId", "conversationId") REFERENCES "Conversation"("dealershipId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningSignal" ADD CONSTRAINT "LearningSignal_dealershipId_aiRunId_fkey" FOREIGN KEY ("dealershipId", "aiRunId") REFERENCES "AIRun"("dealershipId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningSignal" ADD CONSTRAINT "LearningSignal_dealershipId_messageId_fkey" FOREIGN KEY ("dealershipId", "messageId") REFERENCES "Message"("dealershipId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningSignal" ADD CONSTRAINT "LearningSignal_dealershipId_feedbackId_fkey" FOREIGN KEY ("dealershipId", "feedbackId") REFERENCES "MessageFeedback"("dealershipId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningSignal" ADD CONSTRAINT "LearningSignal_dealershipId_outcomeId_fkey" FOREIGN KEY ("dealershipId", "outcomeId") REFERENCES "ConversationOutcome"("dealershipId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningSignal" ADD CONSTRAINT "LearningSignal_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
