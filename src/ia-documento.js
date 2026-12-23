/**
 * Leitura do documento que o CANDIDATO manda: currículo, carteira de trabalho
 * digital, RG, CPF.
 *
 * Separado da leitura de comprovante (ia-visao.js) porque o que se procura é
 * outra coisa, e misturar as duas instruções faria o modelo procurar valor de
 * nota fiscal num currículo.
 *
 * Mesma divisão do resto do robô: o MODELO lê e propõe, o CÓDIGO confere, o
 * RH decide. CPF com dígito verificador errado não vale; o que a foto diz só
 * preenche o que está vazio na ficha (ver /api/integracao/candidatura/documento).
 *
 * O documento é opcional para o candidato (regra do dono, 13/09/2026): quem
 * não quiser mandar segue a candidatura normalmente.
 */
import { modelosDeVisao } from './comprovantes/ia-visao.js'

const CHAVE = process.env.GEMINI_API_KEY || ''
const PRAZO_MS = Number(process.env.IA_DOCUMENTO_PRAZO_MS || 30000)
const ENDPOINT_FIXO = process.env.IA_DOCUMENTO_ENDPOINT || null

export const TIPOS_DOCUMENTO = [
  'curriculo', 'ctps', 'rg', 'cpf', 'cnh',
  // Os da contratação, pedidos pelo RH depois de aprovado.
  'comprovante_residencia', 'pis', 'titulo_eleitor', 'reservista', 'certidao', 'foto3x4',
  'outro',
]

/** O RH aceita até 10 MB; maior que isso nem vale ler. */
export const MAX_DOCUMENTO_BYTES = 10 * 1024 * 1024

const INSTRUCOES = `Você lê um documento que um candidato a vaga de obra mandou pelo WhatsApp.
Diga o que ele é e extraia só o que está ESCRITO nele. Nunca invente.

- tipo: "curriculo", "ctps" (carteira de trabalho, física ou digital), "rg",
  "cpf", "cnh", "comprovante_residencia" (conta de luz, água, telefone),
  "pis" (cartão ou extrato com o PIS/NIS/NIT), "titulo_eleitor",
  "reservista", "certidao" (nascimento ou casamento), "foto3x4" (só o rosto,
  foto de documento) ou "outro".
- nome: nome completo como está no documento. Vazio se não houver.
- cpf: só os números, se estiver escrito. Vazio se não houver.
- rg: número do RG, se estiver escrito. Vazio se não houver.
- resumo: UMA frase com a experiência profissional que aparece (funções,
  empresas, tempo). Sem endereço, telefone, CPF ou dado pessoal. Vazio se não
  houver experiência no documento.
- vinculos: SÓ para carteira de trabalho (ctps). Um item para CADA contrato de
  trabalho que aparece, do jeito que está escrito, sem pular nenhum:
    empresa: nome do empregador;
    funcao: o cargo/ocupação registrado (ex.: "Pedreiro", "Servente de obras");
    admissao: data de admissão, no formato AAAA-MM-DD (ou AAAA-MM se só houver
      mês e ano);
    saida: data de saída/desligamento no mesmo formato. Deixe VAZIO se o
      contrato está em aberto (sem data de saída).
  Não deduza data nem função que não esteja escrita: campo ilegível fica
  vazio. Para qualquer outro tipo de documento, vinculos é uma lista vazia.
- confianca: "alta" se a imagem está legível, "baixa" se não.`

const ESQUEMA = {
  type: 'object',
  properties: {
    tipo: { type: 'string', enum: TIPOS_DOCUMENTO },
    nome: { type: 'string' },
    cpf: { type: 'string' },
    rg: { type: 'string' },
    resumo: { type: 'string' },
    vinculos: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          empresa: { type: 'string' }, funcao: { type: 'string' },
          admissao: { type: 'string' }, saida: { type: 'string' },
        },
        required: ['empresa', 'funcao', 'admissao', 'saida'],
      },
    },
    confianca: { type: 'string', enum: ['alta', 'baixa'] },
  },
  required: ['tipo', 'nome', 'cpf', 'rg', 'resumo', 'vinculos', 'confianca'],
}

/** Dígitos verificadores. CPF que não fecha a conta é leitura errada. */
export function cpfValido(cpf) {
  const d = String(cpf ?? '').replace(/\D/g, '')
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false
  for (const [qtd, pos] of [[9, 10], [10, 11]]) {
    let soma = 0
    for (let i = 0; i < qtd; i++) soma += Number(d[i]) * (pos - i)
    if ((soma * 10) % 11 % 10 !== Number(d[qtd])) return false
  }
  return true
}

