/*
 * NAVEGADOR DE DENTRO DO APLICATIVO (pedido de 09/12/2026).
 *
 * O link que chega pelo WhatsApp pode abrir DENTRO do próprio WhatsApp (o mesmo vale para Instagram e Facebook). Esse
 * navegador interno guarda o login separado do Chrome/Safari e perde a sessão com facilidade: o supervisor, que entra
 * no sistema várias vezes por evento, tinha de digitar CPF e senha a cada link. No Chrome ou no Safari a sessão já
 * dura (o cookie vale 400 dias e só sai no "Sair").
 *
 * O site NÃO consegue obrigar o WhatsApp a abrir fora — quem decide é o aplicativo. O que dá para fazer é reconhecer o
 * navegador interno e oferecer um toque que leva a mesma página para o navegador do celular:
 *   - Android: `intent://…#Intent;scheme=https;end` — o Android entrega o endereço ao navegador padrão;
 *   - iPhone: `x-safari-https://…` — abre o Safari (iOS 15, 17 e posteriores; no 16 não funciona). Não é API
 *     documentada pela Apple; por isso a tela sempre mostra também o caminho manual e o "Copiar link".
 *
 * Funções puras (sem `window`), para o teste rodar no Node: testes/navegador-interno.mjs.
 */

export type Plataforma = 'android' | 'ios' | 'outro'
export type AppDeOrigem = 'whatsapp' | 'instagram' | 'facebook' | 'outro'

export type Deteccao = {
  /** Está num navegador de dentro de um aplicativo — o login ali não fica salvo como no Chrome/Safari. */
  interno: boolean
  plataforma: Plataforma
  /** Qual aplicativo, quando o navegador se identifica; `null` quando não dá para saber. */
  app: AppDeOrigem | null
}

export type SinaisDoNavegador = {
  /**
   * `window.webkit.messageHandlers` existe: a página está num WKWebView de um aplicativo, que conversa com ele. O
   * Safari (e a janela do Safari que alguns aplicativos abrem) não expõe isso. Pega o navegador interno do iPhone que
   * se apresenta com o user agent IGUAL ao do Safari — o WhatsApp, 09/12/2026: o link da conta comercial abriu dentro
   * dele e o aviso não apareceu.
   */
  pontesDoAplicativo?: boolean
}

/** Reconhece o navegador de dentro de um aplicativo pelo user agent (e, no iPhone, pelos sinais da página). */
export function detectarNavegadorInterno(userAgent: string | null | undefined, sinais: SinaisDoNavegador = {}): Deteccao {
  const ua = String(userAgent ?? '')
  const plataforma: Plataforma = /Android/i.test(ua) ? 'android' : /iPhone|iPad|iPod/i.test(ua) ? 'ios' : 'outro'

  const app: AppDeOrigem | null = /WhatsApp/i.test(ua) ? 'whatsapp'
    : /Instagram/i.test(ua) ? 'instagram'
    : /FBAN|FBAV|FB_IAB|FBIOS/i.test(ua) ? 'facebook'
    : /Line\/|Snapchat|TikTok|musical_ly|LinkedInApp|Twitter/i.test(ua) ? 'outro'
    : null

  // Android: o WebView embutido num aplicativo traz "; wv)" — o Chrome de verdade (e a aba do Chrome que alguns
  // aplicativos abrem, que divide o login com ele) não traz.
  const webviewAndroid = plataforma === 'android' && /;\s*wv\)/.test(ua)
  // iPhone: todo navegador de verdade (Safari, Chrome, Firefox, Edge) termina com "Safari/…"; o WebView de um
  // aplicativo não. O site salvo na tela inicial também não — quem chama descarta esse caso (`instalado`).
  const webviewIos = plataforma === 'ios' && /AppleWebKit/i.test(ua) && !/Safari\//i.test(ua)
  // iPhone com user agent de Safari, mas com as "pontes" de um aplicativo. Chrome, Firefox, Edge e Opera do iPhone
  // também são aplicativos com pontes — e são navegadores de verdade: ficam de fora pelo nome.
  const navegadorDeVerdadeIos = /CriOS|FxiOS|EdgiOS|OPiOS|OPT\//i.test(ua)
  const pontesIos = plataforma === 'ios' && sinais.pontesDoAplicativo === true && !navegadorDeVerdadeIos

  return { interno: app !== null || webviewAndroid || webviewIos || pontesIos, plataforma, app }
}

/**
 * O endereço que leva `url` para o navegador do celular, ou `null` quando não há como (computador, endereço que não
 * é http/https). O `#` do endereço original não vai junto: no Android o `#` é o começo da instrução do `intent`.
 */
export function linkParaONavegador(url: string, plataforma: Plataforma): string | null {
  let u: URL
  try { u = new URL(url) } catch { return null }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
  const esquema = u.protocol.slice(0, -1)
  const semEsquema = `${u.host}${u.pathname}${u.search}`
  if (plataforma === 'android') {
    const volta = `${esquema}://${semEsquema}`
    return `intent://${semEsquema}#Intent;scheme=${esquema};S.browser_fallback_url=${encodeURIComponent(volta)};end`
  }
  if (plataforma === 'ios') return `x-safari-${esquema}://${semEsquema}`
  return null
}

/**
 * Para onde voltar depois do login — só um caminho DESTE site. O `next` vem da barra de endereço, então qualquer um
 * pode escrever ali: endereço de outro site (`//golpe.com`, `https://…`, `/\golpe.com`) não passa, e voltar para o
 * próprio login também não.
 */
export function destinoDepoisDoLogin(next: string | null | undefined): string | null {
  const d = String(next ?? '').trim()
  if (!d || d.length > 2000) return null
  if (!d.startsWith('/') || d.startsWith('//') || d.startsWith('/\\')) return null
  if (/[\u0000-\u001f]/.test(d)) return null
  if (d === '/login' || d.startsWith('/login?') || d.startsWith('/login/')) return null
  return d
}

/**
 * A página que deve abrir no navegador. No login que veio de um link (`/login?next=/admin/…`), é a página do link:
 * lá fora a pessoa pode já estar logada e cai direto nela; se não estiver, o sistema pede o login e volta para ela.
 */
export function paginaParaAbrir(urlAtual: string): string {
  try {
    const u = new URL(urlAtual)
    if (u.pathname === '/login') {
      const destino = destinoDepoisDoLogin(u.searchParams.get('next'))
      if (destino) return `${u.origin}${destino}`
    }
    return u.href
  } catch {
    return urlAtual
  }
}

/** O caminho que a pessoa estava tentando abrir, para o login devolver depois (`/login?next=…`). */
export function loginComVolta(pathname: string, search: string): string {
  const destino = destinoDepoisDoLogin(`${pathname}${search}`)
  if (!destino || destino === '/' || destino === '/admin') return '/login'
  return `/login?next=${encodeURIComponent(destino)}`
}
