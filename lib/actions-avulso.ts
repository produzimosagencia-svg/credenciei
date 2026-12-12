'use server'
import { after } from 'next/server'
import { revalidatePath } from 'next/cache'
import { getPerfil, supabaseAdmin, ehDaOrganizacaoDoPerfil } from './supabase-server'
import { podeCadastrarAvulso, veTodosEventos } from './permissions'
import { suporteTemEscopo } from './suporte'
import { motivoCadastroTravado, cpfEstaBloqueado, sincronizarFuncionarioNaPlanilha } from './internos-servidor'
import { agendarBoasVindasFuncionario, enviarMensagemAgora, sincronizarAgendamentos } from './mensagens'
import { garantirAbaFornecedor } from './google-sheets'
import { registrarAuditoria } from './auditoria'
import { fichaQueImpedeCadastro } from './ficha-no-evento'
import { validarCpf, formatCpf, titleCaseNome } from './format'
import { telefoneValido } from './telefone'
import { grafiaDaCidade } from './cidades'
import { mensagemAmigavel } from './erros'

/*
 * CADASTRO AVULSO NA PORTARIA (Juan, 12/12/2026, BOOM RAP): chega gente sem equipe nenhuma ("me cadastrei"), e o Juan
 * não está na portaria pra resolver. O operador de portão cadastra ali mesmo: empresa, CPF, nome, telefone e cidade.
 * A pessoa entra APROVADA e o link da credencial vai na hora pro WhatsApp dela.
 *
 * Para onde vai: um setor próprio do evento, "CADASTRO AVULSO", criado no primeiro uso, SEM link público (ninguém se
 * cadastra nele sozinho). A empresa que a pessoa disse fica em `funcionarios.empresa` — quem administra move depois
 * para a equipe certa, se quiser. Não cai direto na equipe da empresa digitada de propósito: lá ela passaria por cima
 * da aprovação do supervisor.
 *
 * Mesmas conferências do cadastro de sempre: um CPF por evento, CPF bloqueado, cadastro travado (a trava vale pra
 * tudo — regra do Juan, 09/10/2026), nome/CPF/telefone obrigatórios.
 */

// Não exportado: arquivo 'use server' só exporta funções assíncronas.
const NOME_SETOR_AVULSO = 'CADASTRO AVULSO'

type Perfil = NonNullable<Awaited<ReturnType<typeof getPerfil>>>
type Evento = { id: string; nome: string; organizacao_id: string | null; ativo: boolean | null; spreadsheet_id: string | null }

/** Quem pode, e neste evento. Devolve o evento ou a frase do erro. */
async function eventoDoOperador(perfil: Perfil | null, eventoId: string): Promise<{ evento: Evento } | { erro: string }> {
  if (!perfil || !podeCadastrarAvulso(perfil)) return { erro: 'Seu acesso não faz cadastro avulso.' }
  const { data: evento } = await supabaseAdmin
    .from('eventos').select('id, nome, organizacao_id, ativo, spreadsheet_id').eq('id', eventoId).maybeSingle()
  if (!evento) return { erro: 'Evento não encontrado.' }
  if (perfil.role === 'suporte') {
    if (!(await suporteTemEscopo(perfil.id, { eventoId, organizacaoId: evento.organizacao_id ?? undefined }))) {
      return { erro: 'Este evento não está no seu escopo de atendimento.' }
    }
  } else if (!veTodosEventos(perfil) && !ehDaOrganizacaoDoPerfil(perfil, evento.organizacao_id)) {
    return { erro: 'Este evento é de outra organização.' }
  }
  if (evento.ativo === false) return { erro: 'Este evento já foi encerrado.' }
  return { evento: evento as Evento }
}

