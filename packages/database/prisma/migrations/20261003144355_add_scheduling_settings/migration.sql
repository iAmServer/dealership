-- CreateEnum
CREATE TYPE "Department" AS ENUM ('SALES', 'SERVICE');

-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN     "cancellationReason" TEXT;

-- CreateTable
CREATE TABLE "DepartmentHours" (
    "dealershipId" TEXT NOT NULL,
    "department" "Department" NOT NULL,
    "weekday" INTEGER NOT NULL,
    "opensAtMinute" INTEGER NOT NULL,
    "closesAtMinute" INTEGER NOT NULL,

    CONSTRAINT "DepartmentHours_pkey" PRIMARY KEY ("dealershipId","department","weekday")
);

-- CreateTable
CREATE TABLE "AppointmentTypeSettings" (
    "dealershipId" TEXT NOT NULL,
    "type" "AppointmentType" NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "capacity" INTEGER NOT NULL,
    "stepMinutes" INTEGER NOT NULL,

    CONSTRAINT "AppointmentTypeSettings_pkey" PRIMARY KEY ("dealershipId","type")
);

-- AddForeignKey
ALTER TABLE "DepartmentHours" ADD CONSTRAINT "DepartmentHours_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppointmentTypeSettings" ADD CONSTRAINT "AppointmentTypeSettings_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE CASCADE ON UPDATE CASCADE;
