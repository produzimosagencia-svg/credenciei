/*
 * QR SEM VALIDADE NO EVENTO (Juan, 12/12/2026, BOOM RAP): o print da credencial vale a qualquer hora, só nos eventos
 * marcados em `sistema_estado.qr_sem_prazo_eventos`. A assinatura continua conferida — código inventado segue recusado.
 *
 * Roda com: node testes/qr-sem-prazo.mjs
 */
import { register } from 'node:module'
import { readFileSync } from 'node:fs'

process.env.CREDENCIAL_SEGREDO = 'segredo-de-teste-do-qr'
register('./_hook-ts.mjs', import.meta.url)
const Q = await import('../lib/credencial-qr.ts')

let falhas = 0
const ok = (c, m) => { if (c) console.log(`  \x1b[32m✓\x1b[0m ${m}`); else { console.log(`  \x1b[31m✗ ${m}\x1b[0m`); falhas++ } }
const ler = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')

const TOKEN = 'TOKEN_DA_PESSOA_1234567890'
const hoje = '2026-12-12'
const agora = new Date('2026-12-12T20:00:00Z')

console.log('O leitor (lib/credencial-qr.ts)')
const montagem = Q.gerarCodigoQR(TOKEN, 'montagem').codigo
const doDia = Q.gerarCodigoQR(TOKEN, 'evento').codigo
ok(Q.lerCodigoQR(montagem, hoje, agora).ok && Q.lerCodigoQR(montagem, hoje, agora, { semPrazo: true }).ok,
  'c3 (o que a credencial mostra) não tem prazo dentro do leitor — a etapa é conferida no scanner')
const forjado = montagem.slice(0, -3) + (montagem.endsWith('AAA') ? 'BBB' : 'AAA')
ok(!Q.lerCodigoQR(forjado, hoje, agora, { semPrazo: true }).ok, 'sem prazo NÃO aceita assinatura errada')
ok(Q.lerCodigoQR(doDia, hoje, agora, { semPrazo: true }).ok, 'o código do dia continua passando')

const fonte = ler('lib/credencial-qr.ts')
ok(/!opcoes\.semPrazo && !janelasAceitas\(agora\)\.includes\(janela\)/.test(fonte), 'c4: sem prazo ignora a janela de 2 min (a assinatura Ed25519 segue conferida)')
ok(/meio !== diaDeHoje && !opcoes\.semPrazo/.test(fonte), 'c2: sem prazo ignora o dia do código')

console.log('O scanner (lib/actions.ts)')
const a = ler('lib/actions.ts')
ok(/\.eq\('chave', 'qr_sem_prazo_eventos'\)/.test(a) && /eventos\[eventoId\] === true/.test(a), 'liga por evento, em sistema_estado.qr_sem_prazo_eventos')
ok(/const qrSemPrazo = await qrSemPrazoNoEvento\(eventoId\)/.test(a)
  && /lerCodigoQR\([^\n]*\{ semPrazo: qrSemPrazo \}\)/.test(a), 'a leitura do portão usa a marcação do evento')
ok(/const etapa = qrSemPrazo \? \{ ok: true as const \} : faseConfere\(leitura\.fase, faseDeHoje\)/.test(a),
  'no evento marcado o print da montagem passa no dia do evento; nos outros a etapa segue valendo')
ok(/QR_SEM_PRAZO_CACHE_MS = 60_000/.test(a) && /return qrSemPrazoCache\?\.eventos\[eventoId\] === true/.test(a),
  'cache curto (roda em toda leitura) e, se o banco falhar, vale a regra normal')
ok(!/export async function qrSemPrazoNoEvento/.test(a), 'não vira ação pública chamável do navegador')

console.log('O que o sistema diz')
const ia = ler('lib/ia/conhecimento.ts')
ok(!/prazo de 5 minutos/.test(ia) && /QR SEM VALIDADE/.test(ia), 'o assistente não fala mais em "prazo de 5 minutos" e conhece a exceção')

console.log(falhas ? `\n\x1b[31m${falhas} falha(s)\x1b[0m` : '\nTudo certo.')
process.exit(falhas ? 1 : 0)
