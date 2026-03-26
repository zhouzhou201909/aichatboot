import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"

export async function POST(req: NextRequest) {
  try {
    const session = await auth()

    if (!session) {
      return NextResponse.json({ error: "未授权" }, { status: 401 })
    }

    const { message, chatId, attachments } = await req.json()

    if (!message) {
      return NextResponse.json({ error: "消息不能为空" }, { status: 400 })
    }

    let chat
    if (chatId) {
      chat = await prisma.chat.findUnique({
        where: { id: chatId, userId: session.user.id },
      })
    }

    if (!chat) {
      chat = await prisma.chat.create({
        data: {
          title: message.slice(0, 50) + (message.length > 50 ? "..." : ""),
          userId: session.user.id,
        },
      })
    }

    // 保存用户消息
    await prisma.message.create({
      data: {
        content: message,
        role: "USER",
        attachments: attachments ?? undefined,
        chatId: chat.id,
      },
    })

    return NextResponse.json({ chatId: chat.id })
  } catch (error) {
    console.error("聊天错误:", error)
    return NextResponse.json({ error: "服务器错误" }, { status: 500 })
  }
}
