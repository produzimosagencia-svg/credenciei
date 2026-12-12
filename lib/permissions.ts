// Hierarquia de papéis do sistema (SaaS multi-organização):
//   master          → dono da plataforma. Enxerga e gerencia TODAS as
//                      organizações, todos os eventos e cria os admins.
//                      organizacao_id = null.
//   admin           → dono de UMA organização. Enxerga apenas os dados da
//                      própria organização (eventos.organizacao_id =
//                      perfil.organizacao_id). Cria a equipe (supervisores)
//                      e eventos até o limite da org. NÃO pode excluir
//                      eventos (só o master exclui).
//   supervisor      → vinculado a UM setor (fornecedor) específico via
//                      perfis.fornecedor_id. Gerencia a equipe daquele setor
//                      — nunca vê outros setores/eventos/organização.
//   operador_portao → vinculado ao EVENTO inteiro (fornecedor_id nulo), não
//                      a um setor. Só lê QR e registra ponto manual — nunca
//                      gerencia evento, equipe ou usuários. É o papel de
//                      quem opera fisicamente o credenciamento sem precisar
//                      de senha de admin.
//   suporte         → gente CONTRATADA pro dia do evento, pra resolver
//                      problema de operação (CPF errado, setor errado, ponto
//                      que não bateu, supervisor sem senha) sem ser dono da
//                      conta. Vinculado a organizações e/ou eventos
//                      específicos via `suporte_escopo` (nunca a organização
//                      inteira do sistema, como o master) e pode ter
//                      `perfis.acesso_expira_em` — passada a data, o acesso
//                      para de funcionar sozinho. Corrige a operação; nunca
//                      administra: não exclui, não mexe em financeiro, não
//                      cria admin, não dispara WhatsApp em massa. Ver
//                      supabase/upgrade-suporte.sql e lib/suporte.ts.
//
// Papéis legados ('gerente', 'cliente') continuam válidos no banco, mas não
// são mais oferecidos na UI. Tratamos 'gerente' como equivalente a admin.

export type Role = 'master' | 'admin' | 'supervisor' | 'gerente' | 'cliente' | 'operador_portao' | 'suporte' | 'produtor' | 'encarregado'

// ─── Permissões editáveis por organização ────────────────────────────────────

/**
 * O que se pergunta a uma função de permissão: um papel, ou o perfil inteiro.
 *
 * Passar o PERFIL é o que faz a resposta considerar o que a organização
 * ligou ou desligou na tela de Configurações (`permissoes` vem carregado em
 * `getPerfil`). Passar só o papel continua valendo e responde pelo padrão do
 * código — é o que sobra pros componentes de cliente, que recebem `role` como
 * texto e não devem receber o perfil inteiro.
 */
export type AlvoPermissao =
  | string
  | {
      role?: string | null
      /** Exceções da ORGANIZAÇÃO, chaveadas por `role:chave` (permissoes_organizacao). */
      permissoes?: Record<string, boolean> | null
      /** Overrides deste ACESSO, chaveados só por `chave` (perfis.permissoes_usuario). */
      permissoes_usuario?: Record<string, boolean> | null
    }
  | null
  | undefined

export const chaveDaPermissao = (role: string, chave: string) => `${role}:${chave}`

/**
 * Resolve uma permissão em três camadas, da mais específica pra mais geral:
 *
 *   1. override do próprio ACESSO      (perfis.permissoes_usuario[chave])
 *   2. exceção da ORGANIZAÇÃO          (permissoes_organizacao → perfil.permissoes[role:chave])
 *   3. padrão do código                (a função `padrao(role)`)
 *
 * A primeira que tiver um booleano vence. Ausência em todas = comportamento
 * de sempre.
 *
 * MASTER NUNCA É AFETADO. Uma tela de permissões capaz de tirar do master a
 * permissão de abrir a tela de permissões se tranca sozinha, e a saída seria
 * pelo banco. Também é o que garante que, se o dado vier corrompido ou mal
 * preenchido, ainda exista alguém que consegue consertar.
 */
