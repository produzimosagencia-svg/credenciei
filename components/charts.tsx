// Gráficos do painel — HTML/SVG puro (server components, zero JS no cliente).
// Regras seguidas (skill dataviz): magnitude usa UM tom só (roxo da marca);
// identidade de etapa usa a paleta validada contra daltonismo
// (verde/azul/âmbar, todos os checks do validador passando); texto sempre em
// tons neutros (a cor fica na marca do gráfico, nunca no texto); números com
// tabular-nums; gap de 2px entre fatias; rótulo direto em tudo (sem depender
// de cor pra identificar nada). Marcas com gradiente sutil + brilho (glow) e
// entrada em cascata (stagger) pra dar mais vida, sem virar decoração vazia
// (skill UI wiki: stagger < 50ms/item, gradiente que "não dá pra perceber
// que é gradiente", sombra colorida pra profundidade).

/**
 * Cor de etapa. São as MESMAS três cores de status do sistema (sucesso,
 * acento, aviso) — não uma paleta paralela só pra gráfico. Continua
 * CVD-safe sobre fundo claro.
 */
export const COR_ETAPA = {
  entrada: '#FF4A0F',
  // Variáveis (globals.css) porque o "meio" é branco no tema escuro e
  // quase preto no claro — um valor fixo sumiria num dos dois.
  meio: 'var(--grafico-meio)',
  fim: 'var(--grafico-fim)',
} as const

const pct = (valor: number, total: number) => (total > 0 ? Math.round((valor / total) * 100) : 0)

/**
 * Trio de barras de progresso por etapa (Entrada/Meio/Saída), com a cor de
 * identidade de cada etapa. Usado nas telas de evento e de setor.
 */
export function ProgressoEtapas({ itens }: { itens: { label: string; valor: number; total: number; cor: string }[] }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-5">
      {itens.map((item, i) => (
        <div key={item.label}>
          <div className="flex items-baseline justify-between gap-2 mb-1.5">
            <p className="flex items-center gap-1.5 text-slate-600 text-xs font-semibold">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: item.cor }} />
              {item.label}
            </p>
            <p className="text-slate-500 text-xs tabular-nums shrink-0">
              {item.valor}/{item.total} <span className="text-slate-400">· {pct(item.valor, item.total)}%</span>
            </p>
          </div>
          <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="barra-entrada h-full rounded-full"
              style={{
                width: `${pct(item.valor, item.total)}%`,
                background: item.cor,
                animationDelay: `${Math.min(i, 8) * 45}ms`,
              }}
            />
          </div>
        </div>
      ))}
    </div>
  )
}
