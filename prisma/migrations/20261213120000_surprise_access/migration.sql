-- CreateTable
CREATE TABLE "SurpriseAccess" (
    "userId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL,
    "requests" INTEGER NOT NULL,
    "attempts" INTEGER NOT NULL,
    "codeHash" TEXT,
    "tokenHash" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SurpriseAccess_pkey" PRIMARY KEY ("userId")
);

-- AddForeignKey
ALTER TABLE "SurpriseAccess" ADD CONSTRAINT "SurpriseAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("clerkUserId") ON DELETE CASCADE ON UPDATE CASCADE;

