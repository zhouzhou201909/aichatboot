import { NextRequest, NextResponse } from "next/server"
import nodemailer from "nodemailer"

import { prisma } from "@/lib/prisma"

const EMAIL_MODE = process.env.EMAIL_MODE || "smtp"
const emailUser = process.env.QQ_EMAIL_USER
const emailPass = process.env.QQ_EMAIL_PASS

function generateVerificationCode(): string {
  if (EMAIL_MODE === "mock") {
    return "123456"
  }

  return Math.random().toString().slice(-6)
}

async function sendEmailSMTP(email: string, code: string): Promise<boolean> {
  if (!emailUser || !emailPass) {
    console.error("QQ email SMTP credentials are missing")
    return false
  }

  try {
    const transporter = nodemailer.createTransport({
      host: "smtp.qq.com",
      port: 465,
      secure: true,
      auth: {
        user: emailUser,
        pass: emailPass,
      },
      tls: {
        rejectUnauthorized: false,
      },
    })

    await transporter.sendMail({
      from: `"ChatBot" <${emailUser}>`,
      to: email,
      subject: "Registration verification code",
      html: `
        <div style="padding: 20px; background: #f5f5f5; border-radius: 10px;">
          <h2 style="color: #333;">Registration verification code</h2>
          <p style="font-size: 24px; color: #0070f3; font-weight: bold;">${code}</p>
          <p style="color: #666;">This code expires in 5 minutes.</p>
          <p style="color: #888; font-size: 12px; margin-top: 20px;">
            If you did not request this code, you can ignore this email.
          </p>
        </div>
      `,
    })

    console.log(`Verification code sent to ${email}`)
    return true
  } catch (error) {
    console.error("SMTP send failed", error)
    return false
  }
}

function sendEmailConsole(email: string, code: string): boolean {
  console.log("========== Verification Code ==========")
  console.log(`Recipient: ${email}`)
  console.log(`Code: ${code}`)
  console.log("========== Verification Code ==========")
  console.log("EMAIL_MODE=console, so the code is only shown in the server logs.")
  return true
}

function sendEmailMock(email: string, code: string): boolean {
  console.log(`EMAIL_MODE=mock. Verification code ${code} generated for ${email}.`)
  return true
}

export async function POST(request: NextRequest) {
  try {
    const { email } = await request.json()

    if (!email) {
      return NextResponse.json({ error: "Email is required" }, { status: 400 })
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    if (!emailRegex.test(email)) {
      return NextResponse.json({ error: "Invalid email format" }, { status: 400 })
    }

    const code = generateVerificationCode()
    const expires = new Date(Date.now() + 5 * 60 * 1000)

    await prisma.verificationCode.upsert({
      where: { email },
      update: { code, expires },
      create: { email, code, expires },
    })

    let sendResult = false

    switch (EMAIL_MODE) {
      case "smtp":
        sendResult = await sendEmailSMTP(email, code)
        break
      case "console":
        sendResult = sendEmailConsole(email, code)
        break
      case "mock":
      default:
        sendResult = sendEmailMock(email, code)
        break
    }

    if (!sendResult) {
      sendEmailConsole(email, code)

      return NextResponse.json({
        message:
          "Verification code was created, but email delivery failed. Check the server logs to get the code.",
        mode: "console",
        code: EMAIL_MODE === "mock" ? code : undefined,
      })
    }

    return NextResponse.json({
      message: "Verification code sent successfully",
      mode: EMAIL_MODE,
    })
  } catch (error) {
    console.error("Failed to send verification code:", error)

    let errorMessage = "Failed to send verification code"
    if (error instanceof Error && error.message.includes("535")) {
      errorMessage +=
        ". QQ SMTP login failed. Check whether SMTP is enabled and whether QQ_EMAIL_PASS is the SMTP authorization code."
    }

    return NextResponse.json(
      {
        error: errorMessage,
        details: EMAIL_MODE === "smtp" ? "Check QQ email settings in your environment variables" : undefined,
      },
      { status: 500 }
    )
  }
}