function resolver(alvo: AlvoPermissao, chave: string, padrao: (role?: string) => boolean): boolean {
  const role = typeof alvo === 'string' ? alvo : alvo?.role ?? undefined
  if (role === 'master') return padrao(role)

  if (typeof alvo !== 'string') {
    const doAcesso = alvo?.permissoes_usuario?.[chave]
    if (typeof doAcesso === 'boolean') return doAcesso
  }

  const excecoes = typeof alvo === 'string' ? null : alvo?.permissoes
  const excecao = role ? excecoes?.[chaveDaPermissao(role, chave)] : undefined
  return typeof excecao === 'boolean' ? excecao : padrao(role)
}

/** Fábrica das funções abaixo: cada uma é "o padrão do código + a exceção". */
function capacidade(chave: string, padrao: (role?: string) => boolean) {
  return (alvo?: AlvoPermissao) => resolver(alvo, chave, padrao)
}

export const ROLE_LABELS: Record<Role, string> = {
  master: 'Master',
  admin: 'Administrador',
  supervisor: 'Supervisor',
  gerente: 'Gerente',
  cliente: 'Cliente',
  operador_portao: 'Operador de portão',
  suporte: 'Suporte de Sistema',
  produtor: 'Produtor',
  encarregado: 'Encarregado',
}

/** Dono da plataforma: acesso irrestrito a todas as organizações. */
export const ehMaster = (role?: string) => role === 'master'

/**
 * O SUPERVISOR só bate o MEIO (pedido do Juan, 06/10/2026): entrada e saída
 * são do portão/gestão — ele não registra nem corrige essas duas batidas, nem
 * no lançamento manual, nem no registro de ponto, nem no histórico. É a régua
 * única: as telas escondem as outras etapas e as ações recusam no servidor.
 */
export const soBateMeio = (role?: string) => role === 'supervisor'

/** Enxerga todos os eventos do sistema (não só os da própria organização). */
export const veTodosEventos = capacidade('ver_todos_eventos', role => role === 'master')

/** Pode gerenciar organizações (criar admins, ativar/suspender, definir limites). */
export const podeGerenciarOrganizacoes = capacidade('gerenciar_organizacoes', role => role === 'master')

/** Pode criar/editar/excluir usuários. Master gerencia admins; admin gerencia a própria equipe. */
export const podeGerenciarUsuarios = capacidade('gerenciar_acessos', role =>
  role === 'master' || role === 'admin' || role === 'gerente')

/** Pode criar/editar eventos, fornecedores, setores e funcionários. */
export const podeGerenciarEventos = capacidade('gerenciar_eventos', role =>
  role === 'master' || role === 'admin' || role === 'gerente' || role === 'cliente')

/**
 * Pode EXCLUIR qualquer coisa do sistema — evento, setor, funcionário,
 * supervisor, organização. Só o master.
 *
 * Exclusão aqui é sempre em cascata (apagar um setor leva a equipe e as
 * presenças junto) e não tem desfazer. O admin continua podendo ENCERRAR
 * evento e DESATIVAR pessoa, que resolvem o mesmo problema do dia a dia sem
 * destruir histórico. Quando ele precisa apagar de verdade, fala com a
 * plataforma — é a fricção que se quer.
 */
export const podeExcluir = capacidade('excluir', role => role === 'master')


/**
 * Pode APAGAR alguém da equipe de um setor.
 *
 * Mais largo que `podeExcluir` (só master) de propósito, decisão do Juan em
 * 04/09/2026: o supervisor precisava disso pra limpar a própria equipe sem
 * depender de ninguém — desativar não estava resolvendo o caso dele.
 *
 * O escopo não mora aqui: quem prende o supervisor aos setores DELE é
 * `exigirAcessoFuncionarios`, na action. Esta função só diz quais papéis
 * têm a ação — nunca sobre qual equipe.
 */
export const podeExcluirDaEquipe = capacidade('excluir_da_equipe', role =>
  role === 'master' || role === 'admin' || role === 'supervisor' || role === 'suporte')

/**
 * Pode EXCLUIR um operador de portão (ou totem — mesmo papel por baixo).
 *
 * Exceção pontual a `podeExcluir` (só master): pedido do Juan, 02/10/2026 —
 * operador de portão é o acesso mais simples do sistema (só lê QR/bate
 * ponto, nenhum dado sensível), e o admin da organização é quem contrata e
 * demite essas pessoas no dia a dia. Não é `capacidade()` (sem override por
 * organização) de propósito: é só master+admin, sempre, sem Configurações
 * no meio.
 */
