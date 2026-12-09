'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Copy, ExternalLink } from 'lucide-react'
import { detectarNavegadorInterno, linkParaONavegador, paginaParaAbrir, type Plataforma } from '@/lib/navegador-interno'

/*
 * "ABRIR NO NAVEGADOR" — a janela para quem abriu o link DENTRO do WhatsApp (ver lib/navegador-interno.ts).
 *
 * Pedido do Juan (09/12/2026): a página carregou dentro do WhatsApp, a janela já aparece com UMA ação só — "Abrir no
 * navegador". Nada de "Cancelar": na pressa do evento, e para quem tem dificuldade com tecnologia, um segundo botão
 * vira o caminho errado. A saída só existe se o botão FALHAR (o celular não deixou abrir): passados alguns segundos
 * na mesma tela, aparecem o caminho manual, o "Copiar link" e, pequeno, "Continuar aqui mesmo" — ninguém fica preso.
 *
 * Só aparece no navegador interno de um aplicativo: no Chrome, no Safari, no computador e no site salvo na tela inicial
 * não aparece nada (no Safari, o botão abriria o próprio Safari de novo — a pessoa ficaria num vai e volta). Fica no
 * login, na criação de senha do supervisor e no painel.
 *
 * DIAGNÓSTICO: cinco toques seguidos em qualquer lugar da página mostram como o navegador se identificou — é o que
 * diz por que a janela apareceu (ou não) num celular que a gente não tem na mão.
 */

const CHAVE_FECHADO = 'credenciei-aviso-navegador-fechado'
/**
 * Quando a pessoa tocou em "Abrir". Se o navegador interno não souber abrir o link de saída, alguns Android trocam a
 * página por uma de erro; ao voltar, a janela começaria do zero e a pessoa ficaria num vai e volta. Com a tentativa
 * guardada, a volta já cai no "Não abriu?" com o caminho manual.
 */
const CHAVE_TENTOU = 'credenciei-aviso-navegador-tentou'
const TENTATIVA_VALE_MS = 2 * 60_000

function tentouHaPouco(): boolean {
  if (typeof window === 'undefined') return false
  try { return Date.now() - Number(sessionStorage.getItem(CHAVE_TENTOU) ?? 0) < TENTATIVA_VALE_MS } catch { return false }
}
/** Quanto esperar o celular trocar para o navegador antes de mostrar o caminho manual. */
const ESPERA_MS = 2500
const nadaMuda = () => () => {}

function pontesDoAplicativo(): boolean {
  return typeof (window as Window & { webkit?: { messageHandlers?: unknown } }).webkit?.messageHandlers === 'object'
}

/** '' = não mostra; senão, a plataforma. Lido só no navegador (no servidor é sempre ''). */
function lerAmbiente(): '' | Plataforma {
  try { if (sessionStorage.getItem(CHAVE_FECHADO) === '1') return '' } catch { /* armazenamento bloqueado: segue */ }
  const instalado = window.matchMedia?.('(display-mode: standalone)').matches === true
    || (navigator as Navigator & { standalone?: boolean }).standalone === true
  if (instalado) return ''
  const d = detectarNavegadorInterno(navigator.userAgent, { pontesDoAplicativo: pontesDoAplicativo() })
  return d.interno ? d.plataforma : ''
}

function textoDoDiagnostico(): string {
  const d = detectarNavegadorInterno(navigator.userAgent, { pontesDoAplicativo: pontesDoAplicativo() })
  return [
    `Navegador: ${navigator.userAgent}`,
    `Dentro de aplicativo: ${d.interno ? 'sim' : 'não'} · ${d.plataforma}${d.app ? ` · ${d.app}` : ''}`,
    `Pontes do aplicativo: ${pontesDoAplicativo() ? 'sim' : 'não'}`,
    `Tela inicial: ${(navigator as Navigator & { standalone?: boolean }).standalone === true ? 'sim' : 'não'}`,
    `Veio de: ${document.referrer || '—'}`,
  ].join('\n')
}

