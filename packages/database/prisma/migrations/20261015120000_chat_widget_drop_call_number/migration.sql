-- The widget's Call button now starts a voice call with the assistant in the browser
-- (ADR-0009), not a phone call: the number to dial is no longer used.
ALTER TABLE "ChatWidget" DROP COLUMN "callNumber";
