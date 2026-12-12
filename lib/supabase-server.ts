import { createServerClient } from '@supabase/ssr'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { cache } from 'react'
import { ehMaster, podeGerenciarEventos, podeEscanear, podeAcompanhar } from './permissions'
import { diaBRT, periodoDoEvento, somarDias, fimDoTurnoNaMadrugada, type DiaDaJornada } from './janelas'
import { COOKIE_FUNCAO, chaveDaFuncao, type FuncaoDoPerfil } from './funcoes'

export async function createClient() {
  const cookieStore = await cookies()
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (cookiesToSet) => {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            )
          } catch {}
        },
      },
    }
  )
}

export async function getSession() {
  const supabase = await createClient()
  const { data: { session } } = await supabase.auth.getSession()
  return session
}

// Client com service role criado uma única vez (module scope).
// É o ÚNICO caminho de acesso ao banco no servidor: com RLS ligado, as tabelas
// ficam acessíveis somente pela service role. O isolamento por organização é
// garantido no código do servidor (filtros por organizacao_id + getPerfil).
// NUNCA importar isto em componentes de browser ('use client').
export const supabaseAdmin = createAdminClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)
const admin = supabaseAdmin

/**
 * Busca TODAS as linhas de uma consulta, sem o teto de 1000 do PostgREST.
 *
 * Descoberto em 03/09/2026: o Supabase/PostgREST tem um limite de linhas por
 * resposta (`db.max_rows` do projeto, 1000 aqui) que NENHUM `.limit()` do
 * lado do cliente consegue passar — pedir `.limit(20000)` e receber 1000 de
 * volta é esse teto agindo, não um bug de quem escreveu a consulta. Foi o
 * que fez "Funcionários na base" no Painel e a equipe de um evento com mais
 * de 1000 pessoas mostrarem 1000 fixo, escondendo o resto sem avisar —
 * mesma família do bug do teto de 300 em Encontre colaborador, só que este
 * vinha do próprio Supabase, não de um `.limit()` nosso.
 *
 * Só entra aqui quem precisa da LINHA em si — pra somar, agrupar,
 * deduplicar. Se o precisa é só uma contagem, `{ count: 'exact', head: true
 * }` já resolve sem paginar nada (é como `/admin/eventos/[id]` conta
 * "Funcionários do evento" sem cair neste teto).
 *
 * `tetoTotal` é opcional — pra quem quer manter um teto de segurança
 * proposital (ex.: "Encontre colaborador" já tinha um teto por design, não
 * por limitação do Supabase; ele continua existindo, só que agora paginando
 * de verdade até chegar nele, em vez de um `.limit()` que o Supabase ignora
 * acima de 1000).
 */
export async function buscarTudo<T>(
  montarPagina: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  { tamanhoDaPagina = 1000, tetoTotal = Infinity }: { tamanhoDaPagina?: number; tetoTotal?: number } = {},
): Promise<T[]> {
  const tudo: T[] = []
  let de = 0
  while (de < tetoTotal) {
    const ate = Math.min(de + tamanhoDaPagina, tetoTotal) - 1
    const { data, error } = await montarPagina(de, ate)
    if (error) throw new Error(error.message)
    if (!data || !data.length) break
    tudo.push(...data)
    if (data.length < ate - de + 1) break
    de += tamanhoDaPagina
  }
  return tudo
}

