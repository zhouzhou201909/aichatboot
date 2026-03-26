import { NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { getShanghaiDateKey } from "@/lib/image-generation"
import { DAILY_WEB_SEARCH_LIMIT, DEFAULT_WEB_SEARCH_ENGINE } from "@/lib/web-search"

export async function GET() {
  try {
    const session = await auth()

    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const usageDate = getShanghaiDateKey()
    const usage = await prisma.dailyWebSearchUsage.findUnique({
      where: {
        userId_usageDate: {
          userId: session.user.id,
          usageDate,
        },
      },
    })

    const usedToday = usage?.count ?? 0

    return NextResponse.json({
      usageDate,
      engine: DEFAULT_WEB_SEARCH_ENGINE,
      limit: DAILY_WEB_SEARCH_LIMIT,
      usedToday,
      remaining: Math.max(0, DAILY_WEB_SEARCH_LIMIT - usedToday),
    })
  } catch (error) {
    console.error("Failed to load web search quota:", error)
    return NextResponse.json({ error: "Failed to load web search quota" }, { status: 500 })
  }
}
