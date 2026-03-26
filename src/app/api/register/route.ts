import { NextRequest, NextResponse } from "next/server"
import bcrypt from "bcryptjs"
import { prisma } from "@/lib/prisma"

export async function POST(req: NextRequest) {
  try {
    const { email, username, password, name, verificationCode } = await req.json()

    if (!email || !username || !password) {
      return NextResponse.json(
        { error: "缺少必要的字段" },
        { status: 400 }
      )
    }

    // 验证邮箱验证码（从数据库获取）
    if (!verificationCode) {
      return NextResponse.json(
        { error: "请输入邮箱验证码" },
        { status: 400 }
      )
    }

    const storedData = await prisma.verificationCode.findUnique({
      where: { email },
    })

    if (!storedData) {
      return NextResponse.json(
        { error: "请先获取验证码" },
        { status: 400 }
      )
    }

    if (new Date() > storedData.expires) {
      await prisma.verificationCode.delete({ where: { email } })
      return NextResponse.json(
        { error: "验证码已过期，请重新获取" },
        { status: 400 }
      )
    }

    if (storedData.code !== verificationCode) {
      return NextResponse.json(
        { error: "验证码错误" },
        { status: 400 }
      )
    }

    // 检查用户是否已存在
    const existingUser = await prisma.user.findFirst({
      where: {
        OR: [
          { email },
          { username },
        ],
      },
    })

    if (existingUser) {
      return NextResponse.json(
        { error: "用户已存在" },
        { status: 400 }
      )
    }

    // 加密密码
    const hashedPassword = await bcrypt.hash(password, 12)

    // 创建用户
    const user = await prisma.user.create({
      data: {
        email,
        username,
        password: hashedPassword,
        name,
      },
    })

    // 删除已使用的验证码
    await prisma.verificationCode.delete({ where: { email } })

    // 返回用户信息（不包含密码）
    const { password: _, ...userWithoutPassword } = user

    return NextResponse.json(userWithoutPassword, { status: 201 })
  } catch (error) {
    console.error("注册错误:", error)
    return NextResponse.json(
      { error: "服务器错误" },
      { status: 500 }
    )
  }
}