/** O setor "CADASTRO AVULSO" do evento — cria no primeiro uso, sem link público. */
async function setorAvulsoDoEvento(evento: Evento): Promise<{ id: string; nome: string }> {
  const buscar = () => supabaseAdmin
    .from('fornecedores').select('id, nome').eq('evento_id', evento.id).eq('nome', NOME_SETOR_AVULSO)
    .order('created_at', { ascending: true }).limit(1)
  const { data: existente } = await buscar()
  if (existente?.[0]) return existente[0] as { id: string; nome: string }

  const { data: novo, error } = await supabaseAdmin.from('fornecedores')
    .insert([{ evento_id: evento.id, nome: NOME_SETOR_AVULSO, valor_combinado: null, quantidade_estimada: null }])
    .select('id, nome').single()
  if (error || !novo) throw new Error(mensagemAmigavel(error))
  // Sem link público: só o operador cadastra aqui. Coluna tolerante — sem ela, segue.
  await supabaseAdmin.from('fornecedores').update({ link_ativo: false }).eq('id', novo.id).then(() => {}, () => {})

  // Dois operadores no mesmo segundo: fica o mais antigo, e o recém-criado (vazio) sai.
  const { data: primeiro } = await buscar()
  if (primeiro?.[0] && primeiro[0].id !== novo.id) {
    await supabaseAdmin.from('fornecedores').delete().eq('id', novo.id)
    return primeiro[0] as { id: string; nome: string }
  }
  if (evento.spreadsheet_id) {
    const planilha = evento.spreadsheet_id
    after(() => garantirAbaFornecedor(planilha, NOME_SETOR_AVULSO).catch(e => console.error('[avulso] aba da planilha', e)))
  }
  return novo as { id: string; nome: string }
}

export type ConsultaAvulso =
  | { tipo: 'invalido' }
  | { tipo: 'ja_no_evento'; nome: string; setor: string; pendente: boolean; baixa: boolean }
  | { tipo: 'bloqueado' }
  | { tipo: 'novo'; anterior: { nome: string; telefone: string; cidade: string; empresa: string } | null }

/**
 * Ao completar o CPF: a pessoa JÁ está neste evento? (aí não se cadastra de novo — o operador vê onde ela está).
 * Senão, o cadastro mais recente dela na organização preenche o resto, como no formulário público.
 */
export async function consultarCpfAvulso(eventoId: string, cpfBruto: string): Promise<ConsultaAvulso | { erro: string }> {
  const acesso = await eventoDoOperador(await getPerfil(), eventoId)
  if ('erro' in acesso) return { erro: acesso.erro }
  const cpf = String(cpfBruto ?? '').replace(/\D/g, '')
  if (!validarCpf(cpf)) return { tipo: 'invalido' }

  const { data: fichas } = await supabaseAdmin
    .from('funcionarios')
    .select('id, nome, fornecedor_id, status_credenciamento, descredenciado_em, fornecedores!inner(evento_id, nome)')
    .eq('cpf', cpf)
    .eq('fornecedores.evento_id', eventoId)
    .limit(20)
  const ficha = fichaQueImpedeCadastro(fichas, null)
  if (ficha) {
    return {
      tipo: 'ja_no_evento',
      nome: ficha.nome as string,
      setor: ((ficha.fornecedores as unknown as { nome?: string } | null)?.nome ?? '').trim(),
      pendente: ficha.status_credenciamento === 'pendente',
      baixa: !!ficha.descredenciado_em,
    }
  }
  if (await cpfEstaBloqueado(eventoId, cpf, null)) return { tipo: 'bloqueado' }

  let anterior: { nome: string; telefone: string; cidade: string; empresa: string } | null = null
  if (acesso.evento.organizacao_id) {
    const { data } = await supabaseAdmin
      .from('funcionarios')
      .select('nome, telefone, cidade, empresa, created_at, fornecedores!inner(eventos!inner(organizacao_id))')
      .eq('cpf', cpf)
      .eq('fornecedores.eventos.organizacao_id', acesso.evento.organizacao_id)
      .order('created_at', { ascending: false })
      .limit(1)
    const f = data?.[0]
    if (f) anterior = { nome: f.nome ?? '', telefone: f.telefone ?? '', cidade: f.cidade ?? '', empresa: f.empresa ?? '' }
  }
  return { tipo: 'novo', anterior }
}

export type ResultadoAvulso =
  | { ok: true; nome: string; telefone: string; qrToken: string; mensagemEnviada: boolean }
  | { ok: false; erro: string }

