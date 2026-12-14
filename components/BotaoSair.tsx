'use client'
import { useRouter } from 'next/navigation'
import { createBrowserClient } from '@supabase/ssr'
import { LogOut } from 'lucide-react'

const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
)

/** Sair do sistema a partir do shell enxuto (Encarregado) — mesma ação do AppShell. */
export default function BotaoSair() {
  const router = useRouter()
  return (
    <button
      onClick={async () => {
        await supabase.auth.signOut()
        router.push('/login')
      }}
      aria-label="Sair" title="Sair"
      className="flex items-center justify-center gap-1.5 w-9 h-9 sm:w-auto sm:h-auto text-slate-400 hover:text-slate-600 text-xs font-medium"
    >
      <LogOut className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> <span className="hidden sm:inline">Sair</span>
    </button>
  )
}
