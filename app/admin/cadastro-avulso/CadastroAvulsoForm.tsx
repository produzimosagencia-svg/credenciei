'use client'
import { useRef, useState } from 'react'
import { CheckCircle2, AlertTriangle, Sparkles, UserPlus, MessageCircle } from 'lucide-react'
import { cadastrarAvulso, consultarCpfAvulso, type ConsultaAvulso } from '@/lib/actions-avulso'
import { formatCpf, formatTelefone, titleCaseNome, validarCpf } from '@/lib/format'
import { CIDADES_ES } from '@/lib/cidades'
import { useCampoFormatado } from '@/components/inputs'

/*
 * O formulário do CADASTRO AVULSO (Juan, 12/12/2026) — os campos do cadastro de funcionário, mais a EMPRESA que a
 * pessoa diz que é a dela. CPF primeiro: se ela já está no evento, a tela avisa onde (não se cadastra de novo); se já
 * trabalhou com a organização, o resto vem preenchido. Ao enviar, ela entra aprovada e o link da credencial vai pro
 * WhatsApp na hora.
 */
type Form = { empresa: string; cpf: string; nome: string; telefone: string; cidade: string; funcao: string }
const VAZIO: Form = { empresa: '', cpf: '', nome: '', telefone: '', cidade: '', funcao: '' }

