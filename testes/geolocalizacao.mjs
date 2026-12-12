/*
 * LOCALIZAÇÃO DO OPERADOR EM TODA LEITURA (pedido do Juan, 08/10/2026). Scanner (QR e rosto) e Registro de ponto
 * gravam onde o aparelho do operador estava; fora do raio do local do evento a batida vale, mas fica marcada para a
 * conferência interna (só admin/master veem). O operador é obrigado a ter a localização ligada; o colaborador não
 * vê nada disso.
 *
 * Roda com: node testes/geolocalizacao.mjs
 */
import { register } from 'node:module'
import { readFileSync } from 'node:fs'

register('./_hook-ts.mjs', import.meta.url)
const G = await import('../lib/geo-local.ts')

let falhas = 0
const ok = (c, m) => { if (c) console.log(`  \x1b[32m✓\x1b[0m ${m}`); else { console.log(`  \x1b[31m✗ ${m}\x1b[0m`); falhas++ } }
const ler = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')

const sambao = { latitude: -20.3157, longitude: -40.3584, raioM: 800 }
console.log('Regra')
ok(G.distanciaMetros(sambao, sambao) === 0, 'mesmo ponto = 0 m')
const aribiri = { latitude: -20.3530, longitude: -40.3200 } // Grande Aribiri (Vila Velha)
ok(G.distanciaMetros(sambao, aribiri) > 5000, 'Sambão → Aribiri dá mais de 5 km')
ok(G.avaliarLocal({ latitude: -20.3160, longitude: -40.3586, precisao: 20 }, sambao).foraDoLocal === false, 'no estádio: dentro do local')
ok(G.avaliarLocal({ ...aribiri, precisao: 15 }, sambao).foraDoLocal === true, 'em Aribiri: fora do local')
const naBorda = { latitude: -20.3157 + 0.0081, longitude: -40.3584, precisao: 250 } // ~900 m, com 250 m de erro
ok(G.avaliarLocal(naBorda, sambao).foraDoLocal === false, 'a imprecisão do GPS conta a favor (não marca fora por erro do aparelho)')
ok(G.avaliarLocal(null, sambao).foraDoLocal === null && G.avaliarLocal({ latitude: -20, longitude: -40 }, null).foraDoLocal === null, 'sem posição ou sem local configurado: não afirma nada')
ok(G.posicaoValida({ latitude: 0, longitude: 0 }) === null && G.posicaoValida({ latitude: 'x' }) === null && G.posicaoValida({ latitude: -20.3, longitude: -40.3, precisao: 12.7 })?.precisao === 13, 'posição inválida é descartada; precisão arredondada')
ok(G.descreverDistancia(3200) === 'a 3,2 km do local' && G.descreverDistancia(450) === 'a 450 m do local', 'texto da distância')