export function podeExcluirOperadorPortao(role?: string): boolean {
  return role === 'master' || role === 'admin'
}

/**
 * Pode ver e mexer no Backlog Operacional — o pipeline comercial e as tarefas
 * internas do Credenciei.
 *
 * Padrão só master, igual ao Financeiro e pelo mesmo motivo: ali estão os
 * possíveis clientes, o que está em negociação e o que foi perdido. Isso é a
 * agência olhando o próprio negócio, não o produtor de um cliente olhando o
 * evento dele — e um "possível cliente" nem organização é ainda. O pedido do
 * Juan diz "usuários sem permissão administrativa não devem acessar
 * informações comerciais sensíveis"; ficar em master é o corte mais estreito
 * que atende isso.
 *
 * Continua sendo `capacidade`, e não um `role === 'master'` cravado, pra o
 * dia em que um sócio ou um comercial precisar entrar sem virar master: liga
 * na tela de Configurações, sem deploy.
 */
export const podeGerenciarBacklog = capacidade('gerenciar_backlog', role => role === 'master')

/**
 * Pode ver e mexer no módulo Orçamentos — propostas comerciais que vão pro
 * cliente.
 *
 * Master-only, mesmo tratamento do Backlog: valores comerciais da agência,
 * não um dado operacional de organização. `capacidade`, não `role ===
 * 'master'` cravado, pelo mesmo motivo do Backlog — abre no dia em que
 * alguém do comercial precisar entrar sem virar master.
 */
export const podeGerenciarOrcamentos = capacidade('gerenciar_orcamentos', role => role === 'master')

/**
 * Pode VER o Painel de Performance — saúde da API, banco, integrações,
 * incidentes.
 *
 * Master-only: é infraestrutura da plataforma inteira, não de uma
 * organização — um admin não tem o que fazer sabendo se o Gemini está
 * degradado. `capacidade`, mesmo motivo dos outros módulos internos.
 */
export const podeVerPerformance = capacidade('ver_performance', role => role === 'master')

/**
 * Pode MEXER na configuração do Painel de Performance — thresholds,
 * habilitar/desabilitar serviço, adicionar serviço novo. Separado de
 * `podeVerPerformance` seguindo o mesmo padrão de `gerenciar_veiculos`
 * (ver/gerenciar não são sempre a mesma coisa), mesmo que hoje os dois
 * apontem pro mesmo `role === 'master'`.
 */
export const podeGerenciarPerformance = capacidade('gerenciar_performance', role => role === 'master')

/**
 * Pode usar o módulo Gastos.
 *
 * Gastos virou um PRODUTO à parte, com acesso próprio: o papel `produtor`.
 * Nenhum acesso operacional do credenciamento (admin, supervisor, gestor,
 * suporte) entra mais aqui — a ideia é comercializar Gastos separado, ver
 * supabase/upgrade-produtor.sql. O `master` continua entrando só pra dar
 * suporte a um produtor com problema; o item some do menu dos outros.
 */
export const podeRegistrarGastos = capacidade('registrar_gastos', role =>
  role === 'produtor' || role === 'master')

/** Cliente do produto Gastos — login próprio, só o módulo Gastos, só os eventos vinculados. */
export const ehProdutor = (role?: string) => role === 'produtor'

/** Dono de um acesso de apoio contratado pro evento — nunca administra. */
export const ehSuporte = (role?: string) => role === 'suporte'

/**
 * Pode corrigir um dado de identidade já cadastrado (hoje: só o CPF do
 * funcionário) — algo que a própria pessoa não tem como refazer sozinha sem
 * perder o QR, o histórico de batidas e o pagamento já vinculados ao
 * cadastro antigo.
 *
 * Master sempre; suporte também, mas só DENTRO do escopo dele — a checagem
 * de escopo (`suporteTemEscopo`, em lib/suporte.ts) mora na action, não
 * aqui, porque esta função não recebe evento/organização pra comparar. É o
 * papel previsto na decisão do Juan em 02/09/2026, construído em 03/09/2026.
 */
export const podeEditarIdentidade = capacidade('corrigir_cpf', role => role === 'master' || role === 'suporte')