export default function CadastroAvulsoForm({ eventoId }: { eventoId: string }) {
  const [form, setForm] = useState<Form>(VAZIO)
  const [consulta, setConsulta] = useState<ConsultaAvulso | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [feito, setFeito] = useState<{ nome: string; telefone: string; mensagemEnviada: boolean } | null>(null)
  const ultimaConsulta = useRef('')
  const set = (k: keyof Form, v: string) => setForm(f => ({ ...f, [k]: v }))
  const campoNome = useCampoFormatado(titleCaseNome, v => set('nome', v))

  const onCpf = async (valor: string) => {
    set('cpf', valor)
    setErro(null)
    const d = valor.replace(/\D/g, '')
    if (d.length < 11) { setConsulta(null); ultimaConsulta.current = ''; return }
    if (!validarCpf(d)) { setConsulta({ tipo: 'invalido' }); return }
    if (ultimaConsulta.current === d) return
    ultimaConsulta.current = d
    const r = await consultarCpfAvulso(eventoId, d).catch(() => null)
    if (!r || ultimaConsulta.current !== d) return
    if ('erro' in r) { setErro(r.erro); return }
    setConsulta(r)
    if (r.tipo === 'novo' && r.anterior) {
      const a = r.anterior
      setForm(f => ({
        ...f,
        nome: f.nome || titleCaseNome(a.nome),
        telefone: f.telefone || formatTelefone(a.telefone),
        cidade: f.cidade || a.cidade,
        empresa: f.empresa || a.empresa,
      }))
    }
  }

  const bloqueiaEnvio = consulta?.tipo === 'ja_no_evento' || consulta?.tipo === 'bloqueado' || consulta?.tipo === 'invalido'

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (enviando || bloqueiaEnvio) return
    setEnviando(true)
    setErro(null)
    const r = await cadastrarAvulso(eventoId, form).catch(() => ({ ok: false as const, erro: 'Sem conexão. Tente de novo.' }))
    setEnviando(false)
    if (!r.ok) { setErro(r.erro); return }
    setFeito({ nome: r.nome, telefone: r.telefone, mensagemEnviada: r.mensagemEnviada })
  }

  const recomecar = () => {
    setForm(VAZIO); setConsulta(null); setErro(null); setFeito(null); ultimaConsulta.current = ''
  }

  if (feito) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-5 text-center space-y-3">
        <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
        <p className="text-slate-800 font-bold text-lg">{feito.nome} está cadastrado(a)</p>
        {feito.mensagemEnviada ? (
          <p className="text-slate-600 text-sm flex items-start justify-center gap-1.5">
            <MessageCircle className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>O link da credencial está indo agora para o WhatsApp <b>{formatTelefone(feito.telefone)}</b>. É só a pessoa abrir e mostrar o QR Code no leitor.</span>
          </p>
        ) : (
          <p className="text-amber-700 text-sm">O cadastro entrou, mas a mensagem do WhatsApp está desligada no sistema. A pessoa pode passar pelo Registrar ponto.</p>
        )}
        <button type="button" onClick={recomecar} className="btn btn-primario btn-lg w-full justify-center">
          <UserPlus className="w-4 h-4 shrink-0" /> Cadastrar outra pessoa
        </button>
      </div>
    )
  }

  return (
    <form onSubmit={enviar} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-4">
      <Campo label="CPF *">
        <input required value={form.cpf} onChange={e => void onCpf(formatCpf(e.target.value))} placeholder="000.000.000-00" className="input" inputMode="numeric" autoFocus />
        {consulta?.tipo === 'invalido' && <p className="text-red-500 text-xs mt-1">CPF inválido. Confira os 11 dígitos.</p>}
        {consulta?.tipo === 'bloqueado' && (
          <Aviso tom="perigo">Este CPF está bloqueado neste evento. Não libere a entrada — fale com a organização.</Aviso>
        )}
        {consulta?.tipo === 'ja_no_evento' && (
          <Aviso tom="atencao">
            <b>{consulta.nome}</b> já está cadastrado(a) neste evento{consulta.setor ? <>, na equipe <b>{consulta.setor}</b></> : null}.
            {consulta.baixa ? ' Está com baixa na equipe — fale com a organização.'
              : consulta.pendente ? ' Está aguardando a aprovação do supervisor da equipe.'
                : ' É só ler o QR Code da credencial dele(a) no Scanner.'}
          </Aviso>
        )}
        {consulta?.tipo === 'novo' && consulta.anterior && (
          <p className="flex items-center gap-1 text-brand-600 text-xs mt-1">
            <Sparkles className="w-3 h-3 shrink-0" /> Já trabalhou com a organização: preenchemos os dados. Confira com a pessoa.
          </p>
        )}
      </Campo>
      <Campo label="Empresa em que trabalha *">
        <input required value={form.empresa} onChange={e => set('empresa', e.target.value)} placeholder="Ex: DVIX, Bar, Limpeza…" className="input" maxLength={80} />
      </Campo>
      <Campo label="Nome completo *">
        <input required value={form.nome} {...campoNome} placeholder="Nome completo" className="input" />
      </Campo>
      <Campo label="WhatsApp *">
        <input required value={form.telefone} onChange={e => set('telefone', formatTelefone(e.target.value))} placeholder="(27) 99999-9999" className="input" inputMode="tel" />
        <p className="text-slate-400 text-xs mt-1">É por ele que a credencial chega.</p>
      </Campo>
      <Campo label="Cidade onde mora *">
        <input required value={form.cidade} onChange={e => set('cidade', e.target.value)} list="cidades-avulso" placeholder="Ex: Vitória, Vila Velha…" className="input" autoComplete="address-level2" />
        <datalist id="cidades-avulso">{CIDADES_ES.map(c => <option key={c} value={c} />)}</datalist>
      </Campo>
      <Campo label="Função (opcional)">
        <input value={form.funcao} onChange={e => set('funcao', e.target.value)} placeholder="Ex: Garçom, Caixa, Segurança…" className="input" maxLength={80} />
      </Campo>
      {erro && <Aviso tom="perigo">{erro}</Aviso>}
      <button type="submit" disabled={enviando || bloqueiaEnvio} className="btn btn-primario btn-lg w-full justify-center disabled:opacity-60">
        <UserPlus className="w-4 h-4 shrink-0" /> {enviando ? 'Cadastrando…' : 'Cadastrar e enviar credencial'}
      </button>
      <p className="text-slate-400 text-xs text-center">A pessoa entra aprovada, na equipe &quot;Cadastro avulso&quot; do evento.</p>
    </form>
  )
}

function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label className="text-sm font-medium text-slate-700">{label}</label>
      {children}
    </div>
  )
}

function Aviso({ tom, children }: { tom: 'perigo' | 'atencao'; children: React.ReactNode }) {
  const cor = tom === 'perigo' ? 'bg-red-50 border-red-200 text-red-700' : 'bg-amber-50 border-amber-200 text-amber-800'
  return (
    <div className={`mt-1.5 flex items-start gap-2 border rounded-xl px-3 py-2 text-sm ${cor}`}>
      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
      <span>{children}</span>
    </div>
  )
}
