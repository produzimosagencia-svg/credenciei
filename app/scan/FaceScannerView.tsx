'use client'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { QrCode, Loader2 } from 'lucide-react'
import { registrarPresencaFacial, registrarPresencaQR, registrarSaidaFacialComEntradaInformada, registrarSaidaComEntradaInformada, cancelarLeituraQR } from '@/lib/actions'
import CampoHoraDeEntrada from '@/components/CampoHoraDeEntrada'
import { useLocalizacaoOperador, BloqueioSemLocalizacao } from '@/components/LocalizacaoOperador'
import FaceCapture, { type ResultadoCaptura } from '@/components/FaceCapture'

/*
 * O TOTEM — reescrito em 28/09/2026 pra seguir a MESMA régua do leitor de QR
 * atendido (`ScannerView.tsx`): pedido do Juan depois de usar o totem sem
 * botão num evento de verdade ("coloca o botão de ENTRADA ou SAÍDA pro
 * usuário selecionar, segue as mesmas regras de telas e layout que montamos
 * para o do scanner do QR code"). Isto substitui o desenho anterior
 * (27/09/2026), que era deliberadamente autônomo — sem botão, sem confirmar,
 * porque a ideia era "a pessoa só olha pra câmera e pronto". Essa mesma
 * troca já tinha acontecido com o QR antes (o botão ENTRADA/SAÍDA "voltou"
 * em 26/09/2026, ver `ScannerView.tsx`) — biometria segue o mesmo caminho
 * agora, pelo mesmo motivo: quem opera o portão decide o que está
 * registrando, e confirma antes de gravar.
 *
 * O que é IGUAL ao QR agora:
 *   - Botão ENTRADA/SAÍDA, mesma cor e mesma chave de localStorage
 *     (`credenciei:scanner-modo`) — trocar de QR pra rosto no mesmo
 *     aparelho mantém o modo escolhido.
 *   - PRÉVIA (nada gravado) → SALVAR/CANCELAR → só então grava de verdade.
 *   - O resultado NÃO some sozinho: fica na tela até tocar em "LER O
 *     PRÓXIMO" — igual ao QR, pelo mesmo motivo (quem opera olha pra
 *     pessoa, não pra tela, e não pode perder o resultado).
 *
 * O que continua SÓ da biometria:
 *   - A MESMA câmera também lê QR Code (pedido do Juan, 27/09/2026) — quando
 *     ninguém aparece pro rosto, tenta achar um QR no mesmo quadro
 *     (`onQrDetectado` do `FaceCapture`). Os dois caminhos (rosto e QR lido
 *     aqui) passam pela MESMA prévia/confirmação.
 *   - "Rosto ainda não cadastrado" continua sendo um estado à parte (azul,
 *     não vermelho) — não é uma recusa, é o caminho normal de quem ainda
 *     não tem o rosto salvo neste evento.
 *   - O botão "Validar por QR Code" no rodapé troca a estação inteira pro
 *     leitor de QR (`ScannerView`) — pra quando a câmera não reconhece
 *     ninguém de jeito nenhum.
 */

type Evento = { id: string; nome: string }
type ScanResult = {
  success: boolean
  message: string
  funcionario?: { nome: string; cargo: string | null; setor?: string | null }
  momento?: 'entrada' | 'meio' | 'fim'
  jaRegistrado?: boolean
  volta?: boolean
  naoIdentificado?: boolean
  /** O aparelho de quem leu estava fora do raio do local do evento (Vital, 08/10/2026) — a batida NÃO foi gravada. */
  foraDoLocal?: boolean
  localImpreciso?: boolean
  semLocalizacao?: boolean
  distanciaForaDoLocal?: number
  /** Credencial válida, mas de uma área que este portão não está lendo (Vital, 01/10/2026). */
  areaErrada?: boolean
  /** Evento de subeventos: hoje não está entre os dias aprovados na escala da pessoa. */
  diaNaoAutorizado?: boolean
  /** O setor da pessoa já bateu o limite de entradas do dia — NÃO liberar. */
  setorLotado?: boolean
  /** Entra, mas marcada (fora da escala, acima do limite do dia) — o portão não barra mais (18/10/2026). */
  aviso?: string
  previa?: boolean
  /** O rosto bateu, mas com alguém credenciado em OUTRO evento — ver lib/actions.ts. */
  cadastradoEmOutroEvento?: { nome: string; local: string | null; data: string | null }
  /** Entrada atrasada, fornecedor exige meio (Vital, 30/09/2026) — pede o motivo antes de salvar. */
  precisaJustificativaAtraso?: boolean
  /** A SAÍDA foi recusada só por falta de entrada — a tela oferece informar a hora (ver `registrarSaidaFacialComEntradaInformada`). */
  semEntrada?: boolean
  funcionarioId?: string
}

