import { redirect } from 'next/navigation'
import { QrCode } from 'lucide-react'
import { getPerfil, eventosEscaneaveis, supabaseAdmin } from '@/lib/supabase-server'
import { podeEscanear, ehMaster } from '@/lib/permissions'
import { PageHeader, Secao, EmptyState } from '@/components/ui/Superficie'
import ScannerRouter from '@/app/scan/ScannerRouter'
import { eventosComAreaNoScanner, eventosComLocalNoMapa } from '@/lib/internos-servidor'

export const revalidate = 0

/**
 * O mesmo scanner do portão (`/scan`), só que DENTRO do painel, com o menu do
 * lado — pedido do Juan (25/09/2026): admin e supervisor escaneiam sem sair
 * do sistema. O operador de portão continua na tela cheia de `/scan`, que é
 * o posto de trabalho dele no celular.
 *
 * Mesmas regras de `/scan`: só eventos acontecendo hoje (`eventosEscaneaveis`),
 * e o servidor confere tudo de novo a cada leitura — o supervisor só registra
 * a própria equipe (ver `registrarPresencaQR`).
 */
export default async function ScannerNoPainelPage({
  searchParams,
}: {
  searchParams: Promise<{ evento?: string }>
}) {
  const [{ evento }, perfil] = await Promise.all([searchParams, getPerfil()])
  if (!perfil) redirect('/login')
  if (!podeEscanear(perfil)) redirect('/admin')

  const eventos = await eventosEscaneaveis(perfil)
  const descricao = perfil.role === 'supervisor'
    ? 'Leia o QR (ou o rosto, se o evento usar biometria) de quem é da sua equipe — entrada e saída.'
    : 'Leia o QR (ou o rosto, se o evento usar biometria) da credencial, ou do veículo — entrada e saída.'

  // Mesma consulta tolerante de `/scan` — ver o comentário lá.
  let metodosPorEvento: Record<string, string> = {}
  if (eventos.length) {
    try {
      const { data, error } = await supabaseAdmin
        .from('eventos').select('id, metodo_identificacao').in('id', eventos.map(e => e.id))
      if (!error && data) {
        metodosPorEvento = Object.fromEntries(data.map(e => [e.id as string, (e.metodo_identificacao as string) ?? 'qr']))
      }
    } catch { /* biometria ainda não migrada — todo evento fica 'qr' */ }
  }

  // Subeventos de cada evento (Vital, 30/09/2026) — mesma consulta tolerante.
  let subeventosPorEvento: Record<string, { id: string; nome: string }[]> = {}
  if (eventos.length) {
    try {
      const { data, error } = await supabaseAdmin
        .from('subeventos').select('id, nome, evento_id').in('evento_id', eventos.map(e => e.id))
      if (!error && data) {
        subeventosPorEvento = {}
        for (const s of data) {
          const lista = (subeventosPorEvento[s.evento_id as string] ??= [])
          lista.push({ id: s.id as string, nome: s.nome as string })
        }
      }
    } catch { /* subeventos ainda não migrado — nenhum evento mostra seletor */ }
    // Seleção de área no leitor é uma funcionalidade da organização (desligada por padrão): sem ela, nenhum evento pergunta área.
    const comArea = await eventosComAreaNoScanner(eventos.map(e => e.id))
    for (const id of Object.keys(subeventosPorEvento)) if (!comArea.has(id)) delete subeventosPorEvento[id]
  }
  // Só evento com local no mapa exige a localização do operador (ver `eventosComLocalNoMapa`).
  const eventosComLocal = [...await eventosComLocalNoMapa(eventos.map(e => e.id))]

  return (
    <div className="space-y-5">
      <PageHeader titulo="Scanner" descricao={descricao} />
      {!eventos.length ? (
        <Secao>
          <EmptyState
            icone={<QrCode className="w-8 h-8" />}
            titulo="Nenhum evento acontecendo hoje"
            descricao="O scanner só abre no dia do evento (ou num dia de montagem e desmontagem)."
          />
        </Secao>
      ) : (
        <ScannerRouter
          eventos={eventos}
          initialEventoId={evento}
          metodosPorEvento={metodosPorEvento}
          subeventosPorEvento={subeventosPorEvento}
          portaoNome={(perfil as { portao_nome?: string | null }).portao_nome ?? null}
          ehMasterOperador={ehMaster(perfil.role)}
          eventosComLocal={eventosComLocal}
          noPainel
        />
      )}
    </div>
  )
}
