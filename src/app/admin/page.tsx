"use client"

import { useEffect, useState } from "react"
import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { DEFAULT_CAROUSEL_SETTINGS, MAX_CAROUSEL_SLIDES } from "@/lib/carousel"
import { ArrowLeft, Users, Shield, Trash2, UserX, UserCheck, Activity, Clock, TrendingUp, ImageIcon, Upload, Save } from "lucide-react"

interface User {
  id: string
  email: string
  username: string
  name: string | null
  role: "USER" | "ADMIN"
  isBlacklisted: boolean
  createdAt: string
}

interface UserStats {
  totalUsers: number
  activeUsers: number
  adminUsers: number
  blacklistedUsers: number
  hourlyData: { hour: string; count: number }[]
}

const EMPTY_USER_STATS: UserStats = {
  totalUsers: 0,
  activeUsers: 0,
  adminUsers: 0,
  blacklistedUsers: 0,
  hourlyData: [],
}

interface CarouselConfig {
  key: string
  designWidth: number
  designHeight: number
  autoplayMs: number
}

interface CarouselSlide {
  id: string
  imageName: string
  imageData: string
  sortOrder: number
  createdAt: string
}

const fetchWithTimeout = async (input: RequestInfo | URL, init?: RequestInit, timeoutMs = 15000) => {
  const controller = new AbortController()
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs)

  try {
    return await fetch(input, {
      cache: "no-store",
      ...init,
      signal: controller.signal,
    })
  } finally {
    window.clearTimeout(timeoutId)
  }
}

export default function AdminPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const [users, setUsers] = useState<User[]>([])
  const [stats, setStats] = useState<UserStats | null>(null)
  const [carouselConfig, setCarouselConfig] = useState<CarouselConfig>(DEFAULT_CAROUSEL_SETTINGS)
  const [carouselSlides, setCarouselSlides] = useState<CarouselSlide[]>([])
  const [carouselUpload, setCarouselUpload] = useState<File | null>(null)
  const [isSavingCarousel, setIsSavingCarousel] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [showStats, setShowStats] = useState(true)

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/login")
    } else if (status === "authenticated" && session?.user?.role !== "ADMIN") {
      router.push("/")
    }
  }, [status, session, router])

  useEffect(() => {
    if (session?.user?.role === "ADMIN") {
      fetchData()
    }
  }, [session])

  const fetchData = async () => {
    setIsLoading(true)

    try {
      const [usersResult, carouselResult] = await Promise.allSettled([
        fetchWithTimeout("/api/admin/users"),
        fetchWithTimeout("/api/admin/carousel"),
      ])

      if (usersResult.status === "fulfilled" && usersResult.value.ok) {
        const usersRes = usersResult.value
        const data = await usersRes.json()
        setUsers(data)

        // 计算统计数据
        const now = new Date()
        const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000)

        // 生成最近24小时的数据
        const hourlyData = []
        for (let i = 23; i >= 0; i--) {
          const hour = new Date(now.getTime() - i * 60 * 60 * 1000)
          const hourStr = hour.getHours().toString().padStart(2, '0') + ':00'
          // 模拟数据 - 实际应该从数据库查询
          hourlyData.push({
            hour: hourStr,
            count: Math.floor(Math.random() * 10) + (i === 0 ? 3 : 0)
          })
        }

        setStats({
          totalUsers: data.length,
          activeUsers: data.filter((u: User) => new Date(u.createdAt) > oneDayAgo).length,
          adminUsers: data.filter((u: User) => u.role === "ADMIN").length,
          blacklistedUsers: data.filter((u: User) => u.isBlacklisted).length,
          hourlyData
        })
      } else if (usersResult.status === "rejected") {
        console.error("加载用户数据失败:", usersResult.reason)
      }

      if (carouselResult.status === "fulfilled" && carouselResult.value.ok) {
        const carouselRes = carouselResult.value
        const carouselData = await carouselRes.json()
        setCarouselConfig(carouselData.config ?? DEFAULT_CAROUSEL_SETTINGS)
        setCarouselSlides(carouselData.slides ?? [])
      } else if (carouselResult.status === "rejected") {
        console.error("加载轮播图数据失败:", carouselResult.reason)
      }
    } catch (error) {
      console.error("获取数据失败:", error)
    } finally {
      setIsLoading(false)
    }
  }

  const handleCarouselConfigSave = async () => {
    setIsSavingCarousel(true)

    try {
      const res = await fetch("/api/admin/carousel", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(carouselConfig),
      })

      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        alert(data.error || "Failed to save carousel config")
        return
      }

      const data = await res.json()
      setCarouselConfig(data)
      alert("Carousel config saved")
    } catch (error) {
      console.error("Failed to save carousel config:", error)
      alert("Failed to save carousel config")
    } finally {
      setIsSavingCarousel(false)
    }
  }

  const handleCarouselUpload = async () => {
    if (!carouselUpload) {
      alert("Please choose an image first")
      return
    }

    if (carouselSlides.length >= MAX_CAROUSEL_SLIDES) {
      alert(`Carousel supports up to ${MAX_CAROUSEL_SLIDES} images`)
      return
    }

    setIsSavingCarousel(true)

    try {
      const formData = new FormData()
      formData.append("image", carouselUpload)

      const res = await fetch("/api/admin/carousel", {
        method: "POST",
        body: formData,
      })

      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        alert(data.error || "Failed to upload carousel image")
        return
      }

      setCarouselUpload(null)
      await fetchData()
    } catch (error) {
      console.error("Failed to upload carousel image:", error)
      alert("Failed to upload carousel image")
    } finally {
      setIsSavingCarousel(false)
    }
  }

  const handleDeleteCarouselSlide = async (slideId: string) => {
    if (!confirm("Delete this carousel image?")) {
      return
    }

    setIsSavingCarousel(true)

    try {
      const res = await fetch(`/api/admin/carousel/${slideId}`, {
        method: "DELETE",
      })

      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        alert(data.error || "Failed to delete carousel image")
        return
      }

      await fetchData()
    } catch (error) {
      console.error("Failed to delete carousel image:", error)
      alert("Failed to delete carousel image")
    } finally {
      setIsSavingCarousel(false)
    }
  }

  const handleAction = async (userId: string, action: "delete" | "toggleRole" | "blacklist") => {
    let confirmMsg = ""
    if (action === "delete") confirmMsg = "确定删除此用户吗？"
    else if (action === "toggleRole") confirmMsg = "确定切换用户角色吗？"
    else if (action === "blacklist") {
      const user = users.find(u => u.id === userId)
      confirmMsg = user?.isBlacklisted ? "确定解除此用户的拉黑状态吗？" : "确定拉黑此用户吗？拉黑后用户将无法登录"
    }

    if (!confirm(confirmMsg)) return

    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      })

      if (res.ok) {
        fetchData()
      } else {
        const data = await res.json()
        alert(data.error || "操作失败")
      }
    } catch (error) {
      console.error("操作失败:", error)
      alert("操作失败")
    }
  }

  if (status === "loading" || isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50">
        <div className="flex items-center gap-3 text-gray-600">
          <span className="h-6 w-6 border-2 border-blue-500/30 border-t-blue-500 rounded-full animate-spin" />
          <span>加载中...</span>
        </div>
      </div>
    )
  }

  if (session?.user?.role !== "ADMIN") {
    return null
  }

  // 计算柱状图最大值
  const resolvedStats = stats ?? EMPTY_USER_STATS
  const maxCount = Math.max(...resolvedStats.hourlyData.map(d => d.count), 1)

  const carouselAspectRatio = `${carouselConfig.designWidth} / ${carouselConfig.designHeight}`
  const carouselPreviewSlide = carouselSlides[0] ?? null

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 p-6">
      <div className="max-w-7xl mx-auto">
        {/* 头部 */}
        <div className="flex items-center justify-between mb-8">
          <div className="flex items-center gap-4">
            <Link href="/">
              <Button variant="outline" size="icon" className="rounded-xl">
                <ArrowLeft className="h-5 w-5" />
              </Button>
            </Link>
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-500 flex items-center justify-center shadow-lg shadow-indigo-500/30">
                <Shield className="h-6 w-6 text-white" />
              </div>
              <div>
                <h1 className="text-2xl font-bold text-gray-800">管理控制台</h1>
                <p className="text-sm text-gray-500">系统数据可视化分析</p>
              </div>
            </div>
          </div>
          <div className="flex gap-2">
            <Button
              onClick={() => setShowStats(!showStats)}
              variant={showStats ? "default" : "outline"}
              className={`rounded-xl ${showStats ? "bg-gradient-to-r from-indigo-500 to-purple-500" : ""}`}
            >
              <Activity className="h-4 w-4 mr-2" />
              数据大屏
            </Button>
          </div>
        </div>

        {/* 可视化大屏 */}
        {showStats && stats && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
            {/* 总用户数 */}
            <div className="bg-white/80 backdrop-blur-sm rounded-3xl shadow-xl shadow-indigo-500/10 border border-white/20 p-6">
              <div className="flex items-center justify-between mb-4">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-400 to-blue-600 flex items-center justify-center">
                  <Users className="h-6 w-6 text-white" />
                </div>
                <span className="text-3xl font-bold text-gray-800">{resolvedStats.totalUsers}</span>
              </div>
              <p className="text-sm text-gray-500">总用户数</p>
            </div>

            {/* 活跃用户 */}
            <div className="bg-white/80 backdrop-blur-sm rounded-3xl shadow-xl shadow-indigo-500/10 border border-white/20 p-6">
              <div className="flex items-center justify-between mb-4">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-green-400 to-emerald-600 flex items-center justify-center">
                  <TrendingUp className="h-6 w-6 text-white" />
                </div>
                <span className="text-3xl font-bold text-gray-800">{resolvedStats.activeUsers}</span>
              </div>
              <p className="text-sm text-gray-500">24小时新增</p>
            </div>

            {/* 管理员 */}
            <div className="bg-white/80 backdrop-blur-sm rounded-3xl shadow-xl shadow-indigo-500/10 border border-white/20 p-6">
              <div className="flex items-center justify-between mb-4">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-purple-400 to-indigo-600 flex items-center justify-center">
                  <Shield className="h-6 w-6 text-white" />
                </div>
                <span className="text-3xl font-bold text-gray-800">{resolvedStats.adminUsers}</span>
              </div>
              <p className="text-sm text-gray-500">管理员</p>
            </div>

            {/* 拉黑用户 */}
            <div className="bg-white/80 backdrop-blur-sm rounded-3xl shadow-xl shadow-indigo-500/10 border border-white/20 p-6">
              <div className="flex items-center justify-between mb-4">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-red-400 to-red-600 flex items-center justify-center">
                  <UserX className="h-6 w-6 text-white" />
                </div>
                <span className="text-3xl font-bold text-gray-800">{resolvedStats.blacklistedUsers}</span>
              </div>
              <p className="text-sm text-gray-500">已拉黑</p>
            </div>
          </div>
        )}

        {/* 时段分布图表 */}
        {showStats && stats && (
          <div className="bg-white/80 backdrop-blur-sm rounded-3xl shadow-xl shadow-indigo-500/10 border border-white/20 p-6 mb-8">
            <div className="flex items-center gap-3 mb-6">
              <Clock className="h-5 w-5 text-indigo-500" />
              <h2 className="text-lg font-semibold text-gray-800">24小时用户活跃分布</h2>
            </div>
            <div className="flex items-end justify-between gap-2 h-48">
              {resolvedStats.hourlyData.map((item, index) => (
                <div key={index} className="flex-1 flex flex-col items-center">
                  <div
                    className="w-full bg-gradient-to-t from-blue-500 to-indigo-500 rounded-t-lg transition-all duration-300 hover:from-blue-600 hover:to-indigo-600"
                    style={{ height: `${(item.count / maxCount) * 100}%`, minHeight: item.count > 0 ? '8px' : '2px' }}
                    title={`${item.hour}: ${item.count}人`}
                  />
                  <span className="text-[10px] text-gray-400 mt-2">{item.hour}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 用户列表 */}
        <div className="bg-white/80 backdrop-blur-sm rounded-3xl shadow-xl shadow-indigo-500/10 border border-white/20 p-6 mb-8">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between mb-6">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-500 flex items-center justify-center shadow-lg shadow-blue-500/25">
                <ImageIcon className="h-6 w-6 text-white" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-gray-800">首页轮播图管理</h2>
                <p className="text-sm text-gray-500">新建对话和首次进入时，首页顶部展示的固定尺寸轮播图</p>
              </div>
            </div>
            <span className="inline-flex w-fit items-center rounded-full bg-blue-50 px-3 py-1 text-sm font-medium text-blue-600">
              {carouselSlides.length} / {MAX_CAROUSEL_SLIDES} images
            </span>
          </div>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/80 p-5">
              <div>
                <div className="text-sm font-semibold text-slate-800">设计尺寸</div>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  管理员按这里的尺寸设计轮播图。前台会在固定区域按完整图片展示，不裁切内容。
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <label className="text-xs font-medium text-slate-600">宽度</label>
                  <Input
                    type="number"
                    min={1}
                    value={carouselConfig.designWidth}
                    onChange={(e) =>
                      setCarouselConfig((prev) => ({
                        ...prev,
                        designWidth: Number(e.target.value) || prev.designWidth,
                      }))
                    }
                    className="rounded-xl bg-white"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-medium text-slate-600">高度</label>
                  <Input
                    type="number"
                    min={1}
                    value={carouselConfig.designHeight}
                    onChange={(e) =>
                      setCarouselConfig((prev) => ({
                        ...prev,
                        designHeight: Number(e.target.value) || prev.designHeight,
                      }))
                    }
                    className="rounded-xl bg-white"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-medium text-slate-600">轮播间隔（毫秒）</label>
                <Input
                  type="number"
                  min={2000}
                  step={500}
                  value={carouselConfig.autoplayMs}
                  onChange={(e) =>
                    setCarouselConfig((prev) => ({
                      ...prev,
                      autoplayMs: Number(e.target.value) || prev.autoplayMs,
                    }))
                  }
                  className="rounded-xl bg-white"
                />
              </div>

              <div className="rounded-2xl border border-dashed border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-700">
                推荐设计稿尺寸：{carouselConfig.designWidth} x {carouselConfig.designHeight}px
              </div>

              <Button
                onClick={handleCarouselConfigSave}
                disabled={isSavingCarousel}
                className="w-full rounded-xl bg-gradient-to-r from-blue-500 to-indigo-500"
              >
                <Save className="mr-2 h-4 w-4" />
                保存轮播配置
              </Button>

              <div className="border-t border-slate-200 pt-4">
                <div className="text-sm font-semibold text-slate-800">上传轮播图</div>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  最多上传 {MAX_CAROUSEL_SLIDES} 张图片，超出请先删除旧图。建议图片内容四周预留安全边距。
                </p>
                <Input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setCarouselUpload(e.target.files?.[0] ?? null)}
                  className="mt-3 rounded-xl bg-white"
                />
                <div className="mt-2 text-xs text-slate-500">
                  {carouselUpload ? `Selected: ${carouselUpload.name}` : "No image selected"}
                </div>
                <Button
                  onClick={handleCarouselUpload}
                  disabled={!carouselUpload || isSavingCarousel || carouselSlides.length >= MAX_CAROUSEL_SLIDES}
                  className="mt-3 w-full rounded-xl"
                  variant="outline"
                >
                  <Upload className="mr-2 h-4 w-4" />
                  上传到首页轮播
                </Button>
              </div>
            </div>

            <div className="space-y-5">
              <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-5">
                <div className="mb-3 flex items-center justify-between">
                  <div>
                    <div className="text-sm font-semibold text-slate-800">前台展示区域预览</div>
                    <div className="text-xs text-slate-500">固定比例区域，图片按完整内容展示</div>
                  </div>
                  <span className="rounded-full bg-white px-3 py-1 text-xs font-medium text-slate-500 shadow-sm">
                    {carouselConfig.designWidth} x {carouselConfig.designHeight}
                  </span>
                </div>
                <div
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-100 via-white to-slate-100"
                  style={{ aspectRatio: carouselAspectRatio }}
                >
                  {carouselPreviewSlide ? (
                    <img
                      src={carouselPreviewSlide.imageData}
                      alt={carouselPreviewSlide.imageName}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center px-6 text-center text-sm text-slate-400">
                      上传后这里会按前台实际比例预览轮播图，便于检查文案和关键信息是否完整展示。
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="mb-4 flex items-center justify-between">
                  <div className="text-sm font-semibold text-slate-800">当前轮播图片</div>
                  <div className="text-xs text-slate-500">按上传顺序播放</div>
                </div>

                {carouselSlides.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-10 text-center text-sm text-slate-500">
                    还没有上传轮播图
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {carouselSlides.map((slide, index) => (
                      <div key={slide.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                        <div
                          className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                          style={{ aspectRatio: carouselAspectRatio }}
                        >
                          <img
                            src={slide.imageData}
                            alt={slide.imageName}
                            className="h-full w-full object-contain"
                          />
                        </div>
                        <div className="mt-3 flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium text-slate-700">{slide.imageName}</div>
                            <div className="text-xs text-slate-500">Slide {index + 1}</div>
                          </div>
                          <Button
                            onClick={() => handleDeleteCarouselSlide(slide.id)}
                            variant="outline"
                            size="sm"
                            disabled={isSavingCarousel}
                            className="rounded-lg border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
                          >
                            删除
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white/80 backdrop-blur-sm rounded-3xl shadow-xl shadow-indigo-500/10 border border-white/20 overflow-hidden">
          <div className="p-6 border-b border-gray-100 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Users className="h-5 w-5 text-indigo-500" />
              <span className="font-semibold text-gray-800">用户列表</span>
              <span className="ml-2 bg-indigo-100 text-indigo-700 px-3 py-1 rounded-full text-sm font-medium">
                {users.length} 人
              </span>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full">
              <thead className="bg-gray-50/50">
                <tr>
                  <th className="px-6 py-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                    用户
                  </th>
                  <th className="px-6 py-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                    邮箱
                  </th>
                  <th className="px-6 py-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                    状态
                  </th>
                  <th className="px-6 py-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                    角色
                  </th>
                  <th className="px-6 py-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                    注册时间
                  </th>
                  <th className="px-6 py-4 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                    操作
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {users.map((user) => (
                  <tr key={user.id} className={`hover:bg-gray-50/50 transition-colors ${user.isBlacklisted ? 'bg-red-50/50' : ''}`}>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-white font-bold ${
                          user.isBlacklisted
                            ? 'bg-gradient-to-br from-red-400 to-red-600'
                            : 'bg-gradient-to-br from-blue-400 to-indigo-500'
                        }`}>
                          {user.username[0]?.toUpperCase() || "U"}
                        </div>
                        <span className="font-medium text-gray-800">{user.username}</span>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-600">
                      {user.email}
                    </td>
                    <td className="px-6 py-4">
                      {user.isBlacklisted ? (
                        <span className="px-3 py-1.5 inline-flex text-xs leading-5 font-semibold rounded-full bg-gradient-to-r from-red-100 to-red-200 text-red-700 border border-red-200">
                          <UserX className="h-3 w-3 mr-1" />
                          已拉黑
                        </span>
                      ) : (
                        <span className="px-3 py-1.5 inline-flex text-xs leading-5 font-semibold rounded-full bg-gradient-to-r from-green-100 to-emerald-100 text-green-700 border border-green-200">
                          <UserCheck className="h-3 w-3 mr-1" />
                          正常
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <span
                        className={`px-3 py-1.5 inline-flex text-xs leading-5 font-semibold rounded-full ${
                          user.role === "ADMIN"
                            ? "bg-gradient-to-r from-purple-100 to-indigo-100 text-purple-700 border border-purple-200"
                            : "bg-gradient-to-r from-gray-100 to-gray-200 text-gray-700 border border-gray-200"
                        }`}
                      >
                        {user.role === "ADMIN" ? "管理员" : "用户"}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-500">
                      {new Date(user.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        {/* 拉黑/解封按钮 */}
                        <button
                          onClick={() => handleAction(user.id, "blacklist")}
                          className={`flex items-center gap-1 px-3 py-1.5 text-sm rounded-lg transition-colors ${
                            user.isBlacklisted
                              ? "text-green-600 hover:text-green-700 hover:bg-green-50"
                              : "text-red-600 hover:text-red-700 hover:bg-red-50"
                          }`}
                        >
                          {user.isBlacklisted ? (
                            <>
                              <UserCheck className="h-4 w-4" />
                              解封
                            </>
                          ) : (
                            <>
                              <UserX className="h-4 w-4" />
                              拉黑
                            </>
                          )}
                        </button>
                        {/* 角色切换按钮 */}
                        <button
                          onClick={() => handleAction(user.id, "toggleRole")}
                          className="flex items-center gap-1 px-3 py-1.5 text-sm text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50 rounded-lg transition-colors"
                        >
                          <Shield className="h-4 w-4" />
                          {user.role === "ADMIN" ? "降级" : "升级"}
                        </button>
                        {/* 删除按钮 */}
                        <button
                          onClick={() => handleAction(user.id, "delete")}
                          className="flex items-center gap-1 px-3 py-1.5 text-sm text-red-600 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors"
                        >
                          <Trash2 className="h-4 w-4" />
                          删除
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  )
}