/** No máximo, quantos registros de carteira seguem para o RH. */
const MAX_VINCULOS = 40

/**
 * Os registros da carteira: só o que tem empresa ou função, e data que é
 * data ("AAAA-MM" ou "AAAA-MM-DD", de 1950 para cá, nunca no futuro). Data
 * que não fecha vira null — o RH mostra "?" em vez de fazer conta errada.
 */
export function conferirVinculos(bruto, hoje = new Date()) {
  if (!Array.isArray(bruto)) return []
  const texto = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 80) : '')
  const limite = hoje.getFullYear() * 12 + hoje.getMonth()
  const data = (v) => {
    const m = /^(\d{4})-(\d{2})(-\d{2})?$/.exec(texto(v))
    if (!m) return null
    const ano = Number(m[1]), mes = Number(m[2])
    if (ano < 1950 || mes < 1 || mes > 12 || ano * 12 + (mes - 1) > limite) return null
    return m[0]
  }
  return bruto
    .filter(x => x && typeof x === 'object')
    .map(x => ({ empresa: texto(x.empresa), funcao: texto(x.funcao), admissao: data(x.admissao), saida: data(x.saida) }))
    .filter(x => x.empresa || x.funcao)
    // Saída antes da entrada é leitura trocada: fica sem saída conhecida.
    .map(x => (x.admissao && x.saida && x.saida.slice(0, 7) < x.admissao.slice(0, 7) ? { ...x, saida: null, admissao: null } : x))
    .slice(0, MAX_VINCULOS)
}

/** Confere o que o modelo devolveu. O que não passa vira null. */
export function conferirLeitura(bruto) {
  if (!bruto || typeof bruto !== 'object') return null
  const texto = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
  const cpf = String(bruto.cpf ?? '').replace(/\D/g, '')
  const rg = texto(bruto.rg, 20)
  const tipo = TIPOS_DOCUMENTO.includes(bruto.tipo) ? bruto.tipo : 'outro'
  return {
    tipo,
    // Só carteira de trabalho tem registros; em currículo seria "experiência
    // declarada", e o RH trataria como comprovada.
    ...(tipo === 'ctps' ? { vinculos: conferirVinculos(bruto.vinculos) } : {}),
    nome: texto(bruto.nome, 120),
    cpf: cpfValido(cpf) ? cpf : null,
    rg: rg && /^[\dXx.\-\s]{5,15}$/.test(rg) ? rg : null,
    resumo: texto(bruto.resumo, 300),
    confianca: bruto.confianca === 'alta' ? 'alta' : 'baixa',
  }
}

/**
 * Lê o documento. Null em qualquer problema: o arquivo vai para o RH mesmo
 * assim, só sem leitura — a foto no lugar certo já vale.
 */
export async function lerDocumentoCandidato({ arquivo, tipo }) {
  if (!CHAVE || !arquivo?.length || arquivo.length > MAX_DOCUMENTO_BYTES) return null
  for (const modelo of modelosDeVisao().slice(0, 2)) {
    const r = await umaTentativa({ arquivo, tipo, modelo })
    if (r) return r
  }
  return null
}

async function umaTentativa({ arquivo, tipo, modelo }) {
  const url = ENDPOINT_FIXO || `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`
  try {
    const r = await fetch(`${url}?key=${CHAVE}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: INSTRUCOES }] },
        contents: [{ role: 'user', parts: [{ inline_data: { mime_type: tipo || 'image/jpeg', data: Buffer.from(arquivo).toString('base64') } }] }],
        // 400 bastava para uma frase; carteira com dez contratos não cabia.
        generationConfig: { responseMimeType: 'application/json', responseSchema: ESQUEMA, temperature: 0, maxOutputTokens: 4000 },
      }),
      signal: AbortSignal.timeout(PRAZO_MS),
    })
    if (!r.ok) {
      console.warn(`[ia-documento] "${modelo}": HTTP ${r.status}`)
      return null
    }
    const j = await r.json()
    const t = j?.candidates?.[0]?.content?.parts?.[0]?.text
    return t ? conferirLeitura(JSON.parse(t)) : null
  } catch (e) {
    console.warn(`[ia-documento] "${modelo}" indisponível:`, e.message)
    return null
  }
}
