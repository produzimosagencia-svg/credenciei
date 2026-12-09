'use client'

import { useState, useSyncExternalStore } from 'react'
import { Copy, ExternalLink } from 'lucide-react'
import { detectarNavegadorInterno, linkParaONavegador, paginaParaAbrir, type Plataforma } from '@/lib/navegador-interno'

/*
 * "ABRA NO NAVEGADOR DO CELULAR" — o aviso para quem abriu o link DENTRO do WhatsApp (ver lib/navegador-interno.ts).
 *
 * Só aparece no navegador interno de um aplicativo: no Chrome, no Safari, no computador e no site salvo na tela inicial
 * não aparece nada. Fica no login, na criação de senha do supervisor e no topo do painel.
 */

const CHAVE_FECHADO = 'credenciei-aviso-navegador-fechado'
const nadaMuda = () => () => {}

/** '' = não mostra; senão, a plataforma. Lido só no navegador (no servidor é sempre ''). */
function lerAmbiente(): '' | Plataforma {
  try { if (sessionStorage.getItem(CHAVE_FECHADO) === '1') return '' } catch { /* armazenamento bloqueado: segue */ }
  const instalado = window.matchMedia?.('(display-mode: standalone)').matches === true
    || (navigator as Navigator & { standalone?: boolean }).standalone === true
  if (instalado) return ''
  const d = detectarNavegadorInterno(navigator.userAgent)
  return d.interno ? d.plataforma : ''
}

const ESTILO = {
  // Login e criação de senha: cartão escuro.
  entrada: {
    caixa: 'rounded-xl border border-[#FF4A0F]/40 bg-[#FF4A0F]/10 px-4 py-3 text-left',
    titulo: 'text-white text-sm font-bold',
    texto: 'text-white/70 text-xs mt-1 leading-relaxed',
    botao: 'bg-[#FF4A0F] text-white',
    secundario: 'border border-white/20 text-white/85',
    dica: 'text-white/45 text-2xs mt-2 leading-relaxed',
    fechar: 'text-white/50',
  },
  // Painel: o mesmo âmbar dos avisos do sistema.
  painel: {
    caixa: 'rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-left',
    titulo: 'text-amber-900 text-sm font-bold',
    texto: 'text-amber-800 text-xs mt-1 leading-relaxed',
    botao: 'bg-amber-600 text-white',
    secundario: 'border border-amber-300 text-amber-900',
    dica: 'text-amber-700 text-2xs mt-2 leading-relaxed',
    fechar: 'text-amber-700',
  },
}

export default function AvisoNavegadorInterno({ variante = 'entrada', className = '' }: { variante?: 'entrada' | 'painel'; className?: string }) {
  const plataforma = useSyncExternalStore(nadaMuda, lerAmbiente, () => '' as const)
  const [fechado, setFechado] = useState(false)
  const [copiado, setCopiado] = useState(false)
  if (!plataforma || fechado) return null

  const s = ESTILO[variante]
  const pagina = paginaParaAbrir(window.location.href)
  const link = linkParaONavegador(pagina, plataforma)
  const nomeNavegador = plataforma === 'ios' ? 'Safari' : 'navegador'

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(pagina)
      setCopiado(true)
      setTimeout(() => setCopiado(false), 2500)
    } catch { /* sem permissão para copiar: a dica abaixo ensina o caminho manual */ }
  }
  const fechar = () => {
    try { sessionStorage.setItem(CHAVE_FECHADO, '1') } catch { /* ignora */ }
    setFechado(true)
  }

  return (
    <div role="note" className={`${s.caixa} ${className}`}>
      <p className={s.titulo}>Abra no {nomeNavegador} do celular</p>
      <p className={s.texto}>
        Este link abriu dentro do aplicativo, e aqui o login não fica salvo. No {plataforma === 'ios' ? 'Safari' : 'Chrome'}, você
        entra uma vez e continua conectado até tocar em Sair.
      </p>
      <div className="flex flex-wrap gap-2 mt-3">
        {link && (
          <a href={link} className={`btn-press inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold ${s.botao}`}>
            <ExternalLink className="w-3.5 h-3.5" /> Abrir no {nomeNavegador}
          </a>
        )}
        <button type="button" onClick={copiar} className={`btn-press inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold ${s.secundario}`}>
          <Copy className="w-3.5 h-3.5" /> {copiado ? 'Link copiado' : 'Copiar link'}
        </button>
      </div>
      <p className={s.dica}>
        {plataforma === 'ios'
          ? 'Se não abrir, toque em ··· ou no ícone de compartilhar e escolha "Abrir no Safari".'
          : 'Se não abrir, toque nos três pontinhos (⋮) no alto da tela e escolha "Abrir no navegador" ou "Abrir no Chrome".'}
        {' '}
        <button type="button" onClick={fechar} className={`underline ${s.fechar}`}>Continuar aqui</button>
      </p>
    </div>
  )
}