// cache() deduplica por requisição: layout e página compartilham o mesmo
// resultado em vez de repetir getUser + select em cada chamada.
export const getPerfil = cache(async () => {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  // Usa service role para bypassar RLS na leitura do perfil
  const { data } = await admin.from('perfis').select('*').eq('id', user.id).single()
  // Conta desativada (Status = Inativo) é tratada como não-logada em todo o app
  if (data && data.ativo === false) return null
  /*
   * Acesso com prazo (hoje só o suporte usa `acesso_expira_em`): passada a
   * data, mesmo tratamento de `ativo = false` — sem isso, um acesso
   * contratado só pro fim de semana do evento continuaria valendo pra
   * sempre, porque ninguém lembra de desligar na segunda-feira.
   */
  if (data?.acesso_expira_em && new Date(data.acesso_expira_em as string) < new Date()) return null
  if (!data) return data

  /*
   * As exceções de permissão da organização, junto do perfil.
   *
   * Vem daqui, e não de cada tela, porque `getPerfil` é `cache()`: uma
   * consulta por requisição, não uma por checagem de permissão. As funções
   * de `lib/permissions.ts` leem `perfil.permissoes` quando recebem o perfil
   * inteiro — ver `AlvoPermissao` lá.
   *
   * TOLERANTE A TUDO: sem a tabela (migração pendente) ou com erro na
   * consulta, o mapa fica vazio e todo papel se comporta como sempre se
   * comportou. Uma falha aqui não pode virar "ninguém pode nada" no meio de
   * um evento.
   */
  /*
   * MAIS DE UMA FUNÇÃO (supabase/upgrade-funcoes-multiplas.sql). A pessoa tem uma
   * função de BASE (`perfis.role`) e, às vezes, extras. Quem escolhe qual está
   * valendo é ela, na foto do usuário (cookie) — e a escolha só vale se ela
   * REALMENTE tiver essa função; senão cai na base. O resto do sistema continua
   * lendo `perfil.role` como sempre: aqui ele já vem como a função ATIVA, então
   * cada checagem de permissão vale pra UMA função só, nunca pra soma das duas.
   *
   * Sem a tabela (migração pendente), a pessoa só tem a base e nada muda.
   */
  const baseOrg = (data.organizacao_id as string | null) ?? null
  const funcoes: FuncaoDoPerfil[] = [
    { role: data.role as string, base: true, organizacaoId: baseOrg, chave: data.role as string },
    ...(await funcoesExtrasDaPessoa(data.id as string)).map(f => ({
      role: f.role, base: false, organizacaoId: f.organizacao_id,
      chave: chaveDaFuncao({ role: f.role, base: false, organizacaoId: f.organizacao_id }),
    })),
  ]
  data.funcoes = funcoes
  data.funcao_base = data.role
  data.funcao_chave = data.role
  if (funcoes.length > 1) {
    const escolhida = (await cookies()).get(COOKIE_FUNCAO)?.value
    // Cookie antigo guarda só o `role`: vale pra primeira função com esse papel.
    const ativa = funcoes.find(f => f.chave === escolhida) ?? funcoes.find(f => f.role === escolhida) ?? funcoes[0]
    data.funcao_chave = ativa.chave
    if (!ativa.base) {
      data.role = ativa.role
      data.organizacao_id = ativa.organizacaoId
    }
    /*
     * O setor aberto agora é coisa do supervisor; nas outras funções ele não existe — INCLUSIVE quando a ativa é a
     * BASE. Achado ao vivo (BOOM RAP, 12/12/2026, Crystal): operadora de portão de base em outra organização, virou
     * supervisora (função extra) e `perfis.fornecedor_id` ficou com o setor dela. No modo operadora, a tela inicial
     * achava esse setor (`meuSetor`) e mandava pra página dele, que recusava a organização: "Página não encontrada"
     * em todo login. O mesmo setor sobrando liberava a importação de planilha dele fora do modo supervisor.
     */
    if (ativa.role !== 'supervisor') data.fornecedor_id = null
  }

  data.permissoes = await excecoesDePermissao(data.organizacao_id as string | null)
  return data
})

/** Sem a tabela, a primeira consulta marca isto e as seguintes nem saem (mesmo cuidado de `excecoesDePermissao`). */
let tabelaDeFuncoesAusente = false

async function funcoesExtrasDaPessoa(perfilId: string): Promise<{ role: string; organizacao_id: string | null }[]> {
  if (tabelaDeFuncoesAusente) return []
  try {
    const { data, error } = await admin.from('perfil_funcoes').select('role, organizacao_id').eq('perfil_id', perfilId)
    if (error) {
      if (/does not exist|schema cache|PGRST205/i.test(`${error.code ?? ''} ${error.message}`)) tabelaDeFuncoesAusente = true
      return []
    }
    return (data ?? []).map(f => ({ role: f.role as string, organizacao_id: (f.organizacao_id as string | null) ?? null }))
  } catch {
    return []
  }
}