export async function cadastrarAvulso(eventoId: string, dados: {
  empresa: string; cpf: string; nome: string; telefone: string; cidade: string; funcao?: string
}): Promise<ResultadoAvulso> {
  try {
    const perfil = await getPerfil()
    const acesso = await eventoDoOperador(perfil, eventoId)
    if ('erro' in acesso) return { ok: false, erro: acesso.erro }
    const { evento } = acesso

    const empresa = String(dados.empresa ?? '').replace(/\s+/g, ' ').trim()
    const cpf = String(dados.cpf ?? '').replace(/\D/g, '')
    const nome = titleCaseNome(String(dados.nome ?? '').replace(/\s+/g, ' ').trim())
    const telefone = String(dados.telefone ?? '').replace(/\D/g, '')
    const cidade = grafiaDaCidade(String(dados.cidade ?? '').trim())
    const funcao = String(dados.funcao ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)

    if (empresa.length < 2) return { ok: false, erro: 'Informe a empresa em que a pessoa trabalha.' }
    if (!validarCpf(cpf)) return { ok: false, erro: 'CPF inválido. Confira os 11 dígitos.' }
    if (nome.length < 2 || nome.length > 120) return { ok: false, erro: 'Informe o nome completo.' }
    if (!telefoneValido(telefone)) return { ok: false, erro: 'Informe o WhatsApp com DDD — é por ele que a credencial chega.' }
    if (cidade.length < 2) return { ok: false, erro: 'Informe a cidade onde a pessoa mora.' }

    const travado = await motivoCadastroTravado(eventoId)
    if (travado) return { ok: false, erro: travado }

    const { data: fichas } = await supabaseAdmin
      .from('funcionarios')
      .select('id, fornecedor_id, descredenciado_em, fornecedores!inner(evento_id, nome)')
      .eq('cpf', cpf)
      .eq('fornecedores.evento_id', eventoId)
      .limit(20)
    const ja = fichaQueImpedeCadastro(fichas, null)
    if (ja) {
      const onde = ((ja.fornecedores as unknown as { nome?: string } | null)?.nome ?? '').trim()
      return { ok: false, erro: `Esta pessoa já está cadastrada neste evento${onde ? `, na equipe ${onde}` : ''}. Não precisa cadastrar de novo.` }
    }
    if (await cpfEstaBloqueado(eventoId, cpf, null)) {
      return { ok: false, erro: 'Este CPF está bloqueado neste evento. Não libere a entrada — fale com a organização.' }
    }

    const setor = await setorAvulsoDoEvento(evento)
    const { data: novo, error } = await supabaseAdmin.from('funcionarios').insert([{
      fornecedor_id: setor.id,
      nome,
      cpf,
      telefone,
      empresa,
      cidade,
      cargo: funcao,
      ativo: true,
      origem: 'portaria', // entra na contagem "pela portaria" da tela do evento
    }]).select('id, qr_token').single()
    if (error || !novo) return { ok: false, erro: mensagemAmigavel(error) }
    return await depoisDeCadastrar(perfil!, evento, setor, novo as { id: string; qr_token: string }, { nome, cpf, telefone, empresa })
  } catch (e) {
    return { ok: false, erro: mensagemAmigavel(e) }
  }
}

async function depoisDeCadastrar(
  perfil: Perfil, evento: Evento, setor: { id: string; nome: string }, novo: { id: string; qr_token: string },
  p: { nome: string; cpf: string; telefone: string; empresa: string },
): Promise<ResultadoAvulso> {
  // A credencial vai na hora — quem está na fila do portão não pode esperar o próximo ciclo da fila (~1 min).
  let mensagemEnviada = false
  try {
    await agendarBoasVindasFuncionario({ eventoId: evento.id, funcionarioId: novo.id, telefone: p.telefone })
    const { data: msg } = await supabaseAdmin.from('mensagens_agendadas').select('id')
      .eq('funcionario_id', novo.id).eq('tipo', 'boas_vindas_funcionario').eq('status', 'pendente').limit(1)
    mensagemEnviada = !!msg?.[0]
    if (msg?.[0]) {
      const id = msg[0].id as string
      after(() => enviarMensagemAgora(id).catch(e => console.error('[avulso] envio imediato', e)))
    }
  } catch (e) {
    console.error('[avulso] boas-vindas não agendada', e)
  }

  after(() => sincronizarFuncionarioNaPlanilha(novo.id).catch(console.error))
  after(() => sincronizarAgendamentos(evento.id).catch(console.error))
  after(() => registrarAuditoria({
    perfil, acao: 'CADASTRO_FUNCIONARIO', campoAlterado: 'Cadastro avulso na portaria',
    valorNovo: `${p.nome} — CPF ${formatCpf(p.cpf)} — empresa ${p.empresa} (em ${setor.nome})`.slice(0, 480),
    funcionarioId: novo.id, eventoId: evento.id, organizacaoId: evento.organizacao_id ?? undefined,
  }))
  revalidatePath(`/admin/eventos/${evento.id}`)
  return { ok: true, nome: p.nome, telefone: p.telefone, qrToken: novo.qr_token, mensagemEnviada }
}