/**
 * Pode corrigir NOME e CPF na ficha do colaborador (pedido do Juan, 09/10/2026: "supervisor também pode editar
 * o nome, cpf, telefone"). Mesma régua do telefone e da função: quem cuida da equipe — o supervisor nos setores
 * dele, admin/gerente/cliente na organização — além de quem já tem `podeEditarIdentidade`. Aqui só decide se o
 * lápis aparece; o recorte (setor, organização, escopo do suporte) é conferido na action.
 */
export const podeCorrigirNomeECpf = (alvo?: AlvoPermissao) => {
  const role = typeof alvo === 'string' ? alvo : alvo?.role
  return podeEditarIdentidade(alvo) || podeGerenciarEventos(alvo) || role === 'supervisor'
}

/**
 * Pode cadastrar/excluir VEÍCULOS autorizados a entrar no evento.
 *
 * Mais estreito que `podeGerenciarEventos` de propósito (decisão do Juan,
 * 03/09/2026): fica de fora `gerente` e `cliente`, que gerenciam evento mas
 * não respondem pelo portão. Entra `suporte`, que é justamente quem conserta
 * a operação no dia — e, como sempre, só DENTRO do escopo dele (a checagem
 * de escopo mora na action, ver `exigirAcessoAVeiculos`).
 *
 * Autorizar um veículo é dizer quem entra dirigindo no evento; é decisão de
 * quem administra ou de quem apoia a operação, não de quem só acompanha.
 */
export const podeGerenciarVeiculos = capacidade('gerenciar_veiculos', role =>
  role === 'master' || role === 'admin' || role === 'suporte')

/**
 * Pode LER o QR e registrar presença pelo scanner.
 *
 * O supervisor fica de fora por padrão. Quem credencia é o posto de
 * credenciamento — o supervisor cuida da equipe, não do portão. É a mesma
 * separação que as mensagens já dizem à equipe ("vá ao credenciamento", e não
 * "procure seu supervisor"), agora valendo também no sistema.
 *
 * Mas é LIGÁVEL pro supervisor em Configurações (pedido do Juan, 25/09/2026):
 * ligado, ele escaneia SÓ a própria equipe — `registrarPresencaQR` e
 * `conferirCredenciamentoPorCpf` recusam quem é de outro setor, e veículo
 * continua com o credenciamento do evento (`conferirVeiculoPorQR`).
 *
 * `operador_portao` existe exatamente para ser o posto de credenciamento:
 * escaneia, mas não gerencia nada — ver `podeGerenciarEventos`, que ele NÃO
 * satisfaz.
 */
export const podeEscanear = capacidade('escanear', role =>
  role === 'master' || role === 'admin' || role === 'gerente' || role === 'cliente' || role === 'operador_portao')

/**
 * Pode ACOMPANHAR a operação: atividades, pendências, histórico e a tela de
 * localizar funcionário.
 *
 * Separado de `podeEscanear` porque são coisas diferentes: uma é registrar
 * presença, a outra é olhar quem já registrou. Tirar o scanner do supervisor
 * não pode cegá-lo em relação à própria equipe — é justamente disso que ele
 * cuida.
 */
/*
 * O padrão reaproveita `podeEscanear`, mas com o PAPEL cru: cada
 * interruptor da tela de Configurações é independente. Liberar "escanear"
 * pra um papel não libera "acompanhar" por tabela, e bloquear um não bloqueia
 * o outro — quem configura marca o que quer, sem efeito colateral invisível.
 */
export const podeAcompanhar = capacidade('acompanhar', role =>
  podeEscanear(role) || role === 'supervisor' || role === 'suporte')

/**
 * CADASTRO AVULSO NA PORTARIA (Juan, 12/12/2026): quem lê o QR cadastra ali mesmo quem chegou sem equipe — a pessoa
 * entra aprovada e recebe a credencial no WhatsApp (lib/actions-avulso.ts). Padrão: os mesmos papéis do scanner.
 */
export const podeCadastrarAvulso = capacidade('cadastro_avulso', role => podeEscanear(role))

/**
 * LISTA MANUAL — entrada sem QR Code (Juan, 16/10/2026: convidados, prestadores, equipe interna). GERENCIAR é
 * cadastrar, corrigir e tirar pessoas da lista, e desfazer uma entrada confirmada por engano: quem administra o
 * evento (master e administrador — mesma régua dos veículos, sem os papéis legados gerente/cliente).
 */
