/*
 * CADASTRO AVULSO NA PORTARIA (Juan, 12/12/2026, BOOM RAP): o operador de portão cadastra quem chegou sem equipe —
 * empresa, CPF, nome, WhatsApp e cidade. A pessoa entra APROVADA, num setor próprio do evento ("CADASTRO AVULSO", sem
 * link público), e o link da credencial vai na hora pro WhatsApp dela.
 *
 * Roda com: node testes/cadastro-avulso.mjs
 */
import { register } from 'node:module'
import { readFileSync } from 'node:fs'

register('./_hook-ts.mjs', import.meta.url)
const P = await import('../lib/permissions.ts')

let falhas = 0
const ok = (c, m) => { if (c) console.log(`  \x1b[32m✓\x1b[0m ${m}`); else { console.log(`  \x1b[31m✗ ${m}\x1b[0m`); falhas++ } }
const ler = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')

console.log('Quem pode')
ok(P.podeCadastrarAvulso('operador_portao'), 'operador de portão faz cadastro avulso')
ok(P.podeCadastrarAvulso('admin') && P.podeCadastrarAvulso('master'), 'quem administra também')
ok(!P.podeCadastrarAvulso('supervisor') && !P.podeCadastrarAvulso('encarregado'), 'supervisor e encarregado não (eles têm o link da equipe)')
ok(P.CAPACIDADES.some(c => c.chave === 'cadastro_avulso'), 'aparece em Configurações → Funções do acesso (dá pra ligar/desligar por pessoa)')

console.log('As regras do servidor')
const a = ler('lib/actions-avulso.ts')
ok(/^'use server'/.test(a) && !/^export (const|let|function )/m.test(a), "arquivo 'use server' só exporta funções assíncronas")
ok(/podeCadastrarAvulso\(perfil\)/.test(a) && /ehDaOrganizacaoDoPerfil\(perfil, evento\.organizacao_id\)/.test(a), 'confere o acesso e a organização do evento')
ok(/motivoCadastroTravado\(eventoId\)/.test(a), 'cadastro travado no evento trava o avulso também (a trava vale pra tudo)')
ok(/cpfEstaBloqueado\(eventoId, cpf, null\)/.test(a), 'CPF bloqueado no evento não entra')
ok(/fichaQueImpedeCadastro\(fichas, null\)/.test(a) && /já está cadastrada neste evento/.test(a), 'quem já está no evento não é cadastrado de novo (a tela diz em qual equipe)')
ok(/telefoneValido\(telefone\)/.test(a) && /validarCpf\(cpf\)/.test(a) && /empresa\.length < 2/.test(a) && /cidade\.length < 2/.test(a), 'empresa, CPF, nome, WhatsApp e cidade obrigatórios')
ok(/NOME_SETOR_AVULSO = 'CADASTRO AVULSO'/.test(a) && /link_ativo: false/.test(a), 'vai pro setor "CADASTRO AVULSO" do evento, criado sem link público')
ok(/empresa,\s*\n\s*cidade,/.test(a) && /origem: 'portaria'/.test(a), 'a empresa fica na ficha; a origem conta como "pela portaria"')
ok(!/status_credenciamento: 'pendente'/.test(a), 'entra aprovada (o padrão da ficha), sem esperar supervisor')
ok(/agendarBoasVindasFuncionario\(/.test(a) && /enviarMensagemAgora\(id\)/.test(a), 'a credencial vai na hora pro WhatsApp')
ok(/acao: 'CADASTRO_FUNCIONARIO', campoAlterado: 'Cadastro avulso na portaria'/.test(a), 'fica na auditoria com quem cadastrou')

console.log('Onde o operador acha')
ok(/href: '\/admin\/cadastro-avulso', label: 'Cadastro avulso'/.test(ler('components/AppShell.tsx')), 'menu lateral')
ok(/\/admin\/cadastro-avulso\?evento=\$\{escolhido\.id\}/.test(ler('app/admin/bem-vindo/page.tsx')), 'botão no evento, em Meus eventos')
const tela = ler('app/admin/cadastro-avulso/CadastroAvulsoForm.tsx')
ok(/consultarCpfAvulso\(eventoId, d\)/.test(tela) && /ja_no_evento/.test(tela), 'CPF primeiro: avisa se já está no evento e preenche quem já trabalhou com a organização')
ok(/Empresa em que trabalha \*/.test(tela) && /Cadastrar e enviar credencial/.test(tela), 'pede a empresa e diz que a credencial vai ser enviada')

console.log(falhas ? `\n${falhas} falha(s)` : '\nOK')
process.exit(falhas ? 1 : 0)
