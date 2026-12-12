'use client'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { createBrowserClient } from '@supabase/ssr'
import AvisoNavegadorInterno from '@/components/AvisoNavegadorInterno'
import {
  LogOut, Menu, X, Home, Building2, Users, ScanLine, UserSearch, Sparkles,
  Activity, ClipboardCheck, MessageCircle, FileSpreadsheet, Pencil, Settings, UserCog, UserPlus,
  ClipboardPen, ClipboardList, Truck, ShieldBan, ShieldAlert, Wallet, KanbanSquare, ChevronRight,
  FileText, Gauge, IdCard, ScanFace, CalendarDays, BookOpen, MapPin, DoorClosed, ListChecks, FileSearch,
} from 'lucide-react'
import {
  ROLE_LABELS, ehMaster, podeGerenciarUsuarios, podeEscanear, podeAcompanhar,
  podeGerenciarEventos, podeGerenciarVeiculos, podeGerenciarBacklog, podeGerenciarOrcamentos,
  podeVerPerformance, type Role,
  soBateMeio, podeGerenciarListaManual, podeConferirListaManual, podeEditarIdentidade, podeCadastrarAvulso,
} from '@/lib/permissions'
import SinoAlertas from '@/components/performance/SinoAlertas'
import BotaoSuporteWpp from '@/components/BotaoSuporteWpp'
import { ListaDePerfis } from '@/components/TrocarPerfil'
import BadgeAprovacoesPendentes from '@/components/BadgeAprovacoesPendentes'
import BadgePedidosSetor from '@/components/BadgePedidosSetor'
import { podeDecidirPedidos } from '@/lib/pedido-setor-regras'
import { TutorialUsuarioProvider } from '@/components/tutorial/TutorialProvider'
import { AssistenteIAProvider, useAssistente } from '@/components/ia/AssistenteIA'
import { BotaoTema } from '@/components/Tema'

/*
 * `permissoes` vem junto de `getPerfil` (as exceções da organização) e é
 * repassado inteiro às funções de permissão, não só o `role`. Sem isso o menu
 * ignoraria toda liberação feita na tela de Configurações: a pessoa teria
 * acesso à página e nenhum caminho pra chegar nela.
 */
type Perfil = {
  id: string; nome: string; email: string; role: Role
  /** Exceções da organização (permissoes_organizacao), chaveadas por `role:chave`. */
  permissoes?: Record<string, boolean> | null
  /** Overrides deste acesso (perfis.permissoes_usuario), chaveados por `chave`. */
  permissoes_usuario?: Record<string, boolean> | null
  /** As funções que esta pessoa tem (a de base e as extras) — mais de uma = pode trocar de perfil pela foto. */
  funcoes?: { role: string; base?: boolean; chave?: string }[]
  /** A chave da função em uso (ver FuncaoDoPerfil.chave) — marca qual está ativa na lista de perfis. */
  funcao_chave?: string
}

// Criado uma única vez por sessão de browser
const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

import MeusSetores, { type SetorDoSupervisor } from './MeusSetores'
import SeletorDeEvento from './SeletorDeEvento'
import type { ContextoDeEventos } from '@/lib/contexto-eventos-tipos'

type NavItem = { href: string; label: string; icon: React.ElementType; badge?: React.ReactNode }
type Grupo = { titulo?: string; itens: NavItem[] }

/**
 * O menu em três blocos rotulados, na ordem definida pelo Juan em
 * 02/09/2026:
 *
 *   Evento         — o que se usa DURANTE um evento, na ordem do dia
 *   Administrativo — o que se prepara, se regulariza e se presta conta
 *   Operacional    — o que é da plataforma inteira, não de um evento (master)
 *
 * O cabeçalho da tela do evento ficou sem botões de ação: tudo que estava lá
 * — editar, pendências, relatórios, escanear — vive aqui agora, e cada tela
 * pergunta o evento quando precisa. Um caminho só por função, em vez de dois.
 */
/** Performance (menu + sino de alertas) desligado por enquanto — pedido do Juan, 09/10/2026. `true` religa os dois. */
const MOSTRAR_PERFORMANCE = false

