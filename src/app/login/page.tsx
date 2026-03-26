"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { signIn } from "next-auth/react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Bot } from "lucide-react"

const HOME_CAROUSEL_CACHE_KEY = "chatbot-home-carousel-cache-v1"

export default function LoginPage() {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState("")
  const router = useRouter()

  useEffect(() => {
    let cancelled = false

    const warmCarouselCache = async () => {
      if (typeof window === "undefined") {
        return
      }

      try {
        const res = await fetch("/api/carousel")
        if (!res.ok || cancelled) {
          return
        }

        const data = await res.json()
        if (!Array.isArray(data.slides)) {
          return
        }

        window.localStorage.setItem(
          HOME_CAROUSEL_CACHE_KEY,
          JSON.stringify({
            savedAt: Date.now(),
            config: data.config,
            slides: data.slides,
          })
        )
      } catch (err) {
        console.error("Failed to warm carousel cache:", err)
      }
    }

    void warmCarouselCache()

    return () => {
      cancelled = true
    }
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsLoading(true)
    setError("")

    try {
      // 先检查用户是否存在以及是否被封禁
      const checkRes = await fetch("/api/check-user", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      })

      if (checkRes.ok) {
        const userData = await checkRes.json()
        if (userData.isBlacklisted) {
          setIsLoading(false)
          setError("您的账号已被封禁，请联系管理员")
          return
        }
      }

      const result = await signIn("credentials", {
        email,
        password,
        redirect: false,
      })

      if (result?.error) {
        // 如果是封禁错误会直接返回，否则都是邮箱或密码错误
        setError("邮箱或密码错误")
      } else {
        router.push("/")
        router.refresh()
      }
    } catch (err: any) {
      setError("网络错误，请重试")
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 via-indigo-50 to-purple-50 p-4">
      {/* 背景装饰 */}
      <div className="absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 -right-40 w-80 h-80 bg-gradient-to-br from-blue-400 to-indigo-400 rounded-full blur-3xl opacity-20" />
        <div className="absolute -bottom-40 -left-40 w-80 h-80 bg-gradient-to-br from-purple-400 to-pink-400 rounded-full blur-3xl opacity-20" />
      </div>

      <div className="w-full max-w-md relative">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-500 shadow-lg shadow-blue-500/30 mb-4">
            <Bot className="h-8 w-8 text-white" />
          </div>
          <h1 className="text-3xl font-bold bg-gradient-to-r from-blue-600 to-indigo-600 bg-clip-text text-transparent">
            AI 助手
          </h1>
          <p className="text-gray-500 mt-2">智能对话，触手可及</p>
        </div>

        {/* 登录卡片 */}
        <div className="bg-white/80 backdrop-blur-sm rounded-3xl shadow-xl shadow-indigo-500/10 border border-white/20 p-8">
          <h2 className="text-2xl font-bold text-center text-gray-800 mb-6">欢迎回来</h2>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="email" className="text-gray-700 font-medium">邮箱</Label>
              <Input
                id="email"
                type="email"
                placeholder="example@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="h-12 rounded-xl border-2 border-gray-200 focus:border-blue-400 focus:ring-4 focus:ring-blue-100 transition-all px-4"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password" className="text-gray-700 font-medium">密码</Label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="h-12 rounded-xl border-2 border-gray-200 focus:border-blue-400 focus:ring-4 focus:ring-blue-100 transition-all px-4"
              />
            </div>
            {error && (
              <div className="text-red-500 text-sm text-center p-3 bg-red-50 rounded-xl">{error}</div>
            )}
            <Button
              type="submit"
              disabled={isLoading}
              className="w-full h-12 rounded-xl bg-gradient-to-r from-blue-500 to-indigo-500 hover:from-blue-600 hover:to-indigo-600 shadow-lg shadow-blue-500/25 transition-all font-medium"
            >
              {isLoading ? (
                <span className="flex items-center gap-2">
                  <span className="h-5 w-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  登录中...
                </span>
              ) : (
                "登录"
              )}
            </Button>
          </form>

          <div className="mt-6 text-center">
            <span className="text-gray-500">还没有账号？</span>
            <Link href="/register" className="ml-1 text-blue-600 hover:text-blue-700 font-medium hover:underline">
              立即注册
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
