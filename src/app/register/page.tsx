"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Bot } from "lucide-react"

export default function RegisterPage() {
  const [formData, setFormData] = useState({
    email: "",
    username: "",
    password: "",
    confirmPassword: "",
    name: "",
    verificationCode: "",
  })
  const [isLoading, setIsLoading] = useState(false)
  const [isSendingCode, setIsSendingCode] = useState(false)
  const [countdown, setCountdown] = useState(0)
  const [error, setError] = useState("")
  const [success, setSuccess] = useState("")
  const router = useRouter()

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData(prev => ({
      ...prev,
      [e.target.name]: e.target.value,
    }))
  }

  // 发送验证码
  const handleSendCode = async () => {
    if (!formData.email) {
      setError("请先输入邮箱")
      return
    }

    setIsSendingCode(true)
    setError("")

    try {
      const response = await fetch("/api/send-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: formData.email }),
      })

      const data = await response.json()

      if (response.ok) {
        setSuccess("验证码已发送，请查收邮件")
        // 开始倒计时
        setCountdown(60)
        const timer = setInterval(() => {
          setCountdown(prev => {
            if (prev <= 1) {
              clearInterval(timer)
              return 0
            }
            return prev - 1
          })
        }, 1000)
      } else {
        setError(data.error || "发送失败")
      }
    } catch {
      setError("网络错误")
    } finally {
      setIsSendingCode(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsLoading(true)
    setError("")

    if (formData.password !== formData.confirmPassword) {
      setError("两次输入的密码不一致")
      setIsLoading(false)
      return
    }

    if (formData.password.length < 6) {
      setError("密码长度至少为6位")
      setIsLoading(false)
      return
    }

    if (!formData.verificationCode) {
      setError("请输入验证码")
      setIsLoading(false)
      return
    }

    try {
      const response = await fetch("/api/register", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: formData.email,
          username: formData.username,
          password: formData.password,
          name: formData.name,
          verificationCode: formData.verificationCode,
        }),
      })

      if (response.ok) {
        router.push("/login")
        router.refresh()
      } else {
        const data = await response.json()
        setError(data.error || "注册失败")
      }
    } catch {
      setError("网络错误，请重试")
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 via-indigo-50 to-purple-50 p-4">
      {/* 背景装饰 */}
      <div className="absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 -right-40 w-80 h-80 bg-gradient-to-br from-indigo-400 to-purple-400 rounded-full blur-3xl opacity-20" />
        <div className="absolute -bottom-40 -left-40 w-80 h-80 bg-gradient-to-br from-blue-400 to-cyan-400 rounded-full blur-3xl opacity-20" />
      </div>

      <div className="w-full max-w-md relative">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-500 shadow-lg shadow-indigo-500/30 mb-4">
            <Bot className="h-8 w-8 text-white" />
          </div>
          <h1 className="text-3xl font-bold bg-gradient-to-r from-indigo-600 to-purple-600 bg-clip-text text-transparent">
            AI 助手
          </h1>
          <p className="text-gray-500 mt-2">智能对话，触手可及</p>
        </div>

        {/* 注册卡片 */}
        <div className="bg-white/80 backdrop-blur-sm rounded-3xl shadow-xl shadow-indigo-500/10 border border-white/20 p-8">
          <h2 className="text-2xl font-bold text-center text-gray-800 mb-6">创建账号</h2>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name" className="text-gray-700 font-medium">姓名</Label>
              <Input
                id="name"
                name="name"
                type="text"
                placeholder="您的姓名"
                value={formData.name}
                onChange={handleChange}
                className="h-11 rounded-xl border-2 border-gray-200 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 transition-all px-4"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="username" className="text-gray-700 font-medium">用户名</Label>
              <Input
                id="username"
                name="username"
                type="text"
                placeholder="请输入用户名"
                value={formData.username}
                onChange={handleChange}
                required
                className="h-11 rounded-xl border-2 border-gray-200 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 transition-all px-4"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="email" className="text-gray-700 font-medium">邮箱</Label>
              <Input
                id="email"
                name="email"
                type="email"
                placeholder="example@example.com"
                value={formData.email}
                onChange={handleChange}
                required
                className="h-11 rounded-xl border-2 border-gray-200 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 transition-all px-4"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="verificationCode" className="text-gray-700 font-medium">验证码</Label>
              <div className="flex gap-2">
                <Input
                  id="verificationCode"
                  name="verificationCode"
                  type="text"
                  placeholder="请输入验证码"
                  value={formData.verificationCode}
                  onChange={handleChange}
                  required
                  className="h-11 rounded-xl border-2 border-gray-200 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 transition-all px-4 flex-1"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleSendCode}
                  disabled={isSendingCode || countdown > 0}
                  className="h-11 rounded-xl border-2 border-indigo-200 hover:border-indigo-400 hover:bg-indigo-50 whitespace-nowrap font-medium"
                >
                  {isSendingCode ? "发送中..." : countdown > 0 ? `${countdown}s` : "获取验证码"}
                </Button>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="password" className="text-gray-700 font-medium">密码</Label>
              <Input
                id="password"
                name="password"
                type="password"
                placeholder="至少6位"
                value={formData.password}
                onChange={handleChange}
                required
                className="h-11 rounded-xl border-2 border-gray-200 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 transition-all px-4"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirmPassword" className="text-gray-700 font-medium">确认密码</Label>
              <Input
                id="confirmPassword"
                name="confirmPassword"
                type="password"
                placeholder="再次输入密码"
                value={formData.confirmPassword}
                onChange={handleChange}
                required
                className="h-11 rounded-xl border-2 border-gray-200 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 transition-all px-4"
              />
            </div>
            {error && (
              <div className="text-red-500 text-sm text-center p-3 bg-red-50 rounded-xl">{error}</div>
            )}
            {success && (
              <div className="text-green-600 text-sm text-center p-3 bg-green-50 rounded-xl">{success}</div>
            )}
            <Button
              type="submit"
              disabled={isLoading}
              className="w-full h-12 rounded-xl bg-gradient-to-r from-indigo-500 to-purple-500 hover:from-indigo-600 hover:to-purple-600 shadow-lg shadow-indigo-500/25 transition-all font-medium"
            >
              {isLoading ? (
                <span className="flex items-center gap-2">
                  <span className="h-5 w-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  注册中...
                </span>
              ) : (
                "注册"
              )}
            </Button>
          </form>

          <div className="mt-6 text-center">
            <span className="text-gray-500">已有账号？</span>
            <Link href="/login" className="ml-1 text-indigo-600 hover:text-indigo-700 font-medium hover:underline">
              立即登录
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}