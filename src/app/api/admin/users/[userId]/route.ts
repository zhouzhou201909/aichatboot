import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  try {
    const session = await auth()

    if (!session || session.user.role !== "ADMIN") {
      return NextResponse.json({ error: "无权限" }, { status: 403 })
    }

    const { userId } = await params
    const { action } = await req.json()

    if (action === "delete") {
      // 删除用户
      await prisma.user.delete({
        where: { id: userId },
      })
      return NextResponse.json({ message: "用户已删除" })
    }

    if (action === "toggleRole") {
      const user = await prisma.user.findUnique({
        where: { id: userId },
      })

      if (!user) {
        return NextResponse.json({ error: "用户不存在" }, { status: 404 })
      }

      const newRole = user.role === "ADMIN" ? "USER" : "ADMIN"

      const updatedUser = await prisma.user.update({
        where: { id: userId },
        data: { role: newRole },
        select: {
          id: true,
          email: true,
          username: true,
          role: true,
        },
      })

      return NextResponse.json(updatedUser)
    }

    if (action === "blacklist") {
      const user = await prisma.user.findUnique({
        where: { id: userId },
      })

      if (!user) {
        return NextResponse.json({ error: "用户不存在" }, { status: 404 })
      }

      const newBlacklistStatus = !user.isBlacklisted

      // 如果是拉黑用户，删除该用户的所有会话，强制下线
      if (newBlacklistStatus) {
        await prisma.session.deleteMany({
          where: { userId },
        })
      }

      const updatedUser = await prisma.user.update({
        where: { id: userId },
        data: {
          isBlacklisted: newBlacklistStatus,
          blacklistedAt: newBlacklistStatus ? new Date() : null,
        },
        select: {
          id: true,
          email: true,
          username: true,
          isBlacklisted: true,
        },
      })

      return NextResponse.json({
        ...updatedUser,
        message: newBlacklistStatus ? "用户已拉黑并下线" : "用户已解封"
      })
    }

    return NextResponse.json({ error: "无效操作" }, { status: 400 })
  } catch (error) {
    console.error("用户操作错误:", error)
    return NextResponse.json({ error: "服务器错误" }, { status: 500 })
  }
}