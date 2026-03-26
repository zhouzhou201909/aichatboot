import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ chatId: string }> }
) {
  try {
    const session = await auth()

    if (!session) {
      return NextResponse.json({ error: "未授权" }, { status: 401 })
    }

    const { chatId } = await params

    const messages = await prisma.message.findMany({
      where: {
        chatId,
        chat: {
          userId: session.user.id,
        },
      },
      orderBy: {
        createdAt: "asc",
      },
    })

    return NextResponse.json(messages)
  } catch (error) {
    console.error("获取消息错误:", error)
    return NextResponse.json({ error: "服务器错误" }, { status: 500 })
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ chatId: string }> }
) {
  try {
    const session = await auth()

    if (!session) {
      return NextResponse.json({ error: "未授权" }, { status: 401 })
    }

    const { chatId } = await params
    const { content, role, attachments } = await req.json()

    if (!content) {
      return NextResponse.json({ error: "消息内容不能为空" }, { status: 400 })
    }

    // 默认为 ASSISTANT 角色，可以传入 USER 保存用户消息
    const messageRole = role || "ASSISTANT"

    await prisma.message.create({
      data: {
        content,
        role: messageRole,
        attachments: attachments ?? undefined,
        chatId,
      },
    })

    return NextResponse.json({ message: "保存成功" })
  } catch (error) {
    console.error("保存消息错误:", error)
    return NextResponse.json({ error: "服务器错误" }, { status: 500 })
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ chatId: string }> }
) {
  try {
    const session = await auth()

    if (!session) {
      return NextResponse.json({ error: "未授权" }, { status: 401 })
    }

    const { chatId } = await params

    await prisma.chat.delete({
      where: {
        id: chatId,
        userId: session.user.id,
      },
    })

    return NextResponse.json({ message: "删除成功" })
  } catch (error) {
    console.error("删除聊天错误:", error)
    return NextResponse.json({ error: "服务器错误" }, { status: 500 })
  }
}
