/*
 * NAVEGADOR DE DENTRO DO APLICATIVO (09/12/2026): o link do WhatsApp que abre dentro do WhatsApp perde o login. O
 * sistema reconhece esse navegador e, assim que a página carrega, abre a janela "Abrir no navegador" com UMA ação só
 * (Android: intent://; iPhone: x-safari-https://). Quando precisa pedir login, volta depois para a página do link
 * (`/login?next=`).
 *
 * Roda com: node testes/navegador-interno.mjs
 */
import { readFileSync } from 'node:fs'
import { detectarNavegadorInterno, linkParaONavegador, destinoDepoisDoLogin, paginaParaAbrir, loginComVolta } from '../lib/navegador-interno.ts'

const raiz = new URL('..', import.meta.url).pathname
const ler = c => readFileSync(raiz + c, 'utf8')
let falhas = 0
const ok = (c, m) => { if (!c) falhas++; console.log(`  ${c ? '\x1b[32m✓' : '\x1b[31m✗'}\x1b[0m ${m}`) }

const UA = {
  chromeAndroid: 'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.135 Mobile Safari/537.36',
  webviewAndroid: 'Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36',
  whatsappAndroid: 'Mozilla/5.0 (Linux; Android 13; moto g54; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36 WhatsApp/2.24.25.78',
  instagramAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36 Instagram 359.0.0.48.92 Android',
  safariIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  chromeIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  webviewIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  whatsappIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 WhatsApp/26.41.10',
  facebookIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/480.0.0.38.107]',
  computador: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
}
const d = k => detectarNavegadorInterno(UA[k])

console.log('1 · Quem está dentro de um aplicativo')
ok(d('whatsappAndroid').interno && d('whatsappAndroid').app === 'whatsapp' && d('whatsappAndroid').plataforma === 'android', 'WhatsApp no Android')
ok(d('whatsappIphone').interno && d('whatsappIphone').app === 'whatsapp' && d('whatsappIphone').plataforma === 'ios', 'WhatsApp no iPhone')
ok(d('webviewAndroid').interno && d('webviewAndroid').app === null, 'navegador interno do Android que não diz o nome do aplicativo ("; wv)")')
ok(d('webviewIphone').interno && d('webviewIphone').plataforma === 'ios', 'navegador interno do iPhone (sem "Safari/" no fim)')
ok(detectarNavegadorInterno(UA.safariIphone, { pontesDoAplicativo: true }).interno, 'iPhone com user agent IGUAL ao do Safari, mas com as pontes de um aplicativo (o WhatsApp comercial, 09/12/2026)')
ok(d('instagramAndroid').app === 'instagram' && d('facebookIphone').app === 'facebook' && d('facebookIphone').interno, 'Instagram e Facebook também')

console.log('\n2 · Quem NÃO vê o aviso')
ok(!d('chromeAndroid').interno, 'Chrome no Android (inclui a aba do Chrome que alguns aplicativos abrem — divide o login com o Chrome)')
ok(!d('safariIphone').interno && !d('chromeIphone').interno, 'Safari e Chrome no iPhone')
ok(!detectarNavegadorInterno(UA.chromeIphone, { pontesDoAplicativo: true }).interno && !detectarNavegadorInterno(UA.safariIphone, { pontesDoAplicativo: false }).interno, 'Chrome do iPhone (que também tem pontes) e Safari sem pontes: não — no Safari a janela abriria o próprio Safari, um vai e volta')
ok(!detectarNavegadorInterno(UA.chromeAndroid, { pontesDoAplicativo: true }).interno, 'as pontes só contam no iPhone')
ok(!d('computador').interno && d('computador').plataforma === 'outro', 'computador')
ok(!detectarNavegadorInterno('').interno && !detectarNavegadorInterno(null).interno, 'sem user agent: não mostra nada')
const aviso = ler('components/AvisoNavegadorInterno.tsx')
ok(/display-mode: standalone/.test(aviso) && /\.standalone === true/.test(aviso), 'site salvo na tela inicial (iPhone não manda "Safari/") não vê o aviso')

console.log('\n3 · O link que leva para o navegador do celular')
const pag = 'https://credenciei.com.br/admin/eventos/abc/presenca?ver=entrada&dia=2026-12-09#topo'
const android = linkParaONavegador(pag, 'android')
ok(android === 'intent://credenciei.com.br/admin/eventos/abc/presenca?ver=entrada&dia=2026-12-09#Intent;scheme=https;S.browser_fallback_url=https%3A%2F%2Fcredenciei.com.br%2Fadmin%2Feventos%2Fabc%2Fpresenca%3Fver%3Dentrada%26dia%3D2026-12-09;end', 'Android: intent:// com o mesmo caminho e a mesma busca, para o navegador padrão (sem fixar o Chrome)')
ok(linkParaONavegador(pag, 'ios') === 'x-safari-https://credenciei.com.br/admin/eventos/abc/presenca?ver=entrada&dia=2026-12-09', 'iPhone: x-safari-https://')
ok(linkParaONavegador(pag, 'outro') === null && linkParaONavegador('javascript:alert(1)', 'android') === null && linkParaONavegador('nada', 'ios') === null, 'computador, javascript: e lixo não viram link')