function gruposPara(perfil: Perfil, temEventoComBiometria: boolean, temVinculoSupervisor: boolean, encarregadosHabilitado: boolean): Grupo[] {
  const role = perfil.role
  const grupos: Grupo[] = []

  // ─── Evento ─────────────────────────────────────────────────────────────
  // Na ordem do trabalho de um dia de evento: abre o painel, escaneia,
  // ajusta o evento, regulariza quem perdeu a batida, confere as atividades.
  // O supervisor não tem "Painel": o caminho dele começa em "Meus eventos" (Juan, 14/10/2026).
  // O operador de portão também começa em "Meus eventos" — a lista dos eventos dele, com Scanner e Registrar ponto
  // (Juan, 18/10/2026). Quem, além de operar o portão, gerencia eventos (a Fatto deu isso aos operadores) mantém o Painel.
  const doEvento: NavItem[] = role === 'supervisor' ? []
    : role === 'operador_portao'
      ? [
          { href: '/admin/bem-vindo', label: 'Meus eventos', icon: CalendarDays },
          ...(podeGerenciarEventos(perfil) ? [{ href: '/admin', label: 'Painel', icon: Home }] : []),
        ]
      : [{ href: '/admin', label: 'Painel', icon: Home }]
  /*
   * "Meus eventos" — pedido do Juan, 02/10/2026: o supervisor trabalha em
   * mais de um evento ao longo do tempo (atual + encerrados), e precisa de
   * um jeito de VOLTAR pra escolher outro sem precisar sair e entrar de
   * novo. "Meus fornecedores", logo abaixo, só troca de setor DENTRO do
   * evento já escolhido.
   *
   * Não trava mais em `role === 'supervisor'` (achado ao vivo, 04/10/2026,
   * caso da Mara Lúcia): quem tem outro papel principal mas GANHOU um
   * vínculo de supervisor também precisa deste item — `temVinculoSupervisor`
   * vem calculado no layout via `meusSetores`, e passa a existência do
   * vínculo, não o papel da conta.
   */
  if (role === 'supervisor' || temVinculoSupervisor) {
    doEvento.push({ href: '/admin/meus-eventos', label: role === 'operador_portao' ? 'Minhas equipes' : 'Meus eventos', icon: CalendarDays })
  }
  /*
   * "Pendências do turno" (Juan, 14/10/2026): quem da equipe está sem saída e sem meio no turno de agora, com o
   * "Fechar o dia" ali mesmo. Também pra quem gerencia o evento (escolhe o evento antes).
   */
  if (role === 'supervisor' || temVinculoSupervisor || podeGerenciarEventos(perfil) || role === 'suporte') {
    doEvento.push({ href: '/admin/pendencias-turno', label: 'Pendências do turno', icon: DoorClosed })
  }
  /*
   * O scanner fica com quem credencia. O supervisor só tem se for ligado em
   * Configurações (e aí escaneia só a própria equipe). Abre DENTRO do painel,
   * com o menu do lado (pedido do Juan, 25/09/2026) — menos pro operador de
   * portão, cujo posto de trabalho é a tela cheia de `/scan` no celular.
   */
  if (podeEscanear(perfil)) {
    doEvento.push({ href: role === 'operador_portao' ? '/scan' : '/admin/scanner', label: 'Scanner', icon: ScanLine })
  }
  // Cadastro avulso na portaria (Juan, 12/12/2026): quem chegou sem equipe entra aprovado e recebe a credencial no WhatsApp.
  if (podeCadastrarAvulso(perfil)) {
    doEvento.push({ href: '/admin/cadastro-avulso', label: 'Cadastro avulso', icon: UserPlus })
  }
  /*
   * Editar evento e Editar colaborador pedem o evento antes — mesmo padrão de
   * Avisos e Relatórios. "Editar colaborador" não é funcionalidade nova: é o
   * mesmo modal que já existia dentro do setor, alcançável agora sem precisar
   * saber em qual dos 35 setores a pessoa está.
   */
  if (podeGerenciarEventos(perfil)) {
    doEvento.push({ href: '/admin/editar-evento', label: 'Editar evento', icon: Pencil })
  }
  // Editar colaborador também pro suporte, dentro do escopo dele — é a
  // ferramenta principal do papel (CPF, setor, ativação). Editar evento
  // (datas, janelas) fica de fora: isso reagenda a fila de WhatsApp do
  // evento inteiro, é decisão de quem administra, não de quem apoia.
  if (podeGerenciarEventos(perfil) || role === 'suporte') {
    doEvento.push({ href: '/admin/editar-colaborador', label: 'Editar colaborador', icon: UserCog })
  }
  /*
   * "Aguardando aprovação" — quem decide credenciamento pendente: supervisor
   * do próprio setor, admin/master, suporte com escopo (mesma régua de
   * `exigirAcessoAAprovacao` em lib/actions.ts). Numerozinho ao lado avisa
   * sem precisar entrar pra saber se tem alguém esperando (pedido do Juan,
   * 24/09/2026).
   */
  if (podeGerenciarUsuarios(perfil) || role === 'supervisor' || role === 'suporte' || temVinculoSupervisor) {
    doEvento.push({
      href: '/admin/aprovacoes', label: 'Aguardando aprovação', icon: ClipboardCheck,
      badge: <BadgeAprovacoesPendentes />,
    })
  }
  /*
   * "Pedidos de setor" — o fornecedor pede o setor pelo link do evento e o pedido cai aqui para o admin/master
   * aprovar, editar ou negar (pedido do Juan, 08/10/2026). Numerozinho = setores esperando decisão.
   */
  if (podeDecidirPedidos(role)) {
    doEvento.push({ href: '/admin/pedidos-setor', label: 'Pedidos (setor e equipe)', icon: Building2, badge: <BadgePedidosSetor /> })
  }
  /*
   * "Meu Crachá" — pedido do Juan, 24/09/2026: quem trabalha o evento
   * também se credencia nele, mesmo QR e mesma `/credential/[token]` de
   * todo mundo. Só supervisor (já tem setor fixo) — "Crachá Admin" saiu do
   * menu do admin a pedido do Juan, 02/10/2026 (`/admin/meu-cracha` e
   * `garantirMeuCracha` continuam existindo, só não tem mais entrada no
   * menu pra esse papel).
   */
  if (role === 'supervisor' || temVinculoSupervisor) {
    doEvento.push({ href: '/admin/meu-cracha', label: 'Meu Crachá', icon: IdCard })
  }
  /*
   * "Criar Encarregado" — o supervisor delega a CONSULTA do setor a alguém da
   * equipe. Só aparece quando a organização liberou (Configurações →
   * Funcionalidades): desligado, a opção não existe pra ele. O papel
   * 'supervisor' é o que vale aqui; quem só ganhou um vínculo mantém o papel
   * principal e não é oferecido.
   */
  if (role === 'supervisor' && encarregadosHabilitado) {
    doEvento.push({ href: '/admin/encarregados', label: 'Criar Encarregado', icon: UserPlus })
  }
  // Administrador e master chegam em Encarregados por Acessos (botão no topo) — saiu do menu em 09/10/2026.
  // Gestor de credenciamento (operador de portão) também mora em Acessos agora (botão no topo) — 09/10/2026.
  /*
   * Veículos: master, admin e suporte — não é `podeGerenciarEventos`, que
   * inclui gerente e cliente. Autorizar um veículo é dizer quem entra
   * dirigindo no evento (decisão do Juan, 03/09/2026). Fica no grupo
   * Evento, junto do resto que se usa durante a operação.
   */
  if (podeGerenciarVeiculos(perfil)) {
    doEvento.push({ href: '/admin/veiculos', label: 'Cadastrar veículo', icon: Truck })
  }
  /*
   * Lista manual — entrada sem QR Code (Juan, 16/10/2026): convidados, prestadores, equipe interna. Quem gerencia
   * cadastra; o operador de portão consulta e confirma a entrada (a tela pede o evento antes).
   */
  if (podeGerenciarListaManual(perfil) || podeConferirListaManual(perfil)) {
    doEvento.push({ href: '/admin/lista-manual', label: 'Lista manual', icon: ListChecks })
  }
  // Acompanhar a operação, sim: tirar o scanner do supervisor não pode cegá-lo
  // em relação à própria equipe.
  if (podeAcompanhar(perfil)) {
    // Supervisor só bate o meio: pra ele o item se chama "Registro de meio" (Juan, 14/10/2026).
    doEvento.push({ href: '/admin/localizar', label: soBateMeio(role) ? 'Registro de meio' : 'Registro de ponto', icon: ClipboardCheck })
    doEvento.push({ href: '/admin/atividades', label: 'Atividades do evento', icon: Activity })
  }
  grupos.push({ titulo: 'Evento', itens: doEvento })

  // ─── Administrativo ─────────────────────────────────────────────────────
  const administrativo: NavItem[] = []
  /*
   * Avisos — fora do menu por enquanto (pedido do Juan, 09/10/2026: limpar o que não se usa agora). A tela
   * continua existindo em /admin/avisos; para voltar, é só religar a linha abaixo (e importar `Megaphone`).
   */
  // if (podeGerenciarEventos(perfil)) {
  //   administrativo.push({ href: '/admin/avisos', label: 'Avisos', icon: Megaphone })
  // }
  /*
   * Lançamento manual mora aqui, e não ao lado do Registro de ponto, embora
   * os dois gravem uma batida: o Registro de ponto é operação de portaria
   * (a pessoa está na frente, a foto do rosto é a prova, a hora é agora);
   * este é regularização feita na mesa, depois, com hora escolhida e motivo
   * escrito. É trabalho administrativo, não de portão.
   *
   * Sem operador de portão pelo mesmo motivo — escrever o passado com hora
   * arbitrária é ato de gestão. Mesma régua da action `lancarPontoManual`.
   */
  if (podeGerenciarEventos(perfil) || role === 'supervisor' || role === 'suporte' || temVinculoSupervisor) {
    administrativo.push({ href: '/admin/lancar-ponto', label: 'Lançamento manual', icon: ClipboardPen })
  }
  /*
   * Relatórios aparece pro supervisor também: `lib/relatorios.ts` já permite
   * que ele exporte o próprio setor, e ele já tinha esse botão dentro da tela
   * da equipe dele.
   */
  /*
   * Bloquear CPF entra pro supervisor também: é ele quem vê, no portão, a
   * pessoa tentando entrar sem estar escalada. O bloqueio vale só no evento
   * escolhido — a tela explica isso antes de deixar usar.
   */
  if (podeGerenciarEventos(perfil) || role === 'supervisor' || role === 'suporte' || temVinculoSupervisor) {
    administrativo.push({ href: '/admin/bloquear-cpf', label: 'Bloquear CPF', icon: ShieldBan })
  }
  if (podeGerenciarEventos(perfil) || role === 'supervisor' || temVinculoSupervisor) {
    administrativo.push({ href: '/admin/relatorios', label: 'Relatórios', icon: FileSpreadsheet })
  }
  /*
   * "Limite de pessoas por dia" — pedido do Juan, 08/10/2026 (depois de eu levantar isso manualmente num
   * script): "qual caminho pra eu extrair isso?". Só quem gerencia eventos — é visão de TODOS os fornecedores,
   * diferente de Relatórios acima (que o supervisor também usa, mas só pro próprio setor).
   */
  if (podeGerenciarEventos(perfil)) {
    administrativo.push({ href: '/admin/travas', label: 'Limite por dia', icon: ShieldAlert })
  }
  /*
   * "Fora do local" — quem bateu (ou tentou bater) fora do raio do local do evento. Admin/master veem o evento
   * todo; o supervisor (pedido do Juan, 08/10/2026) vê só os setores dele — a régua está em `obterRelatorioForaDoLocal`.
   */
  if (podeGerenciarEventos(perfil) || role === 'supervisor' || temVinculoSupervisor) {
    administrativo.push({ href: '/admin/fora-do-local', label: 'Fora do local', icon: MapPin })
  }
  /*
   * Biometria não é dividida por setor (é config do evento inteiro), por
   * isso sem supervisor aqui, diferente de Relatórios logo acima. Some do
   * menu quando a organização não tem nenhum evento configurado pra usar
   * (pedido do Juan, 02/10/2026) — `temEventoComBiometria` já veio calculado
   * de cima, sempre `true` pro master.
   */
  if (podeGerenciarEventos(perfil) && temEventoComBiometria) {
    administrativo.push({ href: '/admin/biometria', label: 'Biometria', icon: ScanFace })
  }
  if (podeGerenciarUsuarios(perfil)) {
    administrativo.push({ href: '/admin/usuarios', label: 'Acessos', icon: Users })
  }
  /*
   * Auditoria: master vê tudo, admin a própria organização, suporte só o
   * que ELE MESMO fez — ver `obterAuditoria` em lib/actions.ts, que já
   * aplica essa régua de novo no servidor (a régua daqui é só pra mostrar
   * ou não o item, não a proteção real).
   */
  if (podeGerenciarUsuarios(perfil) || role === 'suporte') {
    administrativo.push({ href: '/admin/auditoria', label: 'Auditoria', icon: ClipboardList })
  }
  /*
   * Consulta por CPF (Juan, 23/10/2026): tudo o que o sistema sabe de uma pessoa, em todos os eventos — fichas, batidas e
   * quem lançou cada uma, auditoria, mensagens. Mesma régua de corrigir CPF (master e suporte); o suporte só vê o escopo dele.
   */
  if (podeEditarIdentidade(perfil)) {
    administrativo.push({ href: '/admin/consulta-cpf', label: 'Consulta por CPF', icon: FileSearch })
  }
  // Excluídos (restaurar): botão dentro de Auditoria, só para o master — saiu do menu em 09/10/2026.
  // Gastos (produto do papel `produtor`; o master entra só pra dar suporte): botão dentro de Financeiro — saiu do menu em 09/10/2026.
  if (administrativo.length) grupos.push({ titulo: 'Administrativo', itens: administrativo })

  // ─── Operacional ────────────────────────────────────────────────────────
  // O que só o dono da plataforma enxerga: não é o trabalho DE um evento, é
  // o de manter a operação que atende todos eles.
  const operacional: NavItem[] = []
  /*
   * Backlog vem antes de Organizações de propósito: é o que acontece ANTES de
   * alguém virar cliente. E fica fora do `ehMaster` abaixo porque é a única
   * entrada deste grupo que pode ser liberada em Configurações — se ficasse
   * dentro, a liberação daria acesso à página sem dar caminho até ela.
   */
  if (podeGerenciarBacklog(perfil)) {
    operacional.push({ href: '/admin/backlog', label: 'Backlog', icon: KanbanSquare })
  }
  /*
   * Orçamentos mora dentro de Financeiro (botão no topo da tela) — pedido do Juan, 09/10/2026, para o menu não
   * ficar poluído. Só fica no menu para quem ganhou a capacidade sem ser master (Financeiro é só do master, e sem
   * isto essa pessoa perderia o caminho).
   */
  if (podeGerenciarOrcamentos(perfil) && !ehMaster(role)) {
    operacional.push({ href: '/admin/orcamentos', label: 'Orçamentos', icon: FileText })
  }
  /*
   * Performance — fora do menu por enquanto (pedido do Juan, 09/10/2026). A tela continua em /admin/performance;
   * o sino de alertas do topo some junto (ver `MOSTRAR_PERFORMANCE`).
   */
  if (MOSTRAR_PERFORMANCE && podeVerPerformance(perfil)) {
    operacional.push({ href: '/admin/performance', label: 'Performance', icon: Gauge })
  }
  if (ehMaster(role)) {
    operacional.push(
      ...[
        { href: '/admin/organizacoes', label: 'Organizações', icon: Building2 },
        // A conta do negócio — só o master. Ver o cabeçalho de /admin/financeiro.
        { href: '/admin/financeiro', label: 'Financeiro', icon: Wallet },
        // Suporte de Sistema saiu do menu: agora é um botão dentro de Acessos (pedido do Juan, 09/10/2026).
        /*
         * Era duas entradas — "Base de funcionários" e "Encontre colaborador"
         * — para a mesma consulta com um filtro a menos. Agora é uma tela só,
         * com um toggle interno (Prontas para recrutar / Toda a base) — ver o
         * comentário no topo de app/admin/encontrar/page.tsx.
         */
        { href: '/admin/encontrar', label: 'Base funcionário', icon: UserSearch },
        // O canal de WhatsApp é da plataforma, não de um evento: quem dispara
        // em massa e responde conversa é o dono, nunca o produtor de um cliente.
        { href: '/admin/whatsapp', label: 'WhatsApp', icon: MessageCircle },
      ],
    )
  }
  if (operacional.length) grupos.push({ titulo: 'Operacional', itens: operacional })

  return grupos
}