export const podeGerenciarListaManual = capacidade('gerenciar_lista_manual', role =>
  role === 'master' || role === 'admin')

/**
 * CONSULTAR a lista manual — só ler (Juan, 16/10/2026: "os operadores de portão só têm permissão para consultar essa
 * lista, apenas ler"). O padrão é quem lê o QR (o papel cru, igual `podeAcompanhar`) mais quem gerencia.
 */
export const podeConferirListaManual = capacidade('conferir_lista_manual', role =>
  podeEscanear(role) || podeGerenciarListaManual(role))

/**
 * CONFIRMAR a entrada de alguém da lista manual — é gravar, então fica com quem gerencia a lista (master/admin). Para
 * um operador de portão confirmar, liga-se esta permissão para ele (Configurações / Funções do acesso).
 */
export const podeConfirmarEntradaListaManual = capacidade('confirmar_entrada_lista_manual', role =>
  podeGerenciarListaManual(role))

// ─── O catálogo, pra tela de Configurações ───────────────────────────────────

/**
 * As capacidades que a tela de Configurações liga e desliga.
 *
 * `padrao` aponta pra própria função de permissão, então a coluna "como é
 * hoje" da tela nunca fica desatualizada em relação ao que o sistema aplica
 * — foi assim que a tela nasceu, e continua sendo a razão de ela ser
 * confiável. Chave nova aqui exige `capacidade('a-mesma-chave', ...)` lá em
 * cima: sem isso a linha aparece na tela e não muda nada.
 */
export const CAPACIDADES: {
  chave: string
  nome: string
  descricao: string
  padrao: (role?: string) => boolean
  /** Aviso mostrado ao ligar — o que essa permissão deixa a pessoa fazer de fato. */
  peso?: string
}[] = [
  { chave: 'ver_todos_eventos', nome: 'Ver todos os eventos',
    descricao: 'Enxerga eventos de todas as organizações, não só da própria',
    padrao: veTodosEventos,
    peso: 'Dá acesso a dados de OUTRAS organizações.' },
  { chave: 'gerenciar_organizacoes', nome: 'Gerenciar organizações',
    descricao: 'Cria e suspende organizações, define limites de evento',
    padrao: podeGerenciarOrganizacoes,
    peso: 'Mexe na plataforma inteira, não só nesta organização.' },
  { chave: 'gerenciar_eventos', nome: 'Gerenciar eventos',
    descricao: 'Cria e edita evento, fornecedor, equipe, avisos e a batida do meio',
    padrao: podeGerenciarEventos },
  { chave: 'gerenciar_acessos', nome: 'Gerenciar acessos',
    descricao: 'Cria e edita quem entra no sistema (supervisores, operadores)',
    padrao: podeGerenciarUsuarios,
    peso: 'Quem cria acesso pode criar acesso pra si mesmo.' },
  { chave: 'escanear', nome: 'Escanear QR',
    descricao: 'Lê a credencial no portão e registra entrada e saída',
    padrao: podeEscanear },
  { chave: 'acompanhar', nome: 'Acompanhar a operação',
    descricao: 'Atividades, pendências, histórico e registro de ponto assistido',
    padrao: podeAcompanhar },
  { chave: 'gerenciar_veiculos', nome: 'Cadastrar veículos',
    descricao: 'Autoriza a entrada de caminhão, van ou carro no evento',
    padrao: podeGerenciarVeiculos },
  { chave: 'cadastro_avulso', nome: 'Cadastro avulso na portaria',
    descricao: 'Cadastra quem chegou sem equipe: entra aprovado e recebe a credencial no WhatsApp',
    padrao: podeCadastrarAvulso },
  { chave: 'gerenciar_lista_manual', nome: 'Gerenciar a lista manual',
    descricao: 'Cadastra, corrige e tira pessoas da lista de entrada sem QR Code',
    padrao: podeGerenciarListaManual },
  { chave: 'conferir_lista_manual', nome: 'Consultar a lista manual',
    descricao: 'Vê a lista de entrada sem QR Code e busca por nome ou CPF (só leitura)',
    padrao: podeConferirListaManual },
  { chave: 'confirmar_entrada_lista_manual', nome: 'Confirmar entrada da lista manual',
    descricao: 'Marca na lista manual que a pessoa chegou (com horário e quem confirmou)',
    padrao: podeConfirmarEntradaListaManual },
  { chave: 'corrigir_cpf', nome: 'Corrigir CPF e identidade',
    descricao: 'Conserta cadastro errado sem a pessoa refazer tudo',
    padrao: podeEditarIdentidade,
    peso: 'Mexe em identidade de gente já credenciada.' },
  { chave: 'excluir_da_equipe', nome: 'Excluir da equipe',
    descricao: 'Apaga uma pessoa do fornecedor — e as batidas de ponto dela junto',
    padrao: podeExcluirDaEquipe,
    peso: 'Apaga histórico de presença, sem desfazer.' },
  { chave: 'gerenciar_backlog', nome: 'Gerenciar Backlog',
    descricao: 'Possíveis clientes, negociações e tarefas internas do Credenciei',
    padrao: podeGerenciarBacklog,
    peso: 'Abre o pipeline comercial da agência — quem está negociando, o que foi perdido.' },
  { chave: 'gerenciar_orcamentos', nome: 'Gerenciar Orçamentos',
    descricao: 'Cria, edita e gera PDF de orçamentos comerciais',
    padrao: podeGerenciarOrcamentos,
    peso: 'Abre valores comerciais e propostas — dado sensível da agência.' },
  { chave: 'ver_performance', nome: 'Ver Painel de Performance',
    descricao: 'Saúde da API, banco, integrações e incidentes da plataforma',
    padrao: podeVerPerformance },
  { chave: 'gerenciar_performance', nome: 'Gerenciar Painel de Performance',
    descricao: 'Configura thresholds e serviços monitorados',
    padrao: podeGerenciarPerformance },
  { chave: 'registrar_gastos', nome: 'Registrar gastos',
    descricao: 'Lança despesa de evento por voz ou na mão, e vê o dashboard de gastos',
    padrao: podeRegistrarGastos },
  { chave: 'excluir', nome: 'Excluir do sistema',
    descricao: 'Apaga em cascata — evento, fornecedor, organização',
    padrao: podeExcluir,
    peso: 'Apaga em cascata e não tem desfazer.' },
]

