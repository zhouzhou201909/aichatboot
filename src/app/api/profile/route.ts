import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"

export async function GET(req: NextRequest) {
  try {
    const session = await auth()

    if (!session) {
      return NextResponse.json({ error: "未授权" }, { status: 401 })
    }

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        id: true,
        email: true,
        username: true,
        name: true,
        avatar: true,
        role: true,
        createdAt: true,
      },
    })

    return NextResponse.json(user)
  } catch (error) {
    console.error("获取用户信息错误:", error)
    return NextResponse.json({ error: "服务器错误" }, { status: 500 })
  }
}

export async function PUT(req: NextRequest) {
  try {
    const session = await auth()

    if (!session || !session.user?.id) {
      return NextResponse.json({ error: "未授权" }, { status: 401 })
    }

    // 一次性读取所有请求数据
    const body = await req.json()
    const { username, name, avatar, action, verificationCode, oldEmail, newEmail } = body

    // 获取当前用户
    const currentUser = await prisma.user.findUnique({
      where: { id: session.user.id },
    })

    if (!currentUser) {
      return NextResponse.json({ error: "用户不存在" }, { status: 404 })
    }

    // 根据操作类型处理
    if (action === "updateUsername") {
      // 直接修改用户名
      if (!username || username.trim().length < 2) {
        return NextResponse.json({ error: "用户名至少2个字符" }, { status: 400 })
      }

      // 检查用户名是否已被占用
      const existingUser = await prisma.user.findFirst({
        where: {
          username: username.trim(),
          NOT: { id: session.user.id },
        },
      })

      if (existingUser) {
        return NextResponse.json({ error: "用户名已被使用" }, { status: 400 })
      }

      await prisma.user.update({
        where: { id: session.user.id },
        data: {
          username: username.trim(),
          name: name?.trim() || username.trim(),
        },
      })

      return NextResponse.json({ message: "用户名修改成功" })
    }

    if (action === "changeEmail") {
      // 邮箱修改需要验证码
      if (!newEmail) {
        return NextResponse.json({ error: "请提供新邮箱" }, { status: 400 })
      }

      // 验证码验证 - 从数据库获取
      const newEmailData = await prisma.verificationCode.findUnique({
        where: { email: newEmail },
      })

      if (!newEmailData) {
        return NextResponse.json({ error: "请先获取新邮箱验证码" }, { status: 400 })
      }

      if (new Date() > newEmailData.expires) {
        await prisma.verificationCode.delete({ where: { email: newEmail } })
        return NextResponse.json({ error: "验证码已过期" }, { status: 400 })
      }

      if (newEmailData.code !== verificationCode) {
        return NextResponse.json({ error: "验证码错误" }, { status: 400 })
      }

      // 检查新邮箱是否已被占用
      const existingEmail = await prisma.user.findFirst({
        where: {
          email: newEmail,
          NOT: { id: session.user.id },
        },
      })

      if (existingEmail) {
        return NextResponse.json({ error: "该邮箱已被使用" }, { status: 400 })
      }

      // 更新邮箱
      await prisma.user.update({
        where: { id: session.user.id },
        data: { email: newEmail },
      })

      // 删除已使用的验证码
      await prisma.verificationCode.delete({ where: { email: newEmail } })

      return NextResponse.json({ message: "邮箱修改成功" })
    }

    if (action === "verifyOldEmail") {
      // 验证旧邮箱验证码
      if (!oldEmail) {
        return NextResponse.json({ error: "请提供旧邮箱" }, { status: 400 })
      }

      const storedData = await prisma.verificationCode.findUnique({
        where: { email: oldEmail },
      })

      if (!storedData) {
        return NextResponse.json({ error: "请先获取验证码" }, { status: 400 })
      }

      if (new Date() > storedData.expires) {
        await prisma.verificationCode.delete({ where: { email: oldEmail } })
        return NextResponse.json({ error: "验证码已过期" }, { status: 400 })
      }

      if (storedData.code !== verificationCode) {
        return NextResponse.json({ error: "验证码错误" }, { status: 400 })
      }

      // 验证通过，删除验证码
      await prisma.verificationCode.delete({ where: { email: oldEmail } })

      return NextResponse.json({ message: "验证成功" })
    }

    if (action === "updateAvatar") {
      // 更新头像
      await prisma.user.update({
        where: { id: session.user.id },
        data: { avatar },
      })

      return NextResponse.json({ message: "头像更新成功" })
    }

    return NextResponse.json({ error: "无效的操作" }, { status: 400 })

  } catch (error) {
    console.error("更新用户信息错误:", error)
    return NextResponse.json({ error: "服务器错误" }, { status: 500 })
  }
}