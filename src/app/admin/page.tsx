import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/admin-auth";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function AdminDashboard() {
  const admin = await getAdminSession();
  if (!admin) redirect("/admin/login");

  const userCount = await db.execute("SELECT COUNT(*) as c FROM users");
  const adminCount = await db.execute("SELECT COUNT(*) as c FROM admin_users");
  const auditCount = await db.execute("SELECT COUNT(*) as c FROM audit_logs");
  const sessionCount = await db.execute("SELECT COUNT(*) as c FROM sessions WHERE expiresAt > " + Date.now());
  const featureCount = await db.execute("SELECT COUNT(*) as c FROM feature_flags");
  const enabledFeatures = await db.execute("SELECT COUNT(*) as c FROM feature_flags WHERE enabled = 1");
  const recentAudits = await db.execute("SELECT action, actorId, targetUserId, timestamp FROM audit_logs ORDER BY timestamp DESC LIMIT 5");

  const stats = [
    { label: "Total Users", value: (userCount.rows[0] as any)?.c ?? 0, color: "from-blue-500 to-blue-700", icon: "👥" },
    { label: "Admin Users", value: (adminCount.rows[0] as any)?.c ?? 0, color: "from-green-500 to-green-700", icon: "🛡️" },
    { label: "Active Sessions", value: (sessionCount.rows[0] as any)?.c ?? 0, color: "from-yellow-500 to-yellow-700", icon: "🔐" },
    { label: "Audit Logs", value: (auditCount.rows[0] as any)?.c ?? 0, color: "from-purple-500 to-purple-700", icon: "📋" },
    { label: "Total Features", value: (featureCount.rows[0] as any)?.c ?? 0, color: "from-cyan-500 to-cyan-700", icon: "⚙️" },
    { label: "Enabled Features", value: (enabledFeatures.rows[0] as any)?.c ?? 0, color: "from-emerald-500 to-emerald-700", icon: "✅" },
  ];

  const navItems = [
    { href: "/admin/users", label: "User Management", desc: "View, search, manage users", icon: "👥", color: "border-blue-500/30 hover:border-blue-500" },
    { href: "/admin/features", label: "Feature Control", desc: "Global feature toggles", icon: "⚙️", color: "border-cyan-500/30 hover:border-cyan-500" },
    { href: "/admin/permissions", label: "User Permissions", desc: "Per-user feature grants", icon: "🔑", color: "border-yellow-500/30 hover:border-yellow-500" },
    { href: "/admin/audit", label: "Audit Logs", desc: "System activity trail", icon: "📋", color: "border-purple-500/30 hover:border-purple-500" },
    { href: "/admin/sessions", label: "Sessions", desc: "Active sessions & monitoring", icon: "🔐", color: "border-green-500/30 hover:border-green-500" },
  ];

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 p-4 md:p-8">
      {/* Header */}
      <div className="mb-8 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-3xl font-extrabold text-white tracking-tight">Admin Control Center</h1>
          <p className="mt-1 text-sm text-slate-400">
            Logged in as <span className="text-blue-400 font-semibold">{admin.email}</span>
            <span className="ml-2 rounded-full bg-blue-500/20 px-2 py-0.5 text-xs text-blue-300">{admin.role}</span>
          </p>
        </div>
        <form action="/api/admin/auth/logout" method="POST">
          <button type="submit" className="rounded-lg bg-red-600/80 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-600 transition shadow-lg shadow-red-900/30">
            Logout
          </button>
        </form>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6 md:gap-4 mb-8">
        {stats.map((s) => (
          <div key={s.label} className="rounded-xl border border-slate-700/50 bg-slate-800/60 backdrop-blur p-4 shadow-lg">
            <div className="flex items-center justify-between mb-2">
              <span className="text-2xl">{s.icon}</span>
              <div className={"h-2 w-2 rounded-full bg-gradient-to-r " + s.color} />
            </div>
            <div className={`text-2xl font-extrabold bg-gradient-to-r ${s.color} bg-clip-text text-transparent`}>{s.value}</div>
            <div className="mt-1 text-xs font-medium text-slate-400 uppercase tracking-wide">{s.label}</div>
          </div>
        ))}
      </div>

      {/* Navigation Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 mb-8">
        {navItems.map((item) => (
          <a
            key={item.href}
            href={item.href}
            className={"group rounded-xl border bg-slate-800/60 backdrop-blur p-5 transition-all hover:bg-slate-700/60 hover:shadow-xl hover:shadow-blue-900/20 " + item.color}
          >
            <div className="flex items-center gap-3 mb-2">
              <span className="text-3xl">{item.icon}</span>
              <div>
                <div className="text-base font-bold text-white group-hover:text-blue-300 transition">{item.label}</div>
                <div className="text-xs text-slate-400">{item.desc}</div>
              </div>
            </div>
          </a>
        ))}
      </div>

      {/* Recent Activity */}
      <div className="rounded-xl border border-slate-700/50 bg-slate-800/60 backdrop-blur p-5 shadow-lg">
        <h2 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
          <span>📊</span> Recent Activity
        </h2>
        <div className="space-y-3">
          {(recentAudits.rows as any[]).length === 0 && (
            <p className="text-sm text-slate-500">No activity yet.</p>
          )}
          {(recentAudits.rows as any[]).map((a, i) => (
            <div key={i} className="flex items-center gap-3 rounded-lg bg-slate-700/40 px-3 py-2">
              <div className="h-2 w-2 rounded-full bg-blue-400 shrink-0" />
              <div className="flex-1 min-w-0">
                <span className="text-sm font-medium text-white">{a.action}</span>
                <span className="text-xs text-slate-400 ml-2">by {a.actorId}</span>
                {a.targetUserId && <span className="text-xs text-slate-500 ml-2">→ {a.targetUserId}</span>}
              </div>
              <div className="text-xs text-slate-500 shrink-0">
                {new Date(Number(a.timestamp)).toLocaleString()}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}