/*
 * Uma consulta por requisição já é barata; uma consulta que SEMPRE falha,
 * não. Enquanto a migração não rodar, a primeira tentativa marca isto e as
 * seguintes nem saem — senão toda página do sistema pagaria uma ida ao banco
 * pra receber o mesmo erro, e num dia de evento isso é latência de graça.
 * Reinicia junto com o processo, então rodar a migração passa a valer no
 * próximo deploy (ou na próxima instância fria).
 */
let tabelaDePermissoesAusente = false

async function excecoesDePermissao(organizacaoId: string | null): Promise<Record<string, boolean>> {
  if (tabelaDePermissoesAusente) return {}
  try {
    // Linha da organização E linha da plataforma (organizacao_id nulo).
    const { data, error } = await admin
      .from('permissoes_organizacao')
      .select('organizacao_id, role, chave, permitido')
      .or(organizacaoId ? `organizacao_id.is.null,organizacao_id.eq.${organizacaoId}` : 'organizacao_id.is.null')
    if (error) {
      if (/does not exist|schema cache|PGRST205/i.test(`${error.code ?? ''} ${error.message}`)) {
        tabelaDePermissoesAusente = true
      }
      return {}
    }
    if (!data.length) return {}

    // A da organização ganha da plataforma — por isso as genéricas entram
    // primeiro e as específicas sobrescrevem.
    const mapa: Record<string, boolean> = {}
    for (const linha of data) if (!linha.organizacao_id) mapa[`${linha.role}:${linha.chave}`] = linha.permitido as boolean
    for (const linha of data) if (linha.organizacao_id) mapa[`${linha.role}:${linha.chave}`] = linha.permitido as boolean
    return mapa
  } catch {
    return {}
  }
}

/**
 * Quantas licenças de evento AINDA restam para a organização do usuário.
 * - master: Infinity (sem limite)
 * - admin/gestor: limite_eventos da org menos os eventos já criados
 * - org suspensa ou sem permissão: 0
 */
export async function licencasDeEventoRestantes(perfil: any): Promise<number> {
  if (!perfil) return 0
  if (ehMaster(perfil.role)) return Infinity
  if (!podeGerenciarEventos(perfil) || !perfil.organizacao_id) return 0

  const [{ count }, { data: org }] = await Promise.all([
    admin.from('eventos').select('id', { count: 'exact', head: true }).eq('organizacao_id', perfil.organizacao_id),
    admin.from('organizacoes').select('limite_eventos, ativo').eq('id', perfil.organizacao_id).single(),
  ])
  if (!org || !org.ativo) return 0
  return Math.max(0, org.limite_eventos - (count ?? 0))
}

// ─── Scanner e escopo por SETOR (fornecedor) ──────────────────────────────────
// master  → todos os eventos ativos
// admin/gerente/cliente → eventos ativos da própria organização
// supervisor → apenas o setor (fornecedor) ao qual foi vinculado na criação,
//              e portanto só o evento dono desse setor.

/**
 * O setor (fornecedor) do supervisor logado, com o evento a que pertence.
 * Null se não tiver um setor ATIVO agora.
 *
 * Não trava mais em `role === 'supervisor'` (achado ao vivo, 03/10/2026,
 * caso da Mara Lúcia): alguém cujo papel principal é outro (operador de
 * portão, admin...) pode ter GANHO um vínculo de supervisor sem trocar de
 * papel — "a mesma pessoa pode supervisionar um setor sem perder o acesso
 * que já tem", ver `criarSupervisorOuLanca`. Travar por role deixava esse
 * vínculo invisível pra ela: entrava e o sistema agia como se não tivesse
 * setor nenhum.
 */
export async function meuSetor(perfil: any): Promise<{ id: string; nome: string; evento_id: string; evento_nome: string } | null> {
  if (!perfil || !perfil.fornecedor_id) return null
  const { data } = await admin
    .from('fornecedores')
    .select('id, nome, evento_id, eventos(nome)')
    .eq('id', perfil.fornecedor_id)
    .single()
  if (!data) return null
  return { id: data.id, nome: data.nome, evento_id: data.evento_id, evento_nome: (data.eventos as any)?.nome ?? '' }
}

/**
 * TODOS os setores que esta pessoa supervisiona.
 *
 * `meuSetor` (singular) devolve o que ela está vendo AGORA; esta devolve o
 * cardápio. A diferença é o que permite um login só cobrir vários setores —
 * ver supabase/upgrade-supervisor-multi-setor.sql.
 *
 * NÃO trava mais em `role === 'supervisor'` (achado ao vivo, 03/10/2026,
 * caso da Mara Lúcia: operadora de portão no Henrique e Juliano, ganhou um
 * setor pra supervisionar na Stoked — `criarSupervisorOuLanca` escreve o
 * vínculo em `supervisor_setores` SEM trocar `perfis.role`, de propósito,
 * "pra não perder o acesso que já tem". Travar aqui por role deixava esse
 * vínculo completamente invisível: `app/admin/page.tsx` achava que ela não
 * tinha setor nenhum e mandava pro fluxo errado). Em troca, quem não tem
 * NENHUM vínculo em `supervisor_setores` (a maioria dos outros papéis)
 * continua recebendo `[]`, exatamente como antes — a função só passou a
 * responder pela EXISTÊNCIA do vínculo, não pelo papel principal da conta.
 *
 * Tolerante à migração ainda não aplicada: sem a tabela, cai no setor único
 * de sempre, e o sistema segue funcionando como antes.
 */
export async function meusSetores(perfil: any): Promise<{ id: string; nome: string; evento_id: string }[]> {
  if (!perfil) return []
  // Quem tem MAIS DE UMA função trabalha com UMA por vez (troca de perfil pela foto do usuário): fora do
  // modo supervisor, os vínculos de supervisor não valem — é o que mantém o Encarregado estritamente
  // só-leitura mesmo quando a mesma pessoa também é supervisora. Perfil sem `funcoes` (lido direto do
  // banco) segue como sempre.
  if (Array.isArray(perfil.funcoes) && perfil.funcoes.length > 1 && perfil.role !== 'supervisor') return []

  const { data: vinculos, error } = await admin
    .from('supervisor_setores').select('fornecedor_id').eq('perfil_id', perfil.id)

  const ids = new Set<string>()
  if (!error) for (const v of vinculos ?? []) ids.add(v.fornecedor_id as string)
  // O setor ativo entra sempre: se a migração não rodou, ou se o vínculo se
  // perdeu, o supervisor não pode ficar sem enxergar onde já está.
  if (perfil.fornecedor_id) ids.add(perfil.fornecedor_id as string)
  if (!ids.size) return []

  const { data } = await admin
    .from('fornecedores').select('id, nome, evento_id').in('id', [...ids]).order('nome')
  return (data ?? []).map(f => ({ id: f.id as string, nome: f.nome as string, evento_id: f.evento_id as string }))
}

/**
 * Os setores do supervisor DENTRO DO EVENTO ATUAL — só o que alimenta o
 * dropdown "Meus fornecedores" (`MeusSetores.tsx`).
 *
 * `meusSetores` (acima) continua ampla de propósito: é usada como régua de
 * AUTORIZAÇÃO em ~15 lugares ("este supervisor pode tocar neste fornecedor,
 * mesmo que seja de um evento que não é o aberto agora"). O dropdown é outra
 * coisa — pedido do Juan, 02/10/2026 ("Meus eventos"): trocar de setor pelo
 * menu NUNCA pode pular de evento sem a pessoa escolher isso explicitamente
 * em `/admin/meus-eventos`. Sem este filtro, um supervisor com setor em dois
 * eventos via `supervisor_setores` veria os dois juntos no mesmo menu, e
 * trocar ali já seria trocar de evento sem perceber.
 *
 * Não trava mais em `role === 'supervisor'` (achado ao vivo, 05/10/2026,
 * caso da Mara Lúcia, mesmo raciocínio de `meuSetor`/`meusSetores`): quem
 * tem outro papel principal mas GANHOU um vínculo de supervisor também
 * precisa do dropdown funcionando depois de entrar no evento por
 * `entrarNoEventoSupervisor`.
 */
export async function meusSetoresDoEventoAtual(perfil: any): Promise<{ id: string; nome: string; evento_id: string }[]> {
  if (!perfil || !perfil.fornecedor_id) return []
  const { data: atual } = await admin.from('fornecedores').select('evento_id').eq('id', perfil.fornecedor_id).maybeSingle()
  const eventoAtualId = (atual as { evento_id?: string } | null)?.evento_id
  if (!eventoAtualId) return []

  const todos = await meusSetores(perfil)
  return todos.filter(s => s.evento_id === eventoAtualId)
}

/**
 * Junta a ÁREA (subevento — o "Subgrupo" da credencial) a cada setor da lista.
 *
 * É o que deixa o supervisor com setores em várias áreas do mesmo evento
 * escolher "Camarote → Bar" e "Arquibancada → Bar" sem confundir os dois
 * (pedido do Juan, 06/10/2026). Consulta à parte e tolerante: sem subeventos
 * (ou migração pendente), `area` fica nula e tudo aparece como sempre.
 */
export async function comArea<T extends { id: string }>(setores: T[]): Promise<(T & { area: string | null })[]> {
  if (!setores.length) return []
  try {
    const { data } = await admin
      .from('fornecedores').select('id, subeventos(nome)').in('id', setores.map(s => s.id))
    const area = new Map((data ?? []).map(f => [
      f.id as string, (f.subeventos as unknown as { nome?: string } | null)?.nome ?? null,
    ]))
    // Ordena por área (sem área por último) mantendo a ordem de quem chamou
    // dentro de cada uma — a lista sai pronta pra agrupar.
    return setores.map(s => ({ ...s, area: area.get(s.id) ?? null }))
      .sort((a, b) => (a.area === null ? 1 : 0) - (b.area === null ? 1 : 0) || (a.area ?? '').localeCompare(b.area ?? '', 'pt-BR'))
  } catch {
    return setores.map(s => ({ ...s, area: null }))
  }
}

/** Lista {id, nome} dos eventos que o usuário tem permissão de escanear. */
/** Os eventos que este usuário pode operar no portão — só os acontecendo hoje. */
export async function eventosEscaneaveis(perfil: Parameters<typeof eventosEscaneaveisSemData>[0]): Promise<{ id: string; nome: string }[]> {
  const candidatos = await eventosEscaneaveisSemData(perfil)
  const hoje = await eventosAcontecendoHoje(candidatos.map(e => e.id))
  return candidatos.filter(e => hoje.has(e.id))
}

export async function eventosEscaneaveisSemData(perfil: any): Promise<{ id: string; nome: string }[]> {
  if (!perfil || !podeAcompanhar(perfil)) return []

  /*
   * Totem preso a UM evento (pedido do Juan, 29/09/2026) — antes de
   * qualquer outra régua de papel. Sem isto, uma organização que roda dois
   * eventos no mesmo dia mostrava os dois no seletor do mesmo tablet físico,
   * com risco real de escolher o errado. `evento_fixo_id` só existe em
   * totens criados depois desta mudança (`criarTotem`) — sem ele, segue a
   * régua de sempre, abaixo.
   */
  if (perfil.evento_fixo_id) {
    const { data: evento } = await admin.from('eventos').select('id, nome, ativo').eq('id', perfil.evento_fixo_id).maybeSingle()
    return evento?.ativo ? [{ id: evento.id, nome: evento.nome }] : []
  }

  if (ehMaster(perfil.role)) {
    const { data } = await admin
      .from('eventos')
      .select('id, nome')
      .eq('ativo', true)
      .order('data_inicio', { ascending: false })
    return data ?? []
  }

  if (perfil.role === 'supervisor') {
    const setor = await meuSetor(perfil)
    if (!setor) return []
    const { data: evento } = await admin.from('eventos').select('id, nome, ativo').eq('id', setor.evento_id).single()
    return evento?.ativo ? [{ id: evento.id, nome: evento.nome }] : []
  }

  // admin / gerente / cliente → eventos ativos da própria organização; operador → de todas em que opera o portão
  const orgs = [...organizacoesDoOperador(perfil)]
  if (!orgs.length) return []
  const { data } = await admin
    .from('eventos')
    .select('id, nome')
    .eq('ativo', true)
    .in('organizacao_id', orgs)
    .order('data_inicio', { ascending: false })
  // Operador de portão: só o que ainda não terminou (ver `eventosAindaVigentes`).
  if (perfil.role !== 'operador_portao') return data ?? []
  const vigentes = await eventosAindaVigentes((data ?? []).map(e => e.id as string))
  return (data ?? []).filter(e => vigentes.has(e.id as string))
}

/** Este usuário pode escanear ESTE evento? (checa o setor do supervisor / org do admin) */
/**
 * Destes eventos, quais estão ACONTECENDO HOJE (Brasília): ativos e com hoje
 * dentro do período (`data_inicio`..`data_fim`) ou marcado como dia de
 * trabalho (montagem/desmontagem, em `jornada_dias`).
 *
 * É a régua do PORTÃO (pedido do Juan, 25/09/2026): quem opera a entrada do
 * Pontal Weekend buscou um CPF e achou a pessoa num evento "ativo" de datas
 * erradas — e a tela tratou como alguém credenciado. O operador de portão não
 * é amarrado a um evento (só à organização); o que diz em qual evento ele
 * está trabalhando é o evento que está acontecendo.
 */
export async function eventosAcontecendoHoje(
  eventoIds: string[],
  /** Outro dia em vez de hoje — a leitura guardada sem internet confere o dia em que foi lida. */
  dia: string = diaBRT(),
): Promise<Set<string>> {
  const ids = [...new Set(eventoIds.filter(Boolean))]
  if (!ids.length) return new Set()
  const hoje = dia
  const [{ data: eventos }, { data: diasHoje }] = await Promise.all([
    admin.from('eventos').select('id, ativo, data_inicio, data_fim').in('id', ids),
    admin.from('jornada_dias').select('evento_id').in('evento_id', ids).eq('data', hoje).eq('cancelado', false),
  ])
  const comDiaHoje = new Set((diasHoje ?? []).map(d => d.evento_id as string))
  const acontecendo = new Set<string>()
  for (const e of eventos ?? []) {
    if (e.ativo === false) continue
    const periodo = periodoDoEvento(e as { data_inicio: string | null; data_fim: string | null })
    const noPeriodo = !!periodo && hoje >= periodo.primeiro && hoje <= periodo.ultimo
    if (noPeriodo || comDiaHoje.has(e.id as string)) acontecendo.add(e.id as string)
  }
  return acontecendo
}

/**
 * Os eventos que AINDA VALEM pro operador de portão: ativos e que não terminaram (o último dia de operação — da
 * escala, ou o `data_fim` — é hoje ou depois). Achado do Juan (14/10/2026): o operador que trabalhou no VITAL
 * continuava vendo o VITAL (acabou 13/10, mas segue "ativo" no cadastro) e, em Registrar ponto e no seletor do topo,
 * até eventos inativos. Até as 6h, o dia de ontem ainda vale — o turno da última noite vira a madrugada (e o scanner
 * usa esta mesma lista: quem sai às 3h da manhã do último show ainda precisa do evento).
 */
export async function eventosAindaVigentes(eventoIds: string[]): Promise<Set<string>> {
  const ids = [...new Set(eventoIds.filter(Boolean))]
  if (!ids.length) return new Set()
  const agoraBRT = new Date(Date.now() - 3 * 3600_000)
  const limite = agoraBRT.getUTCHours() < 6 ? new Date(agoraBRT.getTime() - 24 * 3600_000).toISOString().slice(0, 10) : diaBRT()
  const [{ data: eventos }, { data: dias }] = await Promise.all([
    admin.from('eventos').select('id, ativo, data_inicio, data_fim').in('id', ids),
    admin.from('jornada_dias').select('evento_id').in('evento_id', ids).gte('data', limite).eq('cancelado', false),
  ])
  const comDiaPelaFrente = new Set((dias ?? []).map(d => d.evento_id as string))
  const vigentes = new Set<string>()
  for (const e of eventos ?? []) {
    if (e.ativo === false) continue
    const periodo = periodoDoEvento(e as { data_inicio: string | null; data_fim: string | null })
    if (comDiaPelaFrente.has(e.id as string) || (!!periodo && periodo.ultimo >= limite)) vigentes.add(e.id as string)
  }
  return vigentes
}

