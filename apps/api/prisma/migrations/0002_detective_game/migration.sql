-- AlterTable
ALTER TABLE "Group" ADD COLUMN "guessAttemptsLimit" INTEGER NOT NULL DEFAULT 3;

-- CreateTable
CREATE TABLE "DetectiveRound" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "orderIndex" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "clueType" TEXT NOT NULL DEFAULT 'SANTA_NOTE',
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DetectiveRound_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DetectiveClue" (
    "id" TEXT NOT NULL,
    "roundId" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DetectiveClue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SantaGuess" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "guesserMemberId" TEXT NOT NULL,
    "guessedMemberId" TEXT NOT NULL,
    "isCorrect" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SantaGuess_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DetectiveRound_groupId_orderIndex_idx" ON "DetectiveRound"("groupId", "orderIndex");

-- CreateIndex
CREATE UNIQUE INDEX "DetectiveClue_roundId_assignmentId_key" ON "DetectiveClue"("roundId", "assignmentId");

-- CreateIndex
CREATE INDEX "DetectiveClue_assignmentId_idx" ON "DetectiveClue"("assignmentId");

-- CreateIndex
CREATE UNIQUE INDEX "SantaGuess_groupId_guesserMemberId_guessedMemberId_key" ON "SantaGuess"("groupId", "guesserMemberId", "guessedMemberId");

-- CreateIndex
CREATE INDEX "SantaGuess_groupId_guesserMemberId_idx" ON "SantaGuess"("groupId", "guesserMemberId");

-- AddForeignKey
ALTER TABLE "DetectiveRound" ADD CONSTRAINT "DetectiveRound_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DetectiveClue" ADD CONSTRAINT "DetectiveClue_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "DetectiveRound"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DetectiveClue" ADD CONSTRAINT "DetectiveClue_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "Assignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SantaGuess" ADD CONSTRAINT "SantaGuess_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SantaGuess" ADD CONSTRAINT "SantaGuess_guesserMemberId_fkey" FOREIGN KEY ("guesserMemberId") REFERENCES "GroupMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SantaGuess" ADD CONSTRAINT "SantaGuess_guessedMemberId_fkey" FOREIGN KEY ("guessedMemberId") REFERENCES "GroupMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;