console.log('\nLigação')
const acoes = ler('lib/actions.ts')
ok(/local\?: Posicao \| null/.test(acoes) && /gravarLeituraQR\(\{ eventoId, perfilId, tipo: 'credencial', qrData, resultado: final, local \}\)/.test(acoes), 'toda leitura do scanner grava a localização no histórico de leituras')
ok(/criado_por_perfil_id: perfil\.id,\s*\n\s*origem,/.test(acoes), 'a batida do scanner grava QUEM leu (qualquer papel)')
ok((acoes.match(/marcarLocalDaBatida\(/g) ?? []).length >= 3, 'scanner/rosto e Registro de ponto marcam a batida com distância e "fora do local"')
ok(/latitude\|longitude\|precisao_m\|distancia_m\|fora_do_local/.test(acoes), 'sem a migração, a leitura grava como antes')
for (const [arq, nome] of [['app/scan/ScannerView.tsx', 'leitor de QR'], ['app/scan/FaceScannerView.tsx', 'leitor de rosto'], ['app/admin/localizar/LocalizarFuncionario.tsx', 'Registro de ponto']]) {
  const t = ler(arq)
  ok(/useLocalizacaoOperador\(localizacaoAtiva\)/.test(t) && /<BloqueioSemLocalizacao/.test(t), `${nome}: localização obrigatória quando o evento tem local no mapa (sem ela, aviso e leitor bloqueado)`)
}
// Evento SEM local no mapa: o leitor não pede nem trava pela localização (Juan, 12/12/2026, BOOM RAP).
{
  const hook = ler('components/LocalizacaoOperador.tsx')
  ok(/export function useLocalizacaoOperador\(ativa = true\)/.test(hook) && /if \(!ativa\) return/.test(hook) && /const bloqueado = ativa && /.test(hook), 'sem local no mapa: o leitor não pede GPS e não bloqueia')
  const internos = ler('lib/internos-servidor.ts')
  ok(/export async function eventosComLocalNoMapa/.test(internos) && /local_latitude != null && e\.local_longitude != null/.test(internos), 'só evento com latitude e longitude no mapa exige a localização')
  const router = ler('app/scan/ScannerRouter.tsx')
  ok((router.match(/localizacaoAtiva=\{!eventosComLocal \|\| eventosComLocal\.includes\(eventoAtivo\)\}/g) ?? []).length === 2, 'QR e rosto recebem a regra do evento escolhido')
  for (const pg of ['app/scan/page.tsx', 'app/admin/scanner/page.tsx']) ok(/eventosComLocal=\{eventosComLocal\}/.test(ler(pg)), `${pg}: passa os eventos com local ao leitor`)
  ok(/localizacaoAtiva=\{localizacaoAtiva\}/.test(ler('app/admin/localizar/page.tsx')), 'Registro de ponto recebe a regra do evento')
}
ok(!/useLocalizacaoOperador|BloqueioSemLocalizacao/.test(ler('app/credential/[token]/page.tsx') + ler('app/credential/[token]/CheckinPresenca.tsx')), 'a credencial do colaborador não mostra nenhum aviso de localização')
ok(/ehMaster\(perfil\.role\) \|\| perfil\.role === 'admin'/.test(ler('app/admin/eventos/[id]/fornecedor/[fid]/page.tsx')), '"fora do local" só aparece para admin/master')
ok(/local_raio_m integer not null default 800/.test(ler('supabase/upgrade-geolocalizacao-operador.sql')), 'migração: local do evento com raio padrão de 800 m')


console.log('\nO mapa (Editar evento): pino, raio por evento e endereço')
const mapa = ler("app/admin/eventos/[id]/editar/LocalNoMapa.tsx")
ok(/import\('leaflet'\)/.test(mapa), 'usa um mapa de verdade (Leaflet), não só um texto de lat/lng')
ok(/L\.circle\(\[lat, lng\], \{/.test(mapa) && /radius: raioM/.test(mapa), 'desenha o círculo do raio em volta do pino')
ok(/draggable: true/.test(mapa) && /mapa\.on\('click'/.test(mapa), 'o pino se move arrastando ou tocando no mapa')
ok(/value={raioM}/.test(mapa) && !/const raioM = 800\b/.test(mapa), 'o raio é um campo editável por evento, não um número fixo')
ok(/obterEnderecoAproximado\(lat, lng\)/.test(mapa), 'busca o endereço do ponto (mostrado acima do mapa)')
ok(/obterEnderecoAproximado/.test(ler('lib/actions.ts')) && /podeGerenciarEventos\(perfil\)/.test(ler('lib/actions.ts').slice(ler('lib/actions.ts').indexOf('export async function obterEnderecoAproximado'))), 'o endereço só é buscado por quem gerencia eventos')


console.log('\nMeio assistido também espera as 4 horas desde a entrada (VITAL, 08/10/2026: era registrado minutos depois)')
const iniAssistida = acoes.indexOf('export async function registrarPresencaAssistida')
const fimAssistida = acoes.indexOf('\nexport ', iniAssistida + 10)
const assistida = acoes.slice(iniAssistida, fimAssistida)
ok(/if \(momento === 'meio'\) \{\s*\n\s*const entradaDoMeio = await entradaDoTurno/.test(assistida), 'o registro assistido confere a janela do meio antes de salvar a foto')
ok(assistida.indexOf("momento === 'meio'") < assistida.indexOf('.upload('), 'a checagem vem ANTES do upload da foto (não desperdiça a foto numa tentativa recusada)')
ok(/O meio só abre 4 horas depois da entrada/.test(assistida), 'o operador vê o horário exato em que pode registrar')

console.log('\nAlerta de "fora do local" para quem administra')
const alerta = ler('lib/alertas-local.ts')
ok(/fora_do_local', true\)/.test(alerta) && /\.eq\('data_ref', diaBRT\(\)\)/.test(alerta), 'busca as batidas de HOJE marcadas fora do local')
const pagina = ler('app/admin/eventos/[id]/page.tsx')
ok(/ehMaster\(perfil\?\.role\) \|\| perfil\?\.role === 'admin'/.test(pagina) && /batidasForaDoLocalHoje\(id\)/.test(pagina), 'o alerta só é buscado para quem administra o evento')
ok(/<AlertaForaDoLocal/.test(pagina), 'o alerta aparece na tela do evento')

console.log('\nO campo "Local" do evento passa a ser o endereço (preenchido pelo mapa)')
ok(/name="local" value={local}/.test(mapa), 'o campo Local vira o endereço, preenchido pelo mapa')
ok(/if \(e && !localTocadoPeloUsuario\) setLocal\(e\)/.test(mapa), 'o endereço achado no mapa preenche o campo, a não ser que o admin já tenha editado à mão')


console.log('\nSalvar o local não leva para fora de Editar evento (achado 08/10/2026: o save redirecionava no meio do ajuste do pino)')
ok(/export async function salvarLocalDoEvento/.test(acoes), 'existe uma ação própria para salvar só o local')
const salvarLocal = acoes.slice(acoes.indexOf('export async function salvarLocalDoEvento'), acoes.indexOf('export type ConfiguracaoDoMeio'))
ok(!/redirect\(/.test(salvarLocal), 'essa ação nunca redireciona')
ok(/onClick={salvarLocal}/.test(mapa) && /startTransition\(async \(\) => \{/.test(mapa) && /router\.refresh\(\)/.test(mapa), 'o botão chama a ação direto e só atualiza os dados (sem navegar)')
ok(/<button type="button" onClick={salvarLocal}/.test(mapa), 'o botão não é "submit" do form grande da página')


console.log('\nFora do local do evento: BLOQUEIA (não é mais só marca) — pedido do Juan, 08/10/2026, depois de testar o próprio QR fora do estádio')
const autoriza = acoes.slice(acoes.indexOf('async function autorizarPresenca'), acoes.indexOf('\nasync function', acoes.indexOf('async function autorizarPresenca') + 10))
ok(/foraDoLocal: true,/.test(autoriza) && /success: false,/.test(autoriza.slice(autoriza.indexOf('foraDoLocal: true,') - 200)), 'o scanner recusa (success:false) quando o aparelho do operador está fora do raio')
ok(autoriza.indexOf('FORA DO LOCAL DO EVENTO') < autoriza.indexOf("if ('reabrir' in decidido)") && autoriza.indexOf('FORA DO LOCAL DO EVENTO') < autoriza.lastIndexOf('if (apenasConferir) {'), 'a recusa acontece ANTES das duas prévias (entrada normal e volta ao trabalho) — o operador nem chega a ver "Confirme para registrar"')
ok(/if \(!posOperador\) return \{ success: false, semLocalizacao: true/.test(autoriza) && /if \(foraDoLocal\) \{/.test(autoriza), 'sem conseguir confirmar a localização, também bloqueia — como "sem localização", não como "fora do local" (12/10/2026)')
ok(/if \(localEvento\) \{/.test(autoriza), 'só bloqueia quando o evento TEM local configurado — sem isso, nada muda')
const assistidaFull = acoes.slice(acoes.indexOf('export async function registrarPresencaAssistida'), acoes.indexOf('\nexport ', acoes.indexOf('export async function registrarPresencaAssistida') + 10))
ok(/if \(!posOperador\) return \{ error: MENSAGEM_SEM_LOCALIZACAO \}/.test(assistidaFull) && /if \(foraDoLocal\) \{/.test(assistidaFull), 'o Registro de ponto (assistido) tem a mesma trava')
ok(assistidaFull.indexOf('FORA DO LOCAL DO EVENTO') < assistidaFull.indexOf('.upload('), 'e confere ANTES de subir a foto (não desperdiça a captura)')

ok(/foraDoLocal: \{ fundo: 'bg-red-700', icone: '📍', titulo: 'FORA DO LOCAL DO EVENTO' \}/.test(ler('app/scan/ScannerView.tsx')), 'o leitor de QR mostra a categoria própria, vermelha de verdade')
ok(/foraDoLocal: \{ fundo: 'bg-red-700', icone: '📍', titulo: 'FORA DO LOCAL DO EVENTO' \}/.test(ler('app/scan/FaceScannerView.tsx')), 'o leitor de rosto também')
ok(/resultado === 'fora_do_local'|if \(r\.foraDoLocal\) return 'fora_do_local'/.test(acoes), 'a recusa fica no histórico de leituras com o próprio rótulo')

console.log('\nLocalização APROXIMADA não prova "fora do local" (Juan, 12/10/2026 — Flávia/Mara, ±500 m e ±50 km viraram "a 8 km")')
const geo = ler('lib/geo-local.ts')
ok(/export const PRECISAO_MAXIMA_PROVA_M = 100/.test(geo) && /if \(!provaDeLocal\(pos\.precisao\)\) return \{ distanciaM, foraDoLocal: null, imprecisa: true \}/.test(geo), 'além do raio, só é "fora" com a precisão conhecida e até 100 m; senão é "imprecisa"')
ok(/if \(imprecisa\) \{\s*return \{ success: false, localImpreciso: true/.test(autoriza), 'o leitor recusa pedindo a localização precisa, sem marcar "fora do local"')
ok(/resultado: 'localizacao_imprecisa'/.test(assistidaFull) && /if \(imprecisa\) \{/.test(assistidaFull), 'o Registro de ponto grava a tentativa como "localização imprecisa", nunca como "fora do local"')
const alertas = ler('lib/alertas-local.ts')
ok(/l\.latitude != null && provaDeLocal\(l\.precisao_m as number \| null\)/.test(alertas) && /const fora = provaDeLocal\(pos\?\.precisao\) &&/.test(alertas), 'as listas e o relatório de "fora do local" só mostram o que tem prova (posição + precisão até 100 m)')
const checkin = ler('app/credential/[token]/CheckinPresenca.tsx')
ok(/precisao: pos\.coords\.accuracy/.test(checkin) && /posicao\?\.precisao \?\? null\)/.test(checkin), 'o celular da própria pessoa passa a mandar a precisão')

console.log(falhas ? `\n${falhas} falha(s)` : '\nOK')
process.exit(falhas ? 1 : 0)
