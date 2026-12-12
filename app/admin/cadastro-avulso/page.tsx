import { notFound, redirect } from 'next/navigation'
import Link from 'next/link'
import { UserPlus, CalendarDays } from 'lucide-react'

import { getPerfil, ehDaOrganizacaoDoPerfil, supabaseAdmin as supabase } from '@/lib/supabase-server'
import { podeCadastrarAvulso, veTodosEventos } from '@/lib/permissions'
import { suporteTemEscopo } from '@/lib/suporte'
import EscolherEvento, { eventosQuePossoAbrir } from '../EscolherEvento'
import CadastroAvulsoForm from './CadastroAvulsoForm'
import { PageHeader } from '@/components/ui/Superficie'

export const revalidate = 0

/**
 * Cadastro avulso na portaria (Juan, 12/12/2026) — quem chegou sem equipe é cadastrado ali mesmo pelo operador de
 * portão: entra aprovado e recebe a credencial no WhatsApp. Pede o EVENTO primeiro, como o Registrar ponto. As regras
 * estão em lib/actions-avulso.ts.
 */
export default async function CadastroAvulsoPage({ searchParams }: { searchParams: Promise<{ evento?: string }> }) {
  const perfil = await getPerfil()
  if (!perfil) redirect('/login')
  if (!podeCadastrarAvulso(perfil)) redirect('/admin')

  const { evento: eventoParam } = await searchParams
  if (!eventoParam) {
    const eventos = (await eventosQuePossoAbrir()).filter(e => e.ativo)
    return (
      <div className="max-w-xl mx-auto space-y-5">
        <PageHeader titulo="Cadastro avulso" descricao="Escolha o evento em que a pessoa vai trabalhar" />
        <EscolherEvento
          eventos={eventos}
          href={id => `/admin/cadastro-avulso?evento=${id}`}
          icone={<UserPlus className="w-3.5 h-3.5" />}
          titulo="Em qual evento?"
          descricao="Para quem chegou sem equipe: entra aprovado e recebe a credencial no WhatsApp"
          vazio={{ titulo: 'Nenhum evento ativo', descricao: 'O cadastro avulso fica disponível nos eventos ativos.' }}
          mostrarOrganizacao={veTodosEventos(perfil)}
        />
      </div>
    )
  }

  const { data: evento } = await supabase.from('eventos').select('id, nome, organizacao_id, ativo').eq('id', eventoParam).maybeSingle()
  if (!evento) notFound()
  if (perfil.role === 'suporte') {
    if (!(await suporteTemEscopo(perfil.id, { eventoId: evento.id, organizacaoId: evento.organizacao_id ?? undefined }))) notFound()
  } else if (!veTodosEventos(perfil) && !ehDaOrganizacaoDoPerfil(perfil, evento.organizacao_id)) {
    notFound()
  }

  return (
    <div className="max-w-xl mx-auto space-y-5">
      <PageHeader
        titulo="Cadastro avulso"
        descricao={`${evento.nome} — para quem chegou sem equipe`}
        acoes={
          <Link href="/admin/cadastro-avulso" className="btn btn-secundario">
            <CalendarDays className="w-3.5 h-3.5 shrink-0" /> Trocar de evento
          </Link>
        }
      />
      {evento.ativo === false
        ? <p className="text-slate-500 text-sm">Este evento já foi encerrado.</p>
        : <CadastroAvulsoForm eventoId={evento.id} />}
    </div>
  )
}
