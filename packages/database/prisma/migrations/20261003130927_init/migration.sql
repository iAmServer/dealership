-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('SUPER_ADMIN', 'DEALERSHIP_ADMIN', 'SALES_MANAGER', 'SALES_AGENT', 'SERVICE_MANAGER', 'SERVICE_ADVISOR', 'FINANCE_USER');

-- CreateEnum
CREATE TYPE "DataSource" AS ENUM ('MOCK', 'KEYLOOP');

-- CreateEnum
CREATE TYPE "VehicleCondition" AS ENUM ('NEW', 'USED', 'CERTIFIED');

-- CreateEnum
CREATE TYPE "VehicleStatus" AS ENUM ('AVAILABLE', 'RESERVED', 'SOLD', 'IN_TRANSIT', 'UNAVAILABLE');

-- CreateEnum
CREATE TYPE "LeadStatus" AS ENUM ('NEW', 'CONTACTED', 'QUALIFIED', 'APPOINTMENT_SET', 'WON', 'LOST');

-- CreateEnum
CREATE TYPE "LeadSource" AS ENUM ('WEB_CHAT', 'SMS', 'VOICE', 'WEBSITE_FORM', 'PHONE', 'WALK_IN', 'REFERRAL', 'OTHER');

-- CreateEnum
CREATE TYPE "AppointmentType" AS ENUM ('SALES_VISIT', 'TEST_DRIVE', 'SERVICE');

