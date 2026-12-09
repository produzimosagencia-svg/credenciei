'use client'
import { useState } from 'react'
import { SignIn1 } from '@/components/ui/modern-stunning-sign-in'
import AvisoNavegadorInterno from '@/components/AvisoNavegadorInterno'
import { mensagemAmigavel } from '@/lib/erros'
import { destinoDepoisDoLogin } from '@/lib/navegador-interno'

export default function LoginPage() {
  const [loading, setLoading] = useState(false)
  const [erro, setErro] = useState('')

  /*
   * Autentica em /api/auth/login (e-mail ou CPF + senha) e recarrega inteiro
   * — recarregar, e não navegar, garante que o cookie de sessão recém-gravado
   * vale pra primeira renderização do painel.
   *
   * Volta para a página que a pessoa tentou abrir (`?next=`, posto pelo
   * proxy.ts — 09/12/2026): quem tocou no link de um alerta no WhatsApp e
   * precisou entrar cai na tela do alerta, não no início do painel.
   */
  const entrar = async (usuario: string, senha: string) => {
    setLoading(true)
    setErro('')
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: usuario, senha }),
      })
      const json: { error?: string } = await res.json()
      if (!res.ok) throw new Error(json.error)
    } catch (e) {
      setErro(mensagemAmigavel(e))
      setLoading(false)
      return
    }
    const volta = destinoDepoisDoLogin(new URLSearchParams(window.location.search).get('next'))
    window.location.href = volta ?? '/admin'
  }

  // A janela "Abrir no navegador" só aparece dentro do WhatsApp (e se desenha sobre a tela inteira).
  return (
    <>
      <AvisoNavegadorInterno />
      <SignIn1 onEntrar={entrar} carregando={loading} erro={erro} />
    </>
  )
}