/**
 * A que DIA DE TRABALHO pertence o que acontece agora neste evento — o
 * "hoje" da operação, que nem sempre é o dia do calendário.
 *
 * Se o turno de ONTEM vira a madrugada e ainda não acabou (ver
 * `fimDoTurnoNaMadrugada`), agora ainda é ontem: a entrada de quem chega à
 * 01:00, a leitura dupla na despedida às 05:00 e o registro assistido das
 * 02:00 ficam todos na noite certa. Fora disso — o caso de quase todo evento
 * — é simplesmente o dia do calendário, como sempre foi.
 *
 * Nunca lança: se a consulta falhar, devolve o dia do calendário (o
 * comportamento de antes), porque isto roda no meio da leitura do portão.
 */
export async function diaDoTurno(eventoId: string, agora: Date = new Date()): Promise<string> {
  const hoje = diaBRT(agora)
  if (!eventoId) return hoje
  try {
    const ontem = somarDias(hoje, -1)
    const [{ data: evento }, { data: dias }] = await Promise.all([
      admin.from('eventos').select('data_inicio, data_fim, janela_fim_inicio, janela_fim_fim').eq('id', eventoId).maybeSingle(),
      admin.from('jornada_dias').select('tipo, cancelado, saida_inicio, saida_fim')
        .eq('evento_id', eventoId).eq('data', ontem).order('turno').limit(1),
    ])
    if (!evento) return hoje
    // Sem linha de jornada, o dia de início do evento continua sendo principal
    // (mesma rede de segurança de `diaDeTrabalho`).
    const dia: DiaDaJornada | null = (dias?.[0] as DiaDaJornada | undefined)
      ?? (evento.data_inicio && diaBRT(evento.data_inicio) === ontem ? { tipo: 'principal' } : null)
    const fim = fimDoTurnoNaMadrugada(evento, dia, ontem)
    return fim && agora.getTime() < new Date(fim).getTime() ? ontem : hoje
  } catch (e) {
    console.error('[diaDoTurno] falhou; usando o dia do calendário', e)
    return hoje
  }
}

/**
 * As organizações em que esta pessoa opera o PORTÃO — a de base e as que ganhou como função extra (Juan, 09/10/2026:
 * "as pessoas podem sim trabalhar em mais de um evento, de organizações diferentes... precisa ser resolvido pra não
 * acontecer com casos futuros"). Só vale pra quem está como operador: pros outros papéis é só a organização da conta,
 * como sempre. Assim a Gestora da Fatto que também é da Navista lê o QR do evento da Navista sem trocar de perfil.
 */
export function organizacoesDoOperador(perfil: any): Set<string> {
  const orgs = new Set<string>()
  if (perfil?.organizacao_id) orgs.add(perfil.organizacao_id as string)
  if (perfil?.role === 'operador_portao') {
    for (const f of (perfil.funcoes ?? []) as { role: string; organizacaoId: string | null }[]) {
      if (f.role === 'operador_portao' && f.organizacaoId) orgs.add(f.organizacaoId)
    }
  }
  return orgs
}

/**
 * É a organização desta pessoa? Pros outros papéis é EXATAMENTE a comparação de sempre (`evento.organizacao_id ===
 * perfil.organizacao_id`); só o operador ganha as outras organizações em que opera o portão.
 */
export function ehDaOrganizacaoDoPerfil(perfil: any, organizacaoId: string | null | undefined): boolean {
  if ((organizacaoId ?? null) === (perfil?.organizacao_id ?? null)) return true
  return !!organizacaoId && perfil?.role === 'operador_portao' && organizacoesDoOperador(perfil).has(organizacaoId)
}

export async function podeEscanearEvento(perfil: any, eventoId: string, dia?: string): Promise<boolean> {
  if (!perfil || !podeEscanear(perfil)) return false
  // Portão só opera evento que está acontecendo hoje — vale até pro master. (`dia`: o da leitura guardada sem internet.)
  if (!(await eventosAcontecendoHoje([eventoId], dia)).has(eventoId)) return false
  if (ehMaster(perfil.role)) return true

  if (perfil.role === 'supervisor') {
    const setor = await meuSetor(perfil)
    return setor?.evento_id === eventoId
  }

  // admin / gerente / cliente → evento tem que ser da própria organização; operador → de qualquer uma em que opera
  const { data: evento } = await admin
    .from('eventos')
    .select('organizacao_id')
    .eq('id', eventoId)
    .single()
  return !!evento && !!evento.organizacao_id && ehDaOrganizacaoDoPerfil(perfil, evento.organizacao_id as string | null)
}
