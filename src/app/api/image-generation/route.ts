import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import {
  DAILY_IMAGE_GENERATION_LIMIT,
  IMAGE_GENERATION_API_URL,
  IMAGE_GENERATION_MODEL,
  IMAGE_GENERATION_SIZE,
  getShanghaiDateKey,
} from "@/lib/image-generation"

type ImageGenerationApiResponse = {
  data?: Array<{
    url?: string
    b64_json?: string
  }>
}

class DailyLimitError extends Error {
  constructor() {
    super("TODAY_LIMIT_REACHED")
  }
}

const getUsageSummary = async (userId: string) => {
  const usageDate = getShanghaiDateKey()
  const usage = await prisma.dailyImageGenerationUsage.findUnique({
    where: {
      userId_usageDate: {
        userId,
        usageDate,
      },
    },
  })

  const usedToday = usage?.count ?? 0

  return {
    usageDate,
    limit: DAILY_IMAGE_GENERATION_LIMIT,
    usedToday,
    remaining: Math.max(0, DAILY_IMAGE_GENERATION_LIMIT - usedToday),
  }
}

const reserveUsage = async (userId: string, usageDate: string) =>
  prisma.$transaction(async (tx) => {
    const usage = await tx.dailyImageGenerationUsage.findUnique({
      where: {
        userId_usageDate: {
          userId,
          usageDate,
        },
      },
    })

    if (usage && usage.count >= DAILY_IMAGE_GENERATION_LIMIT) {
      throw new DailyLimitError()
    }

    const nextUsage = usage
      ? await tx.dailyImageGenerationUsage.update({
          where: {
            userId_usageDate: {
              userId,
              usageDate,
            },
          },
          data: {
            count: {
              increment: 1,
            },
          },
        })
      : await tx.dailyImageGenerationUsage.create({
          data: {
            userId,
            usageDate,
            count: 1,
          },
        })

    return nextUsage.count
  })

const releaseUsage = async (userId: string, usageDate: string) => {
  await prisma.dailyImageGenerationUsage.updateMany({
    where: {
      userId,
      usageDate,
      count: {
        gt: 0,
      },
    },
    data: {
      count: {
        decrement: 1,
      },
    },
  })
}

const resolveImageUrl = (payload: ImageGenerationApiResponse) => {
  const firstImage = payload.data?.find((item) => typeof item.url === "string" || typeof item.b64_json === "string")

  if (!firstImage) {
    return null
  }

  if (typeof firstImage.url === "string" && firstImage.url) {
    return firstImage.url
  }

  if (typeof firstImage.b64_json === "string" && firstImage.b64_json) {
    return `data:image/png;base64,${firstImage.b64_json}`
  }

  return null
}

const ensureChat = async (userId: string, prompt: string, chatId?: string | null) => {
  if (chatId) {
    const existingChat = await prisma.chat.findFirst({
      where: {
        id: chatId,
        userId,
      },
    })

    if (existingChat) {
      return existingChat
    }
  }

  return prisma.chat.create({
    data: {
      title: prompt.slice(0, 50) + (prompt.length > 50 ? "..." : ""),
      userId,
    },
  })
}

export async function GET() {
  try {
    const session = await auth()

    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const summary = await getUsageSummary(session.user.id)
    return NextResponse.json(summary)
  } catch (error) {
    console.error("Failed to load image generation quota:", error)
    return NextResponse.json({ error: "Failed to load image generation quota" }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  let sessionUserId = ""
  let usageDate = ""
  let shouldReleaseUsage = false

  try {
    const session = await auth()

    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    sessionUserId = session.user.id

    const payload = (await req.json()) as {
      prompt?: string
      chatId?: string | null
    }

    const prompt = payload.prompt?.trim() || ""
    const requestedChatId = payload.chatId || null

    if (!prompt) {
      return NextResponse.json({ error: "Prompt is required" }, { status: 400 })
    }

    const apiKey = process.env.ZHIPU_API_KEY
    if (!apiKey) {
      return NextResponse.json({ error: "ZHIPU_API_KEY is not configured" }, { status: 500 })
    }

    usageDate = getShanghaiDateKey()
    const usedToday = await reserveUsage(sessionUserId, usageDate)
    shouldReleaseUsage = true

    const response = await fetch(IMAGE_GENERATION_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json; charset=utf-8",
      },
      body: JSON.stringify({
        model: IMAGE_GENERATION_MODEL,
        prompt,
        size: IMAGE_GENERATION_SIZE,
        user_id: sessionUserId,
      }),
    })

    if (!response.ok) {
      const errorText = await response.text()
      throw new Error(errorText || "Image generation request failed")
    }

    const result = (await response.json()) as ImageGenerationApiResponse
    const imageUrl = resolveImageUrl(result)

    if (!imageUrl) {
      throw new Error("Image generation response did not include an image URL")
    }

    const chat = await ensureChat(sessionUserId, prompt, requestedChatId)

    await prisma.message.create({
      data: {
        content: prompt,
        role: "USER",
        chatId: chat.id,
      },
    })

    const assistantContent = "已根据你的描述生成图片。"
    const imageAttachment = {
      id: `generated-${Date.now()}`,
      name: "generated-image.png",
      kind: "image",
      mimeType: "image/png",
      previewUrl: imageUrl,
    }

    await prisma.message.create({
      data: {
        content: assistantContent,
        role: "ASSISTANT",
        attachments: [imageAttachment],
        chatId: chat.id,
      },
    })

    shouldReleaseUsage = false

    return NextResponse.json({
      chatId: chat.id,
      imageUrl,
      assistantContent,
      limit: DAILY_IMAGE_GENERATION_LIMIT,
      usedToday,
      remaining: Math.max(0, DAILY_IMAGE_GENERATION_LIMIT - usedToday),
    })
  } catch (error) {
    if (shouldReleaseUsage && sessionUserId && usageDate) {
      await releaseUsage(sessionUserId, usageDate)
    }

    if (error instanceof DailyLimitError) {
      return NextResponse.json(
        {
          error: "今日生图次数已用完，请明天再试",
          limit: DAILY_IMAGE_GENERATION_LIMIT,
          remaining: 0,
        },
        { status: 429 }
      )
    }

    console.error("Failed to generate image:", error)
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Failed to generate image",
      },
      { status: 500 }
    )
  }
}