-- CreateEnum
CREATE TYPE "AppointmentStatus" AS ENUM ('SCHEDULED', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "ServiceRequestStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'AWAITING_CUSTOMER', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "Channel" AS ENUM ('WEB_CHAT', 'SMS', 'VOICE');

-- CreateEnum
CREATE TYPE "ConversationStatus" AS ENUM ('ACTIVE', 'AWAITING_HUMAN', 'HUMAN_ACTIVE', 'CLOSED');

-- CreateEnum
CREATE TYPE "AgentType" AS ENUM ('ORCHESTRATOR', 'SALES', 'SERVICE', 'RECEPTION', 'FOLLOW_UP');

-- CreateEnum
CREATE TYPE "MessageRole" AS ENUM ('USER', 'ASSISTANT', 'SYSTEM', 'TOOL', 'HUMAN_AGENT');

-- CreateEnum
CREATE TYPE "KnowledgeSourceType" AS ENUM ('WEBSITE', 'PDF', 'DOCX', 'TEXT', 'FAQ', 'INTERNAL_DOCUMENT');

-- CreateEnum
CREATE TYPE "IngestionStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "AIRunStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "ToolCallStatus" AS ENUM ('SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "ActorType" AS ENUM ('USER', 'AI', 'SYSTEM');

-- CreateTable
CREATE TABLE "Dealership" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "timeZone" TEXT NOT NULL DEFAULT 'America/Moncton',
    "defaultLocale" TEXT NOT NULL DEFAULT 'en',
    "supportedLocales" TEXT[] DEFAULT ARRAY['en', 'fr-CA']::TEXT[],
    "phone" TEXT,
    "email" TEXT,
    "website" TEXT,
    "addressLine" TEXT,
    "city" TEXT,
    "province" TEXT,
    "postalCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Dealership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "dealershipId" TEXT,
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'en',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Customer" (
    "dealershipId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "preferredLocale" TEXT NOT NULL DEFAULT 'en',
    "source" "DataSource" NOT NULL DEFAULT 'MOCK',
    "externalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Vehicle" (
    "dealershipId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "vin" TEXT NOT NULL,
    "stockNumber" TEXT,
    "year" INTEGER NOT NULL,
    "make" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "trim" TEXT,
    "bodyStyle" TEXT,
    "exteriorColor" TEXT,
    "interiorColor" TEXT,
    "mileage" INTEGER,
    "condition" "VehicleCondition" NOT NULL,
    "price" DECIMAL(12,2),
    "msrp" DECIMAL(12,2),
    "status" "VehicleStatus" NOT NULL DEFAULT 'AVAILABLE',
    "features" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "images" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "source" "DataSource" NOT NULL DEFAULT 'MOCK',
    "externalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Vehicle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerVehicle" (
    "dealershipId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "vin" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "make" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "trim" TEXT,
    "mileage" INTEGER,
    "source" "DataSource" NOT NULL DEFAULT 'MOCK',
    "externalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerVehicle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Lead" (
    "dealershipId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "vehicleId" TEXT,
    "assignedUserId" TEXT,
    "status" "LeadStatus" NOT NULL DEFAULT 'NEW',
    "source" "LeadSource" NOT NULL,
    "notes" TEXT,
    "dataSource" "DataSource" NOT NULL DEFAULT 'MOCK',
    "externalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Lead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Appointment" (
    "dealershipId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "type" "AppointmentType" NOT NULL,
    "status" "AppointmentStatus" NOT NULL DEFAULT 'SCHEDULED',
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "vehicleId" TEXT,
    "customerVehicleId" TEXT,
    "leadId" TEXT,
    "serviceRequestId" TEXT,
    "assignedUserId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Appointment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceRequest" (
    "dealershipId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "customerVehicleId" TEXT,
    "conversationId" TEXT,
    "status" "ServiceRequestStatus" NOT NULL DEFAULT 'OPEN',
    "category" TEXT,
    "description" TEXT NOT NULL,
    "symptoms" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceRecord" (
    "dealershipId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "customerVehicleId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "serviceDate" TIMESTAMP(3) NOT NULL,
    "mileage" INTEGER,
    "description" TEXT NOT NULL,
    "workPerformed" TEXT,
    "totalCost" DECIMAL(12,2),
    "source" "DataSource" NOT NULL DEFAULT 'MOCK',
    "externalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Conversation" (
    "dealershipId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "customerId" TEXT,
    "channel" "Channel" NOT NULL,
    "status" "ConversationStatus" NOT NULL DEFAULT 'ACTIVE',
    "locale" TEXT NOT NULL DEFAULT 'en',
    "activeAgent" "AgentType",
    "assignedUserId" TEXT,
    "handoffReason" TEXT,
    "handoffSummary" JSONB,
    "lastMessageAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Conversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Message" (
    "dealershipId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "role" "MessageRole" NOT NULL,
    "content" TEXT NOT NULL,
    "toolCalls" JSONB,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KnowledgeSource" (
    "dealershipId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "type" "KnowledgeSourceType" NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT,
    "config" JSONB,
    "status" "IngestionStatus" NOT NULL DEFAULT 'PENDING',
    "lastIndexedAt" TIMESTAMP(3),
    "errorMessage" TEXT,
    "documentCount" INTEGER NOT NULL DEFAULT 0,
    "chunkCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KnowledgeSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Document" (
    "dealershipId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "knowledgeSourceId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "url" TEXT,
    "language" TEXT,
    "translationOfId" TEXT,
    "contentHash" TEXT,
    "status" "IngestionStatus" NOT NULL DEFAULT 'PENDING',
    "errorMessage" TEXT,
    "chunkCount" INTEGER NOT NULL DEFAULT 0,
    "lastIndexedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentChunk" (
    "dealershipId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "chunkIndex" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "tokenCount" INTEGER,
    "vectorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocumentChunk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AIRun" (
    "dealershipId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "conversationId" TEXT,
    "agent" "AgentType" NOT NULL,
    "model" TEXT NOT NULL,
    "status" "AIRunStatus" NOT NULL DEFAULT 'RUNNING',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "promptTokens" INTEGER,
    "completionTokens" INTEGER,
    "totalTokens" INTEGER,
    "latencyMs" INTEGER,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AIRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentEvent" (
    "dealershipId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "aiRunId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ToolCall" (
    "dealershipId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "aiRunId" TEXT NOT NULL,
    "tool" TEXT NOT NULL,
    "arguments" JSONB NOT NULL,
    "result" JSONB,
    "status" "ToolCallStatus" NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ToolCall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "dealershipId" TEXT,
    "id" TEXT NOT NULL,
    "actorType" "ActorType" NOT NULL,
    "actorUserId" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT,
    "entityId" TEXT,
    "changes" JSONB,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Dealership_slug_key" ON "Dealership"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "User_dealershipId_role_idx" ON "User"("dealershipId", "role");

-- CreateIndex
CREATE UNIQUE INDEX "User_dealershipId_id_key" ON "User"("dealershipId", "id");

-- CreateIndex
CREATE INDEX "Customer_dealershipId_phone_idx" ON "Customer"("dealershipId", "phone");

-- CreateIndex
CREATE INDEX "Customer_dealershipId_lastName_idx" ON "Customer"("dealershipId", "lastName");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_dealershipId_id_key" ON "Customer"("dealershipId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_dealershipId_email_key" ON "Customer"("dealershipId", "email");

-- CreateIndex
CREATE INDEX "Vehicle_dealershipId_status_idx" ON "Vehicle"("dealershipId", "status");

-- CreateIndex
CREATE INDEX "Vehicle_dealershipId_make_model_idx" ON "Vehicle"("dealershipId", "make", "model");

-- CreateIndex
CREATE INDEX "Vehicle_dealershipId_price_idx" ON "Vehicle"("dealershipId", "price");

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_dealershipId_id_key" ON "Vehicle"("dealershipId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_dealershipId_vin_key" ON "Vehicle"("dealershipId", "vin");

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_dealershipId_stockNumber_key" ON "Vehicle"("dealershipId", "stockNumber");

-- CreateIndex
CREATE INDEX "CustomerVehicle_dealershipId_customerId_idx" ON "CustomerVehicle"("dealershipId", "customerId");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerVehicle_dealershipId_id_key" ON "CustomerVehicle"("dealershipId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerVehicle_dealershipId_vin_key" ON "CustomerVehicle"("dealershipId", "vin");

-- CreateIndex
CREATE INDEX "Lead_dealershipId_status_idx" ON "Lead"("dealershipId", "status");

-- CreateIndex
CREATE INDEX "Lead_dealershipId_assignedUserId_idx" ON "Lead"("dealershipId", "assignedUserId");

-- CreateIndex
CREATE INDEX "Lead_dealershipId_customerId_idx" ON "Lead"("dealershipId", "customerId");

-- CreateIndex
CREATE UNIQUE INDEX "Lead_dealershipId_id_key" ON "Lead"("dealershipId", "id");

-- CreateIndex
CREATE INDEX "Appointment_dealershipId_startsAt_idx" ON "Appointment"("dealershipId", "startsAt");

-- CreateIndex
CREATE INDEX "Appointment_dealershipId_type_startsAt_idx" ON "Appointment"("dealershipId", "type", "startsAt");

-- CreateIndex
CREATE INDEX "Appointment_dealershipId_customerId_idx" ON "Appointment"("dealershipId", "customerId");

-- CreateIndex
CREATE UNIQUE INDEX "Appointment_dealershipId_id_key" ON "Appointment"("dealershipId", "id");

-- CreateIndex
CREATE INDEX "ServiceRequest_dealershipId_status_idx" ON "ServiceRequest"("dealershipId", "status");

-- CreateIndex
CREATE INDEX "ServiceRequest_dealershipId_customerId_idx" ON "ServiceRequest"("dealershipId", "customerId");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceRequest_dealershipId_id_key" ON "ServiceRequest"("dealershipId", "id");

-- CreateIndex
CREATE INDEX "ServiceRecord_dealershipId_customerVehicleId_serviceDate_idx" ON "ServiceRecord"("dealershipId", "customerVehicleId", "serviceDate");

-- CreateIndex
CREATE INDEX "ServiceRecord_dealershipId_customerId_idx" ON "ServiceRecord"("dealershipId", "customerId");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceRecord_dealershipId_id_key" ON "ServiceRecord"("dealershipId", "id");

-- CreateIndex
CREATE INDEX "Conversation_dealershipId_status_lastMessageAt_idx" ON "Conversation"("dealershipId", "status", "lastMessageAt");

-- CreateIndex
CREATE INDEX "Conversation_dealershipId_customerId_idx" ON "Conversation"("dealershipId", "customerId");

-- CreateIndex
CREATE UNIQUE INDEX "Conversation_dealershipId_id_key" ON "Conversation"("dealershipId", "id");

-- CreateIndex
CREATE INDEX "Message_dealershipId_conversationId_createdAt_idx" ON "Message"("dealershipId", "conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "KnowledgeSource_dealershipId_status_idx" ON "KnowledgeSource"("dealershipId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeSource_dealershipId_id_key" ON "KnowledgeSource"("dealershipId", "id");

-- CreateIndex
CREATE INDEX "Document_dealershipId_knowledgeSourceId_idx" ON "Document"("dealershipId", "knowledgeSourceId");

-- CreateIndex
CREATE UNIQUE INDEX "Document_dealershipId_id_key" ON "Document"("dealershipId", "id");

-- CreateIndex
CREATE INDEX "DocumentChunk_dealershipId_documentId_idx" ON "DocumentChunk"("dealershipId", "documentId");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentChunk_documentId_chunkIndex_key" ON "DocumentChunk"("documentId", "chunkIndex");

-- CreateIndex
CREATE INDEX "AIRun_dealershipId_startedAt_idx" ON "AIRun"("dealershipId", "startedAt");

-- CreateIndex
CREATE INDEX "AIRun_dealershipId_conversationId_idx" ON "AIRun"("dealershipId", "conversationId");

-- CreateIndex
CREATE UNIQUE INDEX "AIRun_dealershipId_id_key" ON "AIRun"("dealershipId", "id");

-- CreateIndex
CREATE INDEX "AgentEvent_dealershipId_aiRunId_createdAt_idx" ON "AgentEvent"("dealershipId", "aiRunId", "createdAt");

-- CreateIndex
CREATE INDEX "ToolCall_dealershipId_aiRunId_idx" ON "ToolCall"("dealershipId", "aiRunId");

-- CreateIndex
CREATE INDEX "ToolCall_dealershipId_tool_createdAt_idx" ON "ToolCall"("dealershipId", "tool", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_dealershipId_createdAt_idx" ON "AuditLog"("dealershipId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_dealershipId_entityType_entityId_idx" ON "AuditLog"("dealershipId", "entityType", "entityId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerVehicle" ADD CONSTRAINT "CustomerVehicle_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerVehicle" ADD CONSTRAINT "CustomerVehicle_dealershipId_customerId_fkey" FOREIGN KEY ("dealershipId", "customerId") REFERENCES "Customer"("dealershipId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_dealershipId_customerId_fkey" FOREIGN KEY ("dealershipId", "customerId") REFERENCES "Customer"("dealershipId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_dealershipId_vehicleId_fkey" FOREIGN KEY ("dealershipId", "vehicleId") REFERENCES "Vehicle"("dealershipId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_dealershipId_assignedUserId_fkey" FOREIGN KEY ("dealershipId", "assignedUserId") REFERENCES "User"("dealershipId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_dealershipId_customerId_fkey" FOREIGN KEY ("dealershipId", "customerId") REFERENCES "Customer"("dealershipId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_dealershipId_vehicleId_fkey" FOREIGN KEY ("dealershipId", "vehicleId") REFERENCES "Vehicle"("dealershipId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_dealershipId_customerVehicleId_fkey" FOREIGN KEY ("dealershipId", "customerVehicleId") REFERENCES "CustomerVehicle"("dealershipId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_dealershipId_leadId_fkey" FOREIGN KEY ("dealershipId", "leadId") REFERENCES "Lead"("dealershipId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_dealershipId_serviceRequestId_fkey" FOREIGN KEY ("dealershipId", "serviceRequestId") REFERENCES "ServiceRequest"("dealershipId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_dealershipId_assignedUserId_fkey" FOREIGN KEY ("dealershipId", "assignedUserId") REFERENCES "User"("dealershipId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceRequest" ADD CONSTRAINT "ServiceRequest_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceRequest" ADD CONSTRAINT "ServiceRequest_dealershipId_customerId_fkey" FOREIGN KEY ("dealershipId", "customerId") REFERENCES "Customer"("dealershipId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceRequest" ADD CONSTRAINT "ServiceRequest_dealershipId_customerVehicleId_fkey" FOREIGN KEY ("dealershipId", "customerVehicleId") REFERENCES "CustomerVehicle"("dealershipId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceRequest" ADD CONSTRAINT "ServiceRequest_dealershipId_conversationId_fkey" FOREIGN KEY ("dealershipId", "conversationId") REFERENCES "Conversation"("dealershipId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceRecord" ADD CONSTRAINT "ServiceRecord_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceRecord" ADD CONSTRAINT "ServiceRecord_dealershipId_customerVehicleId_fkey" FOREIGN KEY ("dealershipId", "customerVehicleId") REFERENCES "CustomerVehicle"("dealershipId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceRecord" ADD CONSTRAINT "ServiceRecord_dealershipId_customerId_fkey" FOREIGN KEY ("dealershipId", "customerId") REFERENCES "Customer"("dealershipId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_dealershipId_customerId_fkey" FOREIGN KEY ("dealershipId", "customerId") REFERENCES "Customer"("dealershipId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_dealershipId_assignedUserId_fkey" FOREIGN KEY ("dealershipId", "assignedUserId") REFERENCES "User"("dealershipId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_dealershipId_conversationId_fkey" FOREIGN KEY ("dealershipId", "conversationId") REFERENCES "Conversation"("dealershipId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KnowledgeSource" ADD CONSTRAINT "KnowledgeSource_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_dealershipId_knowledgeSourceId_fkey" FOREIGN KEY ("dealershipId", "knowledgeSourceId") REFERENCES "KnowledgeSource"("dealershipId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_dealershipId_translationOfId_fkey" FOREIGN KEY ("dealershipId", "translationOfId") REFERENCES "Document"("dealershipId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentChunk" ADD CONSTRAINT "DocumentChunk_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentChunk" ADD CONSTRAINT "DocumentChunk_dealershipId_documentId_fkey" FOREIGN KEY ("dealershipId", "documentId") REFERENCES "Document"("dealershipId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AIRun" ADD CONSTRAINT "AIRun_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AIRun" ADD CONSTRAINT "AIRun_dealershipId_conversationId_fkey" FOREIGN KEY ("dealershipId", "conversationId") REFERENCES "Conversation"("dealershipId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentEvent" ADD CONSTRAINT "AgentEvent_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentEvent" ADD CONSTRAINT "AgentEvent_dealershipId_aiRunId_fkey" FOREIGN KEY ("dealershipId", "aiRunId") REFERENCES "AIRun"("dealershipId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ToolCall" ADD CONSTRAINT "ToolCall_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ToolCall" ADD CONSTRAINT "ToolCall_dealershipId_aiRunId_fkey" FOREIGN KEY ("dealershipId", "aiRunId") REFERENCES "AIRun"("dealershipId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