function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean)
  if (!partes.length) return '?'
  const letras = partes.length > 1 ? partes[0][0] + partes[partes.length - 1][0] : partes[0].slice(0, 2)
  return letras.toUpperCase()
}

/**
 * Avatar: foto da organização quando ela tem uma cadastrada, senão as
 * iniciais do nome. O master não pertence a organização nenhuma, então pra
 * ele fica sempre nas iniciais.
 */
function Avatar({ fotoUrl, nome, tamanho, className = '' }: {
  fotoUrl: string | null
  nome: string
  tamanho: number
  className?: string
}) {
  const estilo = { width: tamanho, height: tamanho }
  if (fotoUrl) {
    return (
      <span style={estilo} className={`avatar-anel shrink-0 ${className}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={fotoUrl} alt="" className="w-full h-full object-cover" />
      </span>
    )
  }
  // Iniciais dentro do anel em gradiente — o desenho do topo do Arena.
  return (
    <span style={estilo} className={`avatar-anel shrink-0 ${className}`}>
      <span className="flex items-center justify-center font-extrabold text-white">
        <span style={{ fontSize: Math.max(10, tamanho * 0.32) }}>{iniciais(nome)}</span>
      </span>
    </span>
  )
}

const CHAVE_GRUPOS = 'credenciei:menu-grupos'

/**
 * Quantos itens o menu precisa ter pra valer a pena recolher grupo.
 *
 * O menu não é grande pra todo mundo: em 09/09/2026 o master via 20 itens, o
 * admin 14, o supervisor 6 e o operador de portão 3. Recolher por padrão pra
 * quem já tinha 6 seria esconder metade do sistema de quem não estava
 * reclamando de nada. Acima deste número, começa fechado; abaixo, continua
 * como sempre foi.
 */
const ITENS_ATE_DEIXAR_ABERTO = 10

/**
 * O grupo que contém a página atual fica SEMPRE aberto na primeira carga.
 * Estar numa tela cujo item de menu está escondido é o tipo de coisa que faz
 * a pessoa achar que se perdeu.
 */
function abertosPorPadrao(grupos: Grupo[], ativo: (href: string) => boolean): Record<string, boolean> {
  const total = grupos.reduce((s, g) => s + g.itens.length, 0)
  const tudoAberto = total <= ITENS_ATE_DEIXAR_ABERTO
  return Object.fromEntries(
    grupos
      .filter(g => g.titulo)
      .map(g => [g.titulo!, tudoAberto || g.itens.some(i => ativo(i.href))]),
  )
}

/*
 * O localStorage só muda por clique nesta própria tela, e o clique já atualiza
 * o estado local — então não há nada pra assinar. A função existe porque
 * `useSyncExternalStore` exige uma; devolver sempre a MESMA referência de
 * cancelamento evita que o React reassine a cada render.
 */
const cancelar = () => {}
const semAssinatura = () => cancelar

function lerEscolha(): string | null {
  try { return localStorage.getItem(CHAVE_GRUPOS) } catch { return null }
}

function interpretar(bruto: string): Record<string, boolean> {
  try { return JSON.parse(bruto) as Record<string, boolean> } catch { return {} }
}

function NavLinks({ grupos, pathname, onNavigate, setores, setorAtualId }: {
  grupos: Grupo[]
  pathname: string
  onNavigate?: () => void
  /** Setores do supervisor. Vazio para os outros papéis. */
  setores: SetorDoSupervisor[]
  setorAtualId: string | null
}) {
  const ativo = (href: string) => (href === '/admin' ? pathname === '/admin' : pathname.startsWith(href))

  /*
   * O que a pessoa escolheu da última vez vem do localStorage por
   * `useSyncExternalStore`, e não de um `useEffect` que chama `setState`: no
   * servidor o snapshot é `null`, então o HTML sai igual dos dois lados e não
   * há erro de hidratação nem o menu piscando na frente de quem abriu.
   */
  const salvo = useSyncExternalStore(semAssinatura, lerEscolha, () => null)
  const [locais, setLocais] = useState<Record<string, boolean>>({})

  /*
   * Mescla em três camadas, nesta ordem: o padrão por papel, o que ficou
   * salvo, e o que a pessoa clicou agora. Mesclar (em vez de substituir)
   * importa porque um grupo que só apareceu depois — permissão nova, módulo
   * novo — não pode nascer fechado por causa de uma escolha antiga que nem
   * sabia que ele existia.
   */
  const abertos: Record<string, boolean> = {
    ...abertosPorPadrao(grupos, ativo),
    ...(salvo ? interpretar(salvo) : {}),
    ...locais,
  }

  const alternar = (titulo: string) => {
    const proximo = { ...abertos, [titulo]: !abertos[titulo] }
    setLocais(proximo)
    try { localStorage.setItem(CHAVE_GRUPOS, JSON.stringify(proximo)) } catch { /* aba anônima, storage bloqueado */ }
  }

  return (
    <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-[22px]">
      {grupos.map((grupo, i) => {
        const aberto = !grupo.titulo || abertos[grupo.titulo] !== false
        const temAtivo = grupo.itens.some(item => ativo(item.href))
        return (
          <div key={grupo.titulo ?? i}>
            {grupo.titulo && (
              <button
                type="button"
                onClick={() => alternar(grupo.titulo!)}
                aria-expanded={aberto}
                className="menu-grupo-botao"
              >
                <ChevronRight className={`w-3 h-3 shrink-0 transition-transform ${aberto ? 'rotate-90' : ''}`} />
                <span className="menu-grupo-titulo flex-1 text-left">{grupo.titulo}</span>
                {/* Fechado, o número diz o que está lá dentro; e o ponto avisa
                    que a tela aberta agora mora neste grupo. */}
                {!aberto && (
                  <span className="flex items-center gap-1.5 shrink-0">
                    {temAtivo && <span className="w-1.5 h-1.5 rounded-full bg-brand-500" aria-hidden="true" />}
                    <span className="text-2xs tabular-nums opacity-60">{grupo.itens.length}</span>
                  </span>
                )}
              </button>
            )}
            {aberto && (
              <div className="space-y-0.5">
                {grupo.itens.map(item => {
                  const isAtivo = ativo(item.href)
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={isAtivo ? 'page' : undefined}
                      className={`menu-item ${isAtivo ? 'menu-item-ativo' : ''}`}
                    >
                      <item.icon className="w-4 h-4 shrink-0" />
                      {item.label}
                      {item.badge}
                    </Link>
                  )
                })}
              </div>
            )}
            {/*
              * "Meus setores" entra logo depois do primeiro bloco, junto do que
              * se usa todos os dias — trocar de setor é navegação, não
              * configuração. Ele mesmo some quando há um setor só. Fica fora do
              * recolhimento: é troca de contexto, não um item de menu.
              */}
            {i === 0 && <MeusSetores setores={setores} atualId={setorAtualId} onNavigate={onNavigate} />}
          </div>
        )
      })}
    </nav>
  )
}

/** Abre o assistente. Fica no rodapé do menu, junto das outras seções — não é
 *  um flutuante no canto: no menu ele é parte do sistema, não um adereço. */
function BotaoAssistente({ onNavigate }: { onNavigate?: () => void }) {
  const { abrir } = useAssistente()
  return (
    <div className="px-3 pb-3 shrink-0">
      <button onClick={() => { abrir(); onNavigate?.() }} className="menu-item menu-item-ia w-full">
        <Sparkles className="w-4 h-4 shrink-0" />
        Suporte
      </button>
    </div>
  )
}

/**
 * Menu do usuário no canto superior direito, como na referência: o avatar
 * abre um painel com quem está logado e a saída. Tirar "Sair" do menu
 * lateral libera a barra pra navegação — sair não é um lugar do sistema.
 */
function MenuUsuario({ perfil, fotoOrgUrl, onLogout }: {
  perfil: Perfil
  fotoOrgUrl: string | null
  onLogout: () => void
}) {
  const [aberto, setAberto] = useState(false)
  const caixa = useRef<HTMLDivElement>(null)

  // Fecha ao clicar fora e no Esc — um painel que só fecha no próprio botão
  // fica preso na tela quando a pessoa desiste e clica em qualquer lugar.
  useEffect(() => {
    if (!aberto) return
    const clique = (e: MouseEvent) => {
      if (caixa.current && !caixa.current.contains(e.target as Node)) setAberto(false)
    }
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') setAberto(false) }
    document.addEventListener('mousedown', clique)
    document.addEventListener('keydown', tecla)
    return () => {
      document.removeEventListener('mousedown', clique)
      document.removeEventListener('keydown', tecla)
    }
  }, [aberto])

  return (
    <div className="relative shrink-0" ref={caixa}>
      <button
        onClick={() => setAberto(v => !v)}
        aria-haspopup="menu"
        aria-expanded={aberto}
        aria-label="Menu do usuário"
        className="flex items-center gap-2 rounded-full hover:brightness-110 transition-all"
      >
        <Avatar fotoUrl={fotoOrgUrl} nome={perfil.nome} tamanho={38} />
      </button>

      {aberto && (
        <div
          role="menu"
          className="modal-pop-in absolute right-0 top-full mt-2 w-64 bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden z-50"
        >
          <div className="flex items-center gap-2.5 px-3 py-3 border-b border-slate-100">
            <Avatar fotoUrl={fotoOrgUrl} nome={perfil.nome} tamanho={40} />
            <div className="min-w-0">
              <p className="text-slate-800 text-sm font-medium truncate">{perfil.nome}</p>
              <p className="text-slate-500 text-xs truncate">{perfil.email}</p>
            </div>
          </div>
          <div className="px-3 py-2 border-b border-slate-100">
            <span className="indicador-selo selo-neutro">{ROLE_LABELS[perfil.role] ?? perfil.role}</span>
          </div>
          {/* Mais de uma função (supervisor e Gestor de credenciamento, por exemplo): troca o perfil sem sair do sistema. */}
          {new Set((perfil.funcoes ?? []).map(f => f.role)).size > 1 && (
            <div className="border-b border-slate-100 py-1">
              <p className="px-3 pt-1.5 pb-1 text-2xs uppercase tracking-wide font-semibold text-slate-400">Trocar de perfil</p>
              <ListaDePerfis funcoes={perfil.funcoes!} ativa={perfil.funcao_chave ?? perfil.role} aoEscolher={() => setAberto(false)} />
            </div>
          )}
          {/*
            * Saiu da barra lateral e entrou aqui (pedido do Juan, 09/09/2026).
            * Mesmo motivo de "Sair" morar neste menu, e não na barra:
            * Configurações não é um lugar do dia a dia, é liga/desliga de
            * funcionalidade pros outros — fica ao lado da saída, não no
            * meio da navegação, onde um clique errado tinha consequência.
            */}
          {ehMaster(perfil.role) && (
            <Link
              href="/admin/configuracoes"
              role="menuitem"
              onClick={() => setAberto(false)}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm text-slate-600 hover:bg-slate-50 hover:text-slate-800 transition-colors border-b border-slate-100"
            >
              <Settings className="w-4 h-4" />
              Configurações
            </Link>
          )}
          {/* O guia animado do supervisor (acesso e cadastro de equipe), dentro do sistema. */}
          {perfil.role === 'supervisor' && (
            <Link
              href="/admin/tutorial-supervisor"
              role="menuitem"
              onClick={() => setAberto(false)}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm text-slate-600 hover:bg-slate-50 hover:text-slate-800 transition-colors border-b border-slate-100"
            >
              <BookOpen className="w-4 h-4" />
              Tutorial supervisor
            </Link>
          )}
          {/* O guia animado do operador de portão (scanner, Registrar ponto, "não recebi o QR Code"). */}
          {perfil.role === 'operador_portao' && (
            <Link
              href="/admin/tutorial-operador"
              role="menuitem"
              onClick={() => setAberto(false)}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm text-slate-600 hover:bg-slate-50 hover:text-slate-800 transition-colors border-b border-slate-100"
            >
              <BookOpen className="w-4 h-4" />
              Tutorial operador
            </Link>
          )}
          <BotaoTema className="border-b border-slate-100" />
          <button
            role="menuitem"
            onClick={onLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm text-slate-600 hover:bg-slate-50 hover:text-slate-800 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Sair
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * Moldura do painel.
 *
 * Segue o desenho da referência: barra superior com o contexto (marca ›
 * organização) valendo pra tela inteira, faixa de trilha logo abaixo, e só
 * então menu lateral e conteúdo lado a lado. O menu começando ABAIXO do topo
 * é o que faz o cabeçalho ser do sistema, e não do conteúdo.
 */
export default function AppShell({
  perfil, fotoOrgUrl = null, orgNome = null, setores = [], setorAtualId = null,
  temEventoComBiometria = true, temVinculoSupervisor = false, encarregadosHabilitado = false, contextoEventos = null, children,
}: {
  perfil: Perfil
  fotoOrgUrl?: string | null
  orgNome?: string | null
  /** Setores que este supervisor pode acessar. Vazio para os outros papéis. */
  setores?: SetorDoSupervisor[]
  setorAtualId?: string | null
  /** Se a organização tem algum evento configurado pra biometria — esconde "Biometria" do menu quando não. */
  temEventoComBiometria?: boolean
  /** Se este perfil tem QUALQUER vínculo de `supervisor_setores`, mesmo sem ser supervisor de papel — mostra "Meus eventos". */
  temVinculoSupervisor?: boolean
  /** A organização liberou "Criar Encarregado" — mostra o item no menu do supervisor. */
  encarregadosHabilitado?: boolean
  /** Evento › Subevento › Fornecedor deste acesso — alimenta o seletor de evento do topo (null: papel sem seletor). */
  contextoEventos?: ContextoDeEventos | null
  children: React.ReactNode
}) {
  const router = useRouter()
  const pathname = usePathname()
  const [menuAberto, setMenuAberto] = useState(false)
  const grupos = gruposPara(perfil, temEventoComBiometria, temVinculoSupervisor, encarregadosHabilitado)

  // O master não pertence a organização nenhuma — pra ele o contexto é a
  // plataforma inteira, e dizer isso é mais honesto que repetir a marca.
  const contexto = orgNome ?? (ehMaster(perfil.role) ? 'Plataforma' : null)

  const handleLogout = async () => {
    await supabase.auth.signOut()
    router.push('/login')
  }

  return (
    <AssistenteIAProvider usuarioId={perfil.id}>
    <div className="min-h-screen flex flex-col">
      {/* Barra superior: marca › contexto, e o usuário à direita */}
      <header className="topo-app sticky top-0 z-30 h-16 shrink-0">
        <div className="h-full px-4 md:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMenuAberto(true)}
              className="btn-press md:hidden w-10 h-10 flex items-center justify-center rounded-xl bg-white/5 border border-white/10 text-slate-800 shrink-0"
              aria-label="Abrir menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <Link href="/admin" className="shrink-0 flex items-center" aria-label="Painel">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/marca/logo-branco.png" alt="Credenciei" className="so-escuro h-[18px] md:h-[22px] w-auto" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/marca/logo-preto.png" alt="Credenciei" className="so-claro h-[18px] md:h-[22px] w-auto" />
            </Link>
          </div>

          <div className="flex items-center gap-3 min-w-0 shrink-0">
            {contexto && (
              /* Só em tela grande, e mesmo lá não pode invadir a marca:
                 `truncate` + largura máxima. No mobile a função aparece no
                 menu do usuário (o avatar à direita). */
              /* Num invólucro à parte: `.pilula-contexto` define `display` fora das camadas do Tailwind e
                 vencia o `hidden` — no celular a etiqueta aparecia por cima do logo (visto em print real). */
              <span className="hidden lg:inline-flex min-w-0 max-w-[28vw]">
                <span className="pilula-contexto min-w-0 truncate">
                  {contexto} · {ROLE_LABELS[perfil.role] ?? perfil.role}
                </span>
              </span>
            )}
            {/* Em qual evento a pessoa está (e troca, quando tem mais de um) — ver SeletorDeEvento. */}
            <SeletorDeEvento contexto={contextoEventos} />
            {/* Atendimento humano no WhatsApp — pra quem usa o sistema (o master É o suporte, então não vê). */}
            {!ehMaster(perfil.role) && (
              <BotaoSuporteWpp
                nome={perfil.nome} funcao={ROLE_LABELS[perfil.role] ?? perfil.role} organizacao={orgNome}
                setor={setores.find(s => s.id === setorAtualId)?.nome ?? null}
              />
            )}
            {MOSTRAR_PERFORMANCE && podeVerPerformance(perfil) && <SinoAlertas />}
            <MenuUsuario perfil={perfil} fotoOrgUrl={fotoOrgUrl} onLogout={handleLogout} />
          </div>
        </div>
      </header>

      <div className="flex-1 flex min-h-0">
        {/* Menu lateral (desktop). Começa logo abaixo da barra superior e vai
            até o fim da tela: como é escuro, precisa ser uma COLUNA inteira —
            recortado entre duas faixas claras viraria um bloco solto no meio
            da página. Por isso a trilha mora do lado do conteúdo, não aqui. */}
        <aside className="menu-lateral hidden md:flex flex-col w-[248px] shrink-0 sticky top-16 h-[calc(100vh-4rem)]">
          <NavLinks grupos={grupos} pathname={pathname} setores={setores} setorAtualId={setorAtualId} />
          <BotaoAssistente />
        </aside>

        <div className="flex-1 flex flex-col min-w-0">
          {/* Sem trava de largura: com `max-w-6xl` sobrava meia tela vazia à
              direita em monitor grande, e o conteúdo ficava jogado num canto.
              O conteúdo ocupa a área que tem — quem precisa de coluna estreita
              (formulário) limita a própria largura. */}
          <main className="flex-1 min-w-0 p-4 md:px-8 md:pt-7 md:pb-10">
            {/* Publica quem está logado pro tutorial saber de quem é o histórico */}
            <TutorialUsuarioProvider id={perfil.id}>
              {/* Painel aberto DENTRO do WhatsApp (link de alerta): a janela leva para o navegador do celular. */}
              <AvisoNavegadorInterno />
              {children}
            </TutorialUsuarioProvider>
          </main>
        </div>
      </div>

      {/* Gaveta (mobile) */}
      {menuAberto && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div className="overlay-fade-in absolute inset-0 bg-black/40" onClick={() => setMenuAberto(false)} />
          {/* Mesma coluna escura do desktop — a gaveta é o mesmo menu, não
              uma segunda navegação com outra aparência. */}
          <div className="menu-lateral absolute inset-y-0 left-0 w-72 max-w-[82vw] shadow-2xl flex flex-col drawer-slide-in">
            <div className="flex items-center justify-between px-4 h-16 border-b border-white/10 shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/marca/logo-branco.png" alt="Credenciei" className="h-[18px] w-auto" />
              <button
                onClick={() => setMenuAberto(false)}
                className="btn-press w-9 h-9 flex items-center justify-center rounded-xl bg-white/5 border border-white/10 text-white/60 hover:text-white"
                aria-label="Fechar menu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {contexto && (
              <div className="flex items-center gap-2.5 px-4 py-3 border-b border-white/10 shrink-0">
                <Avatar fotoUrl={fotoOrgUrl} nome={contexto} tamanho={38} />
                <div className="min-w-0">
                  <p className="text-white text-sm font-medium truncate">{contexto}</p>
                  <p className="text-white/45 text-xs truncate">{ROLE_LABELS[perfil.role] ?? perfil.role}</p>
                </div>
              </div>
            )}

            <NavLinks grupos={grupos} pathname={pathname} setores={setores} setorAtualId={setorAtualId} onNavigate={() => setMenuAberto(false)} />
            <BotaoAssistente onNavigate={() => setMenuAberto(false)} />
            <div className="px-3 pb-3 shrink-0 border-t border-white/10 pt-3 space-y-0.5">
              <BotaoTema className="menu-item !py-2" />
              <button onClick={handleLogout} className="menu-item w-full">
                <LogOut className="w-4 h-4 shrink-0" />
                Sair
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
    </AssistenteIAProvider>
  )
}
