-- CreateTable
CREATE TABLE "DetectiveMiniGameProgress" (
    "id" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "gameType" TEXT NOT NULL,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "rewardText" TEXT,
    "alibiMemberId" TEXT,
    "scratched" BOOLEAN NOT NULL DEFAULT false,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DetectiveMiniGameProgress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DetectiveVibeProfile" (
    "id" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "santaAnswers" JSONB,
    "receiverGuesses" JSONB,
    "matchCount" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DetectiveVibeProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DetectiveSuspectMark" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "ownerMemberId" TEXT NOT NULL,
    "suspectMemberId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NEUTRAL',
    "note" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DetectiveSuspectMark_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DetectiveMiniGameProgress_assignmentId_gameType_key" ON "DetectiveMiniGameProgress"("assignmentId", "gameType");

-- CreateIndex
CREATE INDEX "DetectiveMiniGameProgress_assignmentId_idx" ON "DetectiveMiniGameProgress"("assignmentId");

-- CreateIndex
CREATE UNIQUE INDEX "DetectiveVibeProfile_assignmentId_key" ON "DetectiveVibeProfile"("assignmentId");

-- CreateIndex
CREATE UNIQUE INDEX "DetectiveSuspectMark_groupId_ownerMemberId_suspectMemberId_key" ON "DetectiveSuspectMark"("groupId", "ownerMemberId", "suspectMemberId");

-- CreateIndex
CREATE INDEX "DetectiveSuspectMark_groupId_ownerMemberId_idx" ON "DetectiveSuspectMark"("groupId", "ownerMemberId");

-- AddForeignKey
ALTER TABLE "DetectiveMiniGameProgress" ADD CONSTRAINT "DetectiveMiniGameProgress_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "Assignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DetectiveVibeProfile" ADD CONSTRAINT "DetectiveVibeProfile_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "Assignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DetectiveSuspectMark" ADD CONSTRAINT "DetectiveSuspectMark_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DetectiveSuspectMark" ADD CONSTRAINT "DetectiveSuspectMark_ownerMemberId_fkey" FOREIGN KEY ("ownerMemberId") REFERENCES "GroupMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DetectiveSuspectMark" ADD CONSTRAINT "DetectiveSuspectMark_suspectMemberId_fkey" FOREIGN KEY ("suspectMemberId") REFERENCES "GroupMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;