/**
 * Os papéis que a tela mostra em coluna. `master` fica de fora de propósito
 * (ver `resolver`), e os legados 'gerente'/'cliente' também: ninguém cria
 * mais nenhum dos dois, e mostrá-los faria a tela parecer mais complicada do
 * que a operação de fato é.
 */
export const PAPEIS_CONFIGURAVEIS: Role[] = ['admin', 'supervisor', 'operador_portao', 'suporte']

/**
 * Capacidades que um papel NÃO tem por padrão mas pode receber no criar/editar
 * acesso (a aba "Funções"). O que o papel já tem por padrão é sempre
 * mostrado (pra poder desligar) — isto é só o "ligar o que ele normalmente
 * não teria". Conservador de propósito; cresce sob demanda.
 */
const PODEM_GANHAR: Partial<Record<Role, string[]>> = {
  // O scanner não é do supervisor por padrão (ver `podeEscanear`), mas há
  // operação em que ele credencia a própria equipe — liberável caso a caso.
  supervisor: ['escanear'],
  // Lista manual: o operador só CONSULTA por padrão; confirmar a entrada é liberável caso a caso (Juan, 16/10/2026).
  operador_portao: ['confirmar_entrada_lista_manual'],
}

/**
 * As capacidades que a aba "Funções" oferece pra um papel, cada uma com o
 * valor que ela tem HOJE (`padraoAtual`) pra o toggle já nascer certo.
 *
 * master fica de fora (nunca é afetado). Só entram capacidades que o papel
 * tem por padrão (desligáveis) ou que estão em `PODEM_GANHAR` (ligáveis).
 */
export function capacidadesDoPapel(role: string): {
  chave: string
  nome: string
  descricao: string
  peso?: string
  padraoAtual: boolean
}[] {
  if (role === 'master') return []
  const extras = PODEM_GANHAR[role as Role] ?? []
  return CAPACIDADES
    .filter(c => c.padrao(role) || extras.includes(c.chave))
    .map(({ chave, nome, descricao, peso, padrao }) => ({
      chave, nome, descricao, peso, padraoAtual: padrao(role),
    }))
}