export default function AvisoNavegadorInterno() {
  const plataforma = useSyncExternalStore(nadaMuda, lerAmbiente, () => '' as const)
  const [fechado, setFechado] = useState(false)
  /** 'pronto' = esperando o toque; 'abrindo' = tocou; 'falhou' = continuou aqui; 'saiu' = o navegador abriu e a pessoa voltou. */
  const [fase, setFase] = useState<'pronto' | 'abrindo' | 'falhou' | 'saiu'>(() => (tentouHaPouco() ? 'falhou' : 'pronto'))
  const [copiado, setCopiado] = useState(false)
  const [diagnostico, setDiagnostico] = useState<string | null>(null)
  const saiuDaTela = useRef(false)

  // Cinco toques em até 3 segundos: mostra o diagnóstico.
  useEffect(() => {
    let toques: number[] = []
    const contar = () => {
      const agora = Date.now()
      toques = [...toques.filter(t => agora - t < 3000), agora]
      if (toques.length >= 5) { toques = []; setDiagnostico(textoDoDiagnostico()) }
    }
    document.addEventListener('click', contar)
    return () => document.removeEventListener('click', contar)
  }, [])

  // O navegador abriu: esta tela (a do WhatsApp) fica escondida. Quando a pessoa volta, ela já sabe que deu certo.
  useEffect(() => {
    const mudou = () => {
      if (document.visibilityState === 'hidden') saiuDaTela.current = true
      else if (saiuDaTela.current) setFase(f => (f === 'abrindo' || f === 'falhou' ? 'saiu' : f))
    }
    document.addEventListener('visibilitychange', mudou)
    window.addEventListener('pagehide', mudou)
    return () => { document.removeEventListener('visibilitychange', mudou); window.removeEventListener('pagehide', mudou) }
  }, [])

  const copiar = async (texto: string) => {
    try {
      await navigator.clipboard.writeText(texto)
      setCopiado(true)
      setTimeout(() => setCopiado(false), 2500)
    } catch { /* sem permissão para copiar: o caminho manual continua na tela */ }
  }

  const painelDiagnostico = diagnostico && (
    <div className="fixed inset-x-3 bottom-3 z-[110] rounded-xl bg-black/90 text-white text-[11px] leading-snug p-3 shadow-2xl">
      <pre className="whitespace-pre-wrap break-all font-mono">{diagnostico}</pre>
      <div className="flex gap-3 mt-2">
        <button type="button" onClick={() => copiar(diagnostico)} className="underline">{copiado ? 'Copiado' : 'Copiar'}</button>
        <button type="button" onClick={() => setDiagnostico(null)} className="underline">Fechar</button>
      </div>
    </div>
  )

  // Direto no <body>: o cartão do login tem desfoque (backdrop-filter), e isso prende um `fixed` dentro do cartão.
  if (!plataforma || fechado) return painelDiagnostico ? createPortal(painelDiagnostico, document.body) : null

  const pagina = paginaParaAbrir(window.location.href)
  const link = linkParaONavegador(pagina, plataforma)
  const iphone = plataforma === 'ios'
  const nomeNavegador = iphone ? 'Safari' : 'navegador'
  const caminhoManual = iphone
    ? 'Toque em ··· (ou na bússola) e escolha "Abrir no Safari".'
    : 'Toque nos três pontinhos (⋮) no alto da tela e escolha "Abrir no navegador" ou "Abrir no Chrome".'

  const abrir = () => {
    setFase('abrindo')
    saiuDaTela.current = false
    try { sessionStorage.setItem(CHAVE_TENTOU, String(Date.now())) } catch { /* ignora */ }
    setTimeout(() => { if (!saiuDaTela.current) setFase(f => (f === 'abrindo' ? 'falhou' : f)) }, ESPERA_MS)
  }
  const continuarAqui = () => {
    try { sessionStorage.setItem(CHAVE_FECHADO, '1') } catch { /* ignora */ }
    setFechado(true)
  }

  return createPortal(
    <>
      <div role="dialog" aria-modal="true" aria-labelledby="abrir-navegador-titulo"
        className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 backdrop-blur-sm p-5">
        <div className="w-full max-w-sm rounded-3xl bg-[#1c1a19] border border-white/10 shadow-2xl px-6 py-7 text-center">
          <div className="w-14 h-14 rounded-full bg-[#FF4A0F]/15 text-[#FF8A4C] flex items-center justify-center mx-auto mb-4">
            <ExternalLink className="w-7 h-7" />
          </div>
          {fase === 'saiu' ? (
            <>
              <h2 id="abrir-navegador-titulo" className="text-white text-xl font-extrabold">Pronto, abriu no {nomeNavegador}</h2>
              <p className="text-white/60 text-sm mt-2">Continue por lá. Esta janela do WhatsApp já pode ser fechada.</p>
            </>
          ) : (
            <>
              <h2 id="abrir-navegador-titulo" className="text-white text-xl font-extrabold">Abrir no {nomeNavegador}</h2>
              <p className="text-white/60 text-sm mt-2">Para o seu acesso ficar salvo, o Credenciei abre no {nomeNavegador} do celular.</p>
            </>
          )}

          {link ? (
            <a href={link} onClick={abrir}
              className="btn-press mt-6 flex w-full items-center justify-center gap-2 rounded-xl px-5 py-4 text-white text-base font-extrabold"
              style={{ background: 'linear-gradient(135deg, #A31B05 0%, #FF4A0F 60%, #FF8A4C 100%)' }}>
              <ExternalLink className="w-5 h-5" /> {fase === 'saiu' ? 'Abrir de novo' : `Abrir no ${nomeNavegador}`}
            </a>
          ) : null}

          {(fase === 'falhou' || !link) && (
            <div className="mt-5 text-left rounded-xl bg-white/5 border border-white/10 px-4 py-3">
              <p className="text-white text-sm font-semibold">Não abriu?</p>
              <p className="text-white/60 text-xs mt-1 leading-relaxed">{caminhoManual}</p>
              <button type="button" onClick={() => copiar(pagina)}
                className="btn-press mt-3 inline-flex items-center gap-1.5 rounded-lg border border-white/20 px-3 py-2 text-xs font-semibold text-white/85">
                <Copy className="w-3.5 h-3.5" /> {copiado ? 'Link copiado — cole no navegador' : 'Copiar link'}
              </button>
              <button type="button" onClick={continuarAqui} className="block mt-3 text-white/40 text-xs underline">
                Continuar aqui mesmo
              </button>
            </div>
          )}
        </div>
      </div>
      {painelDiagnostico}
    </>,
    document.body,
  )
}