/** "HH:MM" válido (o que o campo de hora do navegador devolve). */
const horaDeEntradaValida = (hora: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(hora ?? '')

/*
 * ENTRADA / SAÍDA — mesma chave do QR (`ScannerView.tsx`), de propósito: é o
 * MESMO aparelho, e o operador não deveria ter que escolher de novo só
 * porque trocou pra biometria no meio do turno.
 */
type Modo = 'entrada' | 'fim'
const CHAVE_MODO = 'credenciei:scanner-modo'
const semAssinatura = () => () => {}
const lerModoSalvo = (): string | null => {
  try { return localStorage.getItem(CHAVE_MODO) } catch { return null }
}

/*
 * ÁREA DE ATUAÇÃO (Vital, 01/10/2026) — mesma chave do leitor de QR
 * (`ScannerView.tsx`), de propósito: é o MESMO aparelho, e trocar pra
 * biometria no meio do turno não deveria pedir a área nova. Ver o
 * comentário completo em `ScannerView.tsx`.
 */
const CHAVE_AREAS = 'credenciei:scanner-areas'
const lerAreasSalvasRaw = (): string => {
  try { return localStorage.getItem(CHAVE_AREAS) ?? '{}' } catch { return '{}' }
}
const areasDoEvento = (raw: string, eventoId: string): string[] => {
  try {
    const todas = JSON.parse(raw) as Record<string, string[]>
    return Array.isArray(todas[eventoId]) ? todas[eventoId] : []
  } catch { return [] }
}
const salvarAreasDoEvento = (eventoId: string, ids: string[]) => {
  try {
    const todas = JSON.parse(lerAreasSalvasRaw()) as Record<string, string[]>
    todas[eventoId] = ids
    localStorage.setItem(CHAVE_AREAS, JSON.stringify(todas))
  } catch { /* aba anônima */ }
}

/**
 * O mesmo nome, dentro deste tempo depois do resultado, não abre confirmação
 * de novo — é o rosto dela ainda na frente da câmera, não uma segunda visita.
 * Mesma janela do QR (`REPETIDO_MS`); a chave aqui é o NOME porque, ao
 * contrário do QR, a identidade só é conhecida DEPOIS da resposta do
 * servidor (não tem como saber de antemão que "é a mesma pessoa").
 */
const REPETIDO_MS = 15_000

type Categoria = 'liberado' | 'saida' | 'jaValidado' | 'semEntrada' | 'localImpreciso' | 'semLocalizacao' | 'foraDoLocal' | 'areaErrada' | 'diaNaoAutorizado' | 'setorLotado' | 'negado' | 'naoIdentificado' | 'outroEvento'

function categoriaDo(r: ScanResult): Categoria {
  if (r.jaRegistrado) return 'jaValidado'
  if (r.success) return r.momento !== 'fim' ? 'liberado' : 'saida'
  if (r.semEntrada && r.funcionarioId) return 'semEntrada'
  if (r.localImpreciso) return 'localImpreciso'
  if (r.semLocalizacao) return 'semLocalizacao'
  if (r.foraDoLocal) return 'foraDoLocal'
  if (r.areaErrada) return 'areaErrada'
  if (r.diaNaoAutorizado) return 'diaNaoAutorizado'
  if (r.setorLotado) return 'setorLotado'
  if (r.cadastradoEmOutroEvento) return 'outroEvento'
  if (r.naoIdentificado) return 'naoIdentificado'
  return 'negado'
}

const VISUAL: Record<Categoria, { fundo: string; icone: string; titulo: string }> = {
  liberado:   { fundo: 'bg-green-600', icone: '✓', titulo: 'ACESSO LIBERADO' },
  saida:      { fundo: 'bg-blue-600', icone: '↩', titulo: 'SAÍDA REGISTRADA' },
  jaValidado: { fundo: 'bg-amber-600', icone: '⚠', titulo: 'JÁ VALIDADO' },
  // Não é recusa de acesso: falta a ENTRADA dela no sistema — o operador informa a hora e a saída sai junto (23/10/2026).
  semEntrada: { fundo: 'bg-orange-600', icone: '⏱', titulo: 'SEM ENTRADA REGISTRADA' },
  // Laranja, nem vermelho nem âmbar: a credencial é válida, só não é desta
  // portaria — bem diferente de "já validado" e de "negado" (Vital, 01/10/2026).
  localImpreciso: { fundo: 'bg-amber-600', icone: '📡', titulo: 'LOCALIZAÇÃO IMPRECISA' },
  semLocalizacao: { fundo: 'bg-amber-600', icone: '📡', titulo: 'SEM LOCALIZAÇÃO' },
  foraDoLocal: { fundo: 'bg-red-700', icone: '📍', titulo: 'FORA DO LOCAL DO EVENTO' },
  areaErrada: { fundo: 'bg-orange-600', icone: '⊘', titulo: 'ÁREA DIFERENTE' },
  diaNaoAutorizado: { fundo: 'bg-red-600', icone: '📅', titulo: 'DIA NÃO AUTORIZADO' },
  setorLotado: { fundo: 'bg-red-600', icone: '⛔', titulo: 'SETOR LOTADO — NÃO LIBERAR' },
  negado:     { fundo: 'bg-red-600', icone: '✕', titulo: 'ACESSO NEGADO' },
  // Azul, não vermelho: não é um erro nem uma rejeição — é o caminho normal
  // de quem ainda não cadastrou o rosto. A biometria continua a prioridade;
  // o QR (rodapé) é só o plano B, nunca a sugestão principal.
  naoIdentificado: { fundo: 'bg-blue-600', icone: '👤', titulo: 'ROSTO AINDA NÃO CADASTRADO' },
  // Âmbar: nem liberado, nem uma recusa por engano — a pessoa é conhecida do
  // sistema, só não pertence a ESTE evento (pedido do Juan, 29/09/2026).
  // "Ainda não cadastrada AQUI", não "cadastrada em outro evento": a pessoa pode trabalhar, só falta o cadastro
  // neste evento (o título antigo fazia a equipe achar que era proibido — VITAL, 08/10/2026).
  outroEvento: { fundo: 'bg-amber-600', icone: '📍', titulo: 'AINDA NÃO CADASTRADA NESTE EVENTO' },
}

/** O que originou a leitura em confirmação — pra SALVAR repetir a chamada certa. */
type Origem = { tipo: 'rosto'; descritor: number[] } | { tipo: 'qr'; texto: string }

export default function FaceScannerView({
  eventos, initialEventoId, aoTrocarParaQr, portaoNome = null, subeventosPorEvento = {}, aoTrocarEvento, localizacaoAtiva = true,
}: {
  eventos: Evento[]
  initialEventoId?: string
  /** O evento tem local no mapa? Sem local, o leitor não pede nem exige a localização do operador (ver `useLocalizacaoOperador`). */
  localizacaoAtiva?: boolean
  /** Pra resolver um caso na hora — o pai decide o que mostrar (volta pro QR, MESMO evento). */
  aoTrocarParaQr: () => void
  /** Nome do portão deste totem (ex.: "Entrada VIP") — ver `perfis.portao_nome`. */
  portaoNome?: string | null
  /** Subeventos de cada evento (Vital, 30/09/2026) — vazio/ausente = evento sem subeventos. */
  subeventosPorEvento?: Record<string, { id: string; nome: string }[]>
  /** Abre o modal "Qual evento você vai trabalhar?" lá no `ScannerRouter`
   *  pai — ver o comentário completo em `ScannerView.tsx`. */
  aoTrocarEvento?: () => void
}) {
  // O `ScannerRouter` pai remonta este componente (via `key`) toda vez que
  // o evento muda — ver o comentário completo em `ScannerView.tsx`.
  const [eventoId] = useState(initialEventoId ?? eventos[0]?.id ?? '')
  const subeventosDoEvento = subeventosPorEvento[eventoId] ?? []
  // Localização do aparelho do operador: obrigatória, vai junto em cada leitura (ver components/LocalizacaoOperador).
  const localizacao = useLocalizacaoOperador(localizacaoAtiva)

  // "Qual área você vai atuar?" (Vital, 01/10/2026) — ver o comentário
  // completo em `ScannerView.tsx`; mesma chave de aparelho, mesma lógica.
  const areasSalvasRaw = useSyncExternalStore(semAssinatura, lerAreasSalvasRaw, () => '{}')
  const [areasOverride, setAreasOverride] = useState<string[] | null>(null)
  // Sem subeventos neste leitor (seleção de área desligada na organização), áreas guardadas de antes não valem.
  const subeventoIds = subeventosDoEvento.length ? (areasOverride ?? areasDoEvento(areasSalvasRaw, eventoId)) : []
  const confirmarAreas = (ids: string[]) => {
    salvarAreasDoEvento(eventoId, ids)
    setAreasOverride(ids)
  }
  const [configurandoArea, setConfigurandoArea] = useState(false)
  const precisaConfigurarArea = !!subeventosDoEvento.length && subeventoIds.length === 0
  const mostrarConfigArea = precisaConfigurarArea || configurandoArea
  // Começa vazio (é o que vale na 1ª vez); reabrir pra EDITAR uma área já
  // salva ("Alterar", no botão abaixo) copia `subeventoIds` pro rascunho ali
  // mesmo, no clique — não aqui num efeito.
  const [rascunhoAreas, setRascunhoAreas] = useState<string[]>([])
  /*
   * `FaceCapture` captura `onCaptura`/`onQrDetectado` UMA VEZ (o próprio
   * `useEffect` de lá tem `[camera]` como única dependência) e os chama de
   * dentro de um `setInterval` — sem refs aqui, `aoCapturar`/`aoLerQr`
   * ficariam presos pra sempre com o `subeventoIds`/config do momento em que
   * a câmera abriu, mesmo depois do operador confirmar a área.
   */
  const subeventoIdsRef = useRef<string[]>([])
  useEffect(() => { subeventoIdsRef.current = subeventoIds }, [subeventoIds])
  const precisaConfigurarAreaRef = useRef(precisaConfigurarArea)
  useEffect(() => { precisaConfigurarAreaRef.current = precisaConfigurarArea }, [precisaConfigurarArea])

  // O modo salvo vem do aparelho sem piscar a tela (mesmo padrão do QR).
  const modoSalvo = useSyncExternalStore(semAssinatura, lerModoSalvo, () => null)
  const [modoEscolhido, setModoEscolhido] = useState<Modo | null>(null)
  const modo: Modo = modoEscolhido ?? (modoSalvo === 'fim' ? 'fim' : 'entrada')
  const escolherModo = (m: Modo) => {
    setModoEscolhido(m)
    try { localStorage.setItem(CHAVE_MODO, m) } catch { /* aba anônima */ }
  }

  const [capturando, setCapturando] = useState(true)
  const [validando, setValidando] = useState(false)
  const [result, setResult] = useState<ScanResult | null>(null)
  // A prévia esperando SALVAR / CANCELAR — igual ao QR.
  const [confirmacao, setConfirmacao] = useState<{ origem: Origem; modo: Modo; r: ScanResult } | null>(null)
  const [salvando, setSalvando] = useState(false)
  // O modal da hora da entrada (tela "sem entrada registrada"): o operador informa e entrada + saída saem juntas.
  const [modalEntrada, setModalEntrada] = useState<{ origem: Origem; nome: string } | null>(null)
  const [horaDoModal, setHoraDoModal] = useState('')
  const [gravandoModal, setGravandoModal] = useState(false)
  /** De onde veio o resultado na tela (rosto ou QR) — o botão "registrar a entrada" repete a mesma leitura. */
  const [origemDoResultado, setOrigemDoResultado] = useState<Origem | null>(null)
  // Motivo do atraso — só aparece quando a prévia pede (fornecedor com meio ligado).
  const [justificativaAtraso, setJustificativaAtraso] = useState('')
  // Força o FaceCapture a remontar (câmera + estado do liveness do zero) a
  // cada volta do loop — não pode ser ref: React não deixa ler `.current`
  // durante o render (é ele que decide a `key` abaixo).
  const [chaveCaptura, setChaveCaptura] = useState(0)
  // Aviso discreto: o mesmo nome, com resultado há pouco tempo.
  const [repetido, setRepetido] = useState<string | null>(null)
  const ultimoRef = useRef<{ nome: string; modo: Modo; em: number; resumo: string } | null>(null)
  const repetidoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const modoRef = useRef<Modo>(modo)
  useEffect(() => { modoRef.current = modo }, [modo])
  /**
   * Identifica CADA volta do loop — incrementado toda vez que a estação
   * reseta (resultado dispensado, evento trocado, etc). Uma resposta do
   * servidor que chega depois de a estação já ter seguido pra outra
   * tentativa não pode mais sobrescrever a tela.
   */
  const tentativaIdRef = useRef(0)

  useEffect(() => () => { if (repetidoTimerRef.current) clearTimeout(repetidoTimerRef.current) }, [])

  /** Volta a escanear — reseta a câmera e limpa qualquer tela em cima dela. */
  const voltarAEscanear = () => {
    tentativaIdRef.current += 1
    setChaveCaptura(c => c + 1)
    setResult(null)
    setValidando(false)
    setConfirmacao(null)
    setSalvando(false)
    setJustificativaAtraso('')
    setCapturando(true)
  }

  const semRede = (): ScanResult => ({
    success: false,
    message: 'Não foi possível validar agora. Confira a internet do aparelho e tente de novo.',
  })

  const chamarServidor = (origem: Origem, m: Modo, apenasConferir: boolean, justificativa?: string): Promise<ScanResult> => {
    const subeventoIds = subeventoIdsRef.current.length ? subeventoIdsRef.current : undefined
    const local = localizacao.atual()
    return origem.tipo === 'rosto'
      ? registrarPresencaFacial(eventoId, origem.descritor, m, {
          apenasConferir, subeventoIds, justificativaAtraso: justificativa,
          latitude: local?.latitude, longitude: local?.longitude, precisao: local?.precisao ?? undefined,
        }).catch(semRede)
      : registrarPresencaQR(eventoId, origem.texto, m, { apenasConferir, subeventoIds, justificativaAtraso: justificativa, local }).catch(semRede)
  }

  /** Resultado final (gravado ou recusado) — fica na tela até "LER O PRÓXIMO". */
  const aplicarResultadoFinal = (r: ScanResult, m: Modo, origem?: Origem) => {
    if (origem) setOrigemDoResultado(origem)
    const nome = r.funcionario?.nome
    if (nome) {
      ultimoRef.current = { nome, modo: m, em: Date.now(), resumo: VISUAL[categoriaDo(r)].titulo }
    }
    setConfirmacao(null)
    setResult(r)
  }

  /**
   * Resposta da PRÉVIA: abre confirmação quando há o que confirmar; mostra
   * direto quando não há (recusa, já registrado, rosto não identificado) —
   * mesma régua do QR (`ScannerView.processQR`).
   */
  const tratarPrevia = (minhaTentativa: number, origem: Origem, m: Modo, r: ScanResult) => {
    if (tentativaIdRef.current !== minhaTentativa) return
    setValidando(false)

    if (r.previa) {
      // O mesmo nome, resultado há pouco: não abre confirmação de novo —
      // só um aviso discreto, e volta a escanear (é o rosto ainda no quadro).
      const nome = r.funcionario?.nome
      const ultimo = ultimoRef.current
      const agora = Date.now()
      if (nome && ultimo && ultimo.nome === nome && ultimo.modo === m && agora - ultimo.em < REPETIDO_MS) {
        setRepetido(`${nome} acabou de ser lido(a): ${ultimo.resumo}.`)
        if (repetidoTimerRef.current) clearTimeout(repetidoTimerRef.current)
        repetidoTimerRef.current = setTimeout(() => setRepetido(null), 3000)
        voltarAEscanear()
        return
      }
      setResult(null)
      setConfirmacao({ origem, modo: m, r })
      return
    }

    aplicarResultadoFinal(r, m, origem)
  }

  const aoCapturar = async ({ descritor }: ResultadoCaptura) => {
    // Evento com áreas, mas este portão ainda não escolheu nenhuma: a tela
    // de configuração está cobrindo a câmera — não é pra validar nada ainda.
    if (precisaConfigurarAreaRef.current) return
    const minhaTentativa = tentativaIdRef.current
    const origem: Origem = { tipo: 'rosto', descritor }
    setCapturando(false)
    setValidando(true)
    const r = await chamarServidor(origem, modoRef.current, true)
    tratarPrevia(minhaTentativa, origem, modoRef.current, r)
  }

  /**
   * A câmera achou um QR Code em vez de um rosto (ver `onQrDetectado` em
   * `FaceCapture.tsx`) — mesma prévia/confirmação, só troca a chamada ao
   * servidor.
   */
  const aoLerQr = async (texto: string) => {
    if (precisaConfigurarAreaRef.current) return
    const minhaTentativa = tentativaIdRef.current
    const origem: Origem = { tipo: 'qr', texto }
    setCapturando(false)
    setValidando(true)
    const r = await chamarServidor(origem, modoRef.current, true)
    tratarPrevia(minhaTentativa, origem, modoRef.current, r)
  }

  /** SALVAR: refaz a leitura sem prévia — só agora grava de verdade. */
  const confirmar = async () => {
    const c = confirmacao
    if (!c || salvando) return
    if (c.r.precisaJustificativaAtraso && justificativaAtraso.trim().length < 5) return
    const id = ++tentativaIdRef.current
    setSalvando(true)
    const r = await chamarServidor(c.origem, c.modo, false, c.r.precisaJustificativaAtraso ? justificativaAtraso.trim() : undefined)
    setSalvando(false)
    if (tentativaIdRef.current !== id) return
    aplicarResultadoFinal(r, c.modo, c.origem)
  }

  /** "REGISTRAR A ENTRADA DELE": lança a entrada na hora informada e registra a saída, as duas pelo servidor de uma vez. */
  const registrarEntradaESaida = async () => {
    const m = modalEntrada
    if (!m || gravandoModal || !horaDeEntradaValida(horaDoModal)) return
    const id = ++tentativaIdRef.current
    setGravandoModal(true)
    const subeventoIds = subeventoIdsRef.current.length ? subeventoIdsRef.current : undefined
    const local = localizacao.atual()
    const r: ScanResult = await (m.origem.tipo === 'rosto'
      ? registrarSaidaFacialComEntradaInformada(eventoId, m.origem.descritor, horaDoModal, {
          latitude: local?.latitude, longitude: local?.longitude, precisao: local?.precisao ?? undefined, subeventoIds,
        })
      : registrarSaidaComEntradaInformada(eventoId, m.origem.texto, horaDoModal, { local, subeventoIds })
    ).catch(semRede)
    setGravandoModal(false)
    setModalEntrada(null)
    setHoraDoModal('')
    if (tentativaIdRef.current !== id) return
    aplicarResultadoFinal(r, 'fim', m.origem)
  }

  /** CANCELAR: nada é gravado. O QR lido aqui usa o mesmo cancelamento do leitor atendido. */
  const cancelar = () => {
    const c = confirmacao
    if (!c) return
    if (c.origem.tipo === 'qr') void cancelarLeituraQR(eventoId, c.origem.texto, c.modo).catch(() => {})
    voltarAEscanear()
  }

  const categoria = result ? categoriaDo(result) : null
  const visual = categoria ? VISUAL[categoria] : null

  /*
   * ENTRADA / SAÍDA — mesmo layout e mesma cor do leitor de QR. Passado pra
   * DENTRO da tela cheia da câmera (`extraTopo`, abaixo): sem isso, os
   * botões ficavam desenhados aqui embaixo, mas a câmera (`fixed inset-0`)
   * cobre a tela inteira por cima deles o tempo todo que está escaneando —
   * ou seja, na prática nunca apareciam (bug relatado pelo Juan, 28/09/2026,
   * com print mostrando a câmera sem botão nenhum em cima).
   */
  /*
   * O botão de voltar pro QR precisa vir JUNTO do `extraTopo` — mesmo
   * motivo do ENTRADA/SAÍDA logo abaixo: como SIBLING normal, ele ficava
   * atrás da câmera em tela cheia assim que `FaceCapture` montava (mesma
   * classe de bug relatada pelo Juan em 28/09/2026 pro toggle, agora
   * encontrada de novo neste botão em 01/10/2026 — "quando clico na
   * biometria, não tem botão de voltar ou trocar pra câmera de QR Code").
   */
  const botaoVoltarParaQr = (
    <button
      type="button"
      onClick={() => aoTrocarParaQr()}
      className="w-full flex items-center justify-center gap-1.5 text-xs font-semibold text-white/70 border border-white/20 rounded-lg py-2 hover:bg-white/10 transition-colors bg-black/40"
    >
      <QrCode className="w-3.5 h-3.5" /> Validar por QR Code
    </button>
  )
  const toggleEntradaSaida = (
    <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Registrar">
      <button
        type="button"
        role="radio"
        aria-checked={modo === 'entrada'}
        onClick={() => escolherModo('entrada')}
        className={`rounded-xl py-3 font-extrabold text-sm tracking-wide transition-all active:scale-95 ${
          modo === 'entrada'
            ? 'bg-green-600 text-white shadow-lg ring-2 ring-green-300'
            : 'border-2 border-white/30 text-white/70'
        }`}
      >
        ENTRADA
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={modo === 'fim'}
        onClick={() => escolherModo('fim')}
        className={`rounded-xl py-3 font-extrabold text-sm tracking-wide transition-all active:scale-95 ${
          modo === 'fim'
            ? 'bg-blue-600 text-white shadow-lg ring-2 ring-blue-300'
            : 'border-2 border-white/30 text-white/70'
        }`}
      >
        SAÍDA
      </button>
    </div>
  )
  const extraTopoCompleto = (
    <div className="space-y-2">
      {toggleEntradaSaida}
      {botaoVoltarParaQr}
    </div>
  )

  return (
    <div className="flex-1 flex flex-col items-center p-4 gap-5">
      {localizacao.bloqueado && <BloqueioSemLocalizacao estado={localizacao.estado} onTentar={localizacao.tentarDeNovo} />}
      <div className="w-full max-w-sm space-y-3">
        {/*
          * Evento — escolhido lá no "Qual evento você vai trabalhar?" do
          * `ScannerRouter`, não aqui (01/10/2026). Totem preso a um evento
          * só (`perfis.evento_fixo_id`, 29/09/2026) não mostra "Trocar" —
          * `eventos` já chega com um item só nesse caso.
          */}
        {eventos.length > 1 ? (
          <div className="w-full bg-[#161b22] border border-[#30363d] rounded-lg px-3 py-2 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-white/50 text-2xs">Evento</p>
              <p className="text-white text-sm font-semibold truncate">
                {eventos.find(e => e.id === eventoId)?.nome ?? '—'}
              </p>
            </div>
            {aoTrocarEvento && (
              <button
                type="button"
                onClick={aoTrocarEvento}
                className="shrink-0 text-xs font-semibold text-brand-400 hover:text-brand-300 transition-colors"
              >
                Trocar
              </button>
            )}
          </div>
        ) : (
          <div className="text-center">
            <p className="text-white font-bold text-base">{eventos[0]?.nome}</p>
            {portaoNome && <p className="text-white/50 text-xs mt-0.5">{portaoNome}</p>}
          </div>
        )}

        {/*
          * Área de atuação deste portão (Vital, 01/10/2026) — mesma régua do
          * QR (`ScannerView.tsx`): resumo + botão "Alterar" aqui; a
          * configuração (checkboxes) mora no overlay logo abaixo.
          */}
        {!!subeventosDoEvento.length && !mostrarConfigArea && (
          <div className="w-full bg-[#161b22] border border-[#30363d] rounded-lg px-3 py-2 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-white/50 text-2xs">Área de atuação deste portão</p>
              <p className="text-white text-sm font-semibold truncate">
                {subeventosDoEvento.filter(s => subeventoIds.includes(s.id)).map(s => s.nome).join(' + ')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => { setRascunhoAreas(subeventoIds); setConfigurandoArea(true) }}
              className="shrink-0 text-xs font-semibold text-brand-400 hover:text-brand-300 transition-colors"
            >
              Alterar
            </button>
          </div>
        )}

        {toggleEntradaSaida}
        <p className="text-white/50 text-xs text-center">
          Registrando <strong className={modo === 'entrada' ? 'text-green-500' : 'text-blue-400'}>{modo === 'entrada' ? 'ENTRADAS' : 'SAÍDAS'}</strong>.
          Quem saiu e está voltando: use ENTRADA — a saída fica no histórico como pausa.
        </p>

        {/* O QR nunca fica escondido — pra quem estiver por perto resolver
            na hora um caso que a câmera não resolveu sozinha. Só aparece
            aqui quando a câmera NÃO está aberta (`!capturando`): com ela
            aberta, o mesmo botão vai junto no `extraTopo`, abaixo. */}
        {!capturando && botaoVoltarParaQr}
      </div>

      {capturando && (
        <FaceCapture
          key={chaveCaptura}
          instrucao="Aproxime-se da câmera"
          onCaptura={aoCapturar}
          onQrDetectado={aoLerQr}
          onCancelar={voltarAEscanear}
          extraTopo={extraTopoCompleto}
        />
      )}

      {!capturando && !validando && !confirmacao && !result && repetido && (
        <p className="w-full max-w-sm text-center text-amber-300 text-sm font-semibold bg-amber-500/15 border border-amber-500/40 rounded-lg px-3 py-2">
          {repetido}
        </p>
      )}

      {validando && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-900/95 text-white text-center px-8">
          <Loader2 className="w-16 h-16 animate-spin mb-6" />
          <p className="text-3xl font-bold">Identificando…</p>
        </div>
      )}

      {/*
        * "QUAL ÁREA VOCÊ VAI ATUAR?" (Vital, 01/10/2026) — mesmo overlay do
        * leitor de QR (`ScannerView.tsx`). Cobre a câmera (que continua
        * ligada por baixo — ver o guard no início de `aoCapturar`/`aoLerQr`).
        */}
      {/* `bg-slate-900` sólido, não `/95` — ver o comentário completo em
          `ScannerView.tsx`. */}
      {mostrarConfigArea && (
        <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-slate-900 px-6" role="dialog" aria-modal="true" aria-label="Qual área você vai atuar?">
          <div className="w-full max-w-sm text-white">
            <p className="text-lg font-bold text-center">Qual área você vai atuar?</p>
            <p className="text-white/50 text-sm text-center mt-1.5">
              Selecione uma ou mais áreas. Este leitor só vai liberar entrada de ingressos destas áreas. A saída é livre.
            </p>
            <div className="mt-5 space-y-2 max-h-[45vh] overflow-y-auto">
              {subeventosDoEvento.map(s => (
                <label
                  key={s.id}
                  className="flex items-center gap-3 bg-white/5 border border-white/10 rounded-xl px-4 py-3 cursor-pointer hover:bg-white/10 transition-colors"
                >
                  <input
                    type="checkbox"
                    checked={rascunhoAreas.includes(s.id)}
                    onChange={() => setRascunhoAreas(ids => ids.includes(s.id) ? ids.filter(x => x !== s.id) : [...ids, s.id])}
                    className="w-5 h-5 rounded border-white/30 accent-brand-500 shrink-0"
                  />
                  <span className="font-medium">{s.nome}</span>
                </label>
              ))}
            </div>
            <button
              type="button"
              onClick={() => { confirmarAreas(rascunhoAreas); setConfigurandoArea(false) }}
              disabled={!rascunhoAreas.length}
              className="mt-6 w-full rounded-2xl py-4 text-lg font-extrabold text-white bg-brand-500 disabled:opacity-40 active:scale-95 transition-all"
            >
              Confirmar e começar a escanear
            </button>
            {!!subeventoIds.length && (
              <button
                type="button"
                onClick={() => setConfigurandoArea(false)}
                className="mt-3 w-full text-center text-white/50 text-sm font-semibold hover:text-white transition-colors"
              >
                Cancelar
              </button>
            )}
          </div>
        </div>
      )}

      {/*
        * CONFIRMAÇÃO: quem é e o que vai ser registrado — mesmo layout do
        * leitor de QR (`ScannerView.tsx`). SALVAR grava; CANCELAR desiste
        * sem gravar nada.
        */}
      {confirmacao && (() => {
        const r = confirmacao.r
        const ehEntrada = confirmacao.modo === 'entrada'
        const cor = ehEntrada ? 'bg-green-600' : 'bg-blue-600'
        const acao = ehEntrada ? (r.volta ? 'VOLTA AO TRABALHO' : 'ENTRADA') : 'SAÍDA'
        return (
          <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-900/95 px-6" role="dialog" aria-modal="true" aria-label={`Confirmar ${acao}`}>
            <div className="w-full max-w-sm text-center text-white">
              <p className="text-sm font-semibold opacity-70">Confirme o registro</p>
              <span className={`inline-block mt-2 rounded-full px-5 py-2 text-lg font-extrabold tracking-wide ${cor}`}>
                {acao}
              </span>
              {r.funcionario && (
                <>
                  <p className="text-3xl font-extrabold mt-6 leading-tight">{r.funcionario.nome}</p>
                  <p className="text-base opacity-75 mt-1">
                    {[r.funcionario.cargo, r.funcionario.setor].filter(Boolean).join(' · ')}
                  </p>
                </>
              )}
              <p className="text-base mt-4 opacity-90 leading-snug">{r.message}</p>
              {r.aviso && <p className="mt-4 rounded-xl bg-amber-400 text-slate-900 text-sm font-semibold px-3 py-2 leading-snug">⚠ {r.aviso}</p>}

              {r.precisaJustificativaAtraso && (
                <div className="mt-5 text-left">
                  <label className="text-white/80 text-sm font-semibold block mb-1.5">
                    Motivo do atraso *
                  </label>
                  <textarea
                    value={justificativaAtraso}
                    onChange={e => setJustificativaAtraso(e.target.value)}
                    placeholder="Ex: trânsito, ônibus atrasado..."
                    rows={2}
                    className="w-full rounded-xl px-3 py-2 text-sm bg-white/10 border border-white/30 text-white placeholder:text-white/40 outline-none focus:border-white/60"
                  />
                </div>
              )}

              <button
                type="button"
                onClick={confirmar}
                disabled={salvando || (r.precisaJustificativaAtraso && justificativaAtraso.trim().length < 5)}
                className={`mt-8 w-full rounded-2xl py-5 text-xl font-extrabold text-white shadow-lg active:scale-95 transition-all disabled:opacity-50 ${cor}`}
              >
                {salvando
                  ? <span className="inline-flex items-center gap-2"><Loader2 className="w-6 h-6 animate-spin" /> Salvando...</span>
                  : `SALVAR ${ehEntrada ? 'ENTRADA' : 'SAÍDA'}`}
              </button>
              <button
                type="button"
                onClick={cancelar}
                disabled={salvando}
                className="mt-3 w-full rounded-2xl py-4 text-base font-bold text-white border-2 border-white/50 active:scale-95 transition-all disabled:opacity-50"
              >
                CANCELAR
              </button>
            </div>
          </div>
        )
      })()}

      {/* RESULTADO — fica na tela até tocar em "LER O PRÓXIMO" (mesma regra
          do QR: quem opera olha pra pessoa, não pra tela). */}
      {result && visual && (
        <div className={`fixed inset-0 z-50 flex flex-col items-center justify-center ${visual.fundo}`} role="alert" aria-live="assertive">
          <div className="text-white text-center px-8 max-w-lg">
            <div className="text-8xl mb-4 leading-none">{visual.icone}</div>
            <p className="text-4xl font-extrabold tracking-tight">{visual.titulo}</p>
            {result.funcionario && (
              <>
                <p className="text-2xl font-semibold mt-5">{result.funcionario.nome}</p>
                <p className="text-base opacity-75 mt-1">
                  {[result.funcionario.cargo, result.funcionario.setor].filter(Boolean).join(' · ')}
                </p>
              </>
            )}
            <p className="text-lg mt-5 opacity-95 leading-snug">{result.message}</p>
            {result.aviso && <p className="mt-4 rounded-xl bg-amber-400 text-slate-900 text-base font-semibold px-3 py-2 leading-snug">⚠ {result.aviso}</p>}

            {categoria === 'semEntrada' && result.funcionarioId && origemDoResultado ? (
              /* A pessoa não tem entrada: o operador pergunta a hora e registra entrada + saída de uma vez (modal abaixo). */
              <div className="mt-8 space-y-3 max-w-xs mx-auto">
                <button
                  onClick={() => {
                    setHoraDoModal('')
                    setModalEntrada({ origem: origemDoResultado, nome: result.funcionario?.nome ?? 'a pessoa' })
                  }}
                  className="w-full bg-white text-orange-700 font-extrabold text-lg rounded-2xl py-4 shadow-lg active:scale-95 transition-all"
                >
                  REGISTRAR A ENTRADA DELE
                </button>
                <button onClick={voltarAEscanear} className="w-full border-2 border-white/60 text-white font-semibold rounded-2xl py-3">
                  Ler o próximo
                </button>
              </div>
            ) : (
              <button
                onClick={voltarAEscanear}
                className="mt-8 w-full max-w-xs mx-auto block bg-white text-slate-900 font-extrabold text-lg rounded-2xl px-6 py-4 shadow-lg active:scale-95 transition-all"
              >
                LER O PRÓXIMO
              </button>
            )}
            {categoria === 'naoIdentificado' && (
              <button
                onClick={() => aoTrocarParaQr()}
                className="mt-3 flex items-center justify-center gap-1.5 mx-auto text-white/80 text-sm font-semibold rounded-2xl px-5 py-2 active:scale-95 transition-all"
              >
                <QrCode className="w-3.5 h-3.5" /> Resolver agora pelo QR Code
              </button>
            )}
          </div>
        </div>
      )}

      {/*
        * O MODAL DA HORA DA ENTRADA: quem está dando a saída não bateu a entrada — o operador pergunta a hora, informa aqui
        * e o sistema registra a entrada (lançada à mão, com o nome dele) e a saída, as duas de uma vez. Cores fixas: esta
        * tela é escura nos dois temas e o cartão é branco.
        */}
      {modalEntrada && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/90 px-6" role="dialog" aria-modal="true" aria-label="Registrar a entrada">
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl">
            <p className="text-sm font-semibold text-[#64748b]">Registrar a entrada de</p>
            <p className="mt-0.5 text-2xl font-extrabold leading-tight text-[#0f172a]">{modalEntrada.nome}</p>
            <label htmlFor="hora-do-modal-rosto" className="mb-1.5 mt-5 block text-sm font-semibold text-[#334155]">Que horas ela entrou? *</label>
            <CampoHoraDeEntrada id="hora-do-modal-rosto" valor={horaDoModal} aoMudar={setHoraDoModal} autoFocus />
            <p className="mt-2 text-xs leading-snug text-[#64748b]">A entrada fica marcada como lançada à mão, com o seu nome. A saída é registrada agora, na hora de agora.</p>
            <button
              type="button" onClick={registrarEntradaESaida} disabled={gravandoModal || !horaDeEntradaValida(horaDoModal)}
              className="mt-5 w-full rounded-2xl bg-[#2563eb] py-4 text-lg font-extrabold text-white shadow-lg transition-all active:scale-95 disabled:opacity-50"
            >
              {gravandoModal ? <span className="inline-flex items-center gap-2"><Loader2 className="h-5 w-5 animate-spin" /> Registrando...</span> : 'REGISTRAR ENTRADA E SAÍDA'}
            </button>
            <button
              type="button" onClick={() => setModalEntrada(null)} disabled={gravandoModal}
              className="mt-3 w-full rounded-2xl border-2 border-[#cbd5e1] py-3 text-base font-bold text-[#334155] transition-all active:scale-95 disabled:opacity-50"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