console.log('\n4 · Depois do login, volta para a página do link')
ok(destinoDepoisDoLogin('/admin/eventos/abc/aprovacoes') === '/admin/eventos/abc/aprovacoes' && destinoDepoisDoLogin('/admin/x?ver=meio&dia=2026-12-09') === '/admin/x?ver=meio&dia=2026-12-09', 'caminho do próprio site passa (com a busca)')
ok([null, '', 'https://golpe.com', '//golpe.com', '/\\golpe.com', 'golpe.com', '/login', '/login?next=/admin', '/a\nb', 'x'.repeat(10) + '/'].every(v => destinoDepoisDoLogin(v) === null), 'outro site, //, /\\, sem barra, o próprio login e caractere de controle não passam')
ok(loginComVolta('/admin/eventos/abc/presenca', '?ver=entrada') === '/login?next=%2Fadmin%2Feventos%2Fabc%2Fpresenca%3Fver%3Dentrada', 'o proxy guarda a página pedida em ?next=')
ok(loginComVolta('/admin', '') === '/login' && loginComVolta('/', '') === '/login', 'início do painel: /login sem ?next (é para lá que o login já vai)')
ok(paginaParaAbrir('https://credenciei.com.br/login?next=%2Fadmin%2Feventos%2Fabc%2Faprovacoes') === 'https://credenciei.com.br/admin/eventos/abc/aprovacoes', 'no login vindo de um link, o botão abre a PÁGINA do link (no navegador a pessoa pode já estar logada)')
ok(paginaParaAbrir('https://credenciei.com.br/login?next=https%3A%2F%2Fgolpe.com') === 'https://credenciei.com.br/login?next=https%3A%2F%2Fgolpe.com', '…mas nunca outro site')
ok(paginaParaAbrir('https://credenciei.com.br/supervisor/criar-senha/abc') === 'https://credenciei.com.br/supervisor/criar-senha/abc', 'fora do login, abre a própria página (o link de criar senha só vale quando a senha é criada)')

console.log('\n5 · A janela')
const proxy = ler('proxy.ts')
ok(/NextResponse\.redirect\(new URL\(loginComVolta\(pathname, request\.nextUrl\.search\), request\.url\)\)/.test(proxy), 'proxy: sem sessão vai para o login COM a página pedida')
const login = ler('app/login/page.tsx')
ok(/destinoDepoisDoLogin\(new URLSearchParams\(window\.location\.search\)\.get\('next'\)\)/.test(login) && /window\.location\.href = volta \?\? '\/admin'/.test(login), 'login: depois de entrar, vai para o ?next (conferido) ou para /admin')
ok(/<AvisoNavegadorInterno \/>\s*<SignIn1 /.test(login) && !/aviso/.test(ler('components/ui/modern-stunning-sign-in.tsx')), 'login: a janela junto da tela de entrada (o cartão não mudou)')
ok(/<AvisoNavegadorInterno \/>/.test(ler('app/supervisor/criar-senha/[token]/ConteudoCriarSenha.tsx')) && /<AvisoNavegadorInterno \/>/.test(ler('components/AppShell.tsx')), 'criar senha do supervisor e painel também')
ok(/role="dialog" aria-modal="true"/.test(aviso) && /fixed inset-0 z-\[100\]/.test(aviso), 'é uma janela sobre a tela inteira, já ao carregar')
ok(/createPortal\(/.test(aviso) && /document\.body/.test(aviso), 'desenhada no <body> (o desfoque do cartão de login prenderia um fixed dentro dele)')
const antesDaFalha = aviso.slice(aviso.indexOf('role="dialog"'), aviso.indexOf("{(fase === 'falhou' || !link) && ("))
ok(!/Cancelar|Continuar aqui|Agora não/i.test(antesDaFalha) && /Abrir no \$\{nomeNavegador\}/.test(antesDaFalha), 'uma ação só: "Abrir no navegador/Safari" — sem Cancelar')
ok(/const ESPERA_MS = 2500/.test(aviso) && /if \(!saiuDaTela\.current\) setFase\(f => \(f === 'abrindo' \? 'falhou' : f\)\)/.test(aviso) && /Continuar aqui mesmo/.test(aviso.slice(aviso.indexOf("{(fase === 'falhou' || !link) && ("))), 'só se o celular não abrir: caminho manual, Copiar link e "Continuar aqui mesmo" (ninguém fica preso)')
ok(/visibilityState === 'hidden'\) saiuDaTela\.current = true/.test(aviso) && /Pronto, abriu no/.test(aviso), 'abriu no navegador e a pessoa voltou ao WhatsApp: "Pronto, abriu" (não pede de novo)')
ok(/CHAVE_TENTOU/.test(aviso) && /useState<'pronto' \| 'abrindo' \| 'falhou' \| 'saiu'>\(\(\) => \(tentouHaPouco\(\) \? 'falhou' : 'pronto'\)\)/.test(aviso), 'voltou de uma página de erro depois de tocar: já cai no "Não abriu?" (sem vai e volta)')
ok(/useSyncExternalStore\(nadaMuda, lerAmbiente, \(\) => '' as const\)/.test(aviso), 'no servidor não desenha nada (sem diferença na hidratação)')
ok(!/toques/.test(aviso) && !/diagnostico/i.test(aviso.replace(/\/\*[\s\S]*?\*\//g, '')) && !/addEventListener\('click'/.test(aviso), 'nenhum painel escondido: clique nenhum abre diagnóstico (Juan, 10/12/2026)')

console.log(falhas ? `\n\x1b[31m${falhas} falha(s)\x1b[0m` : '\n\x1b[32mTudo certo.\x1b[0m')
process.exit(falhas ? 1 : 0)
