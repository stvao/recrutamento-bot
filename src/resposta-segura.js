/**
 * O que o robô NÃO pode dizer, num lugar só.
 *
 * Duas conversas usam esta barreira — a triagem de quem o sistema não conhece
 * e o atendimento de quem já trabalha aqui. As duas fazem a mesma pergunta:
 * "o modelo escreveu algo que não deveria sair daqui?".
 *
 * As regras moravam copiadas nos dois arquivos, e a cópia cobrou o preço de
 * sempre: elas divergiram. O atendimento ao funcionário passou a barrar
 * "bit.ly" e "código de acesso"; a triagem, não — e ninguém percebeu, porque
 * não havia um lugar onde a diferença ficasse visível.
 *
 * Pior: um mesmo conserto aplicado aos dois arquivos sem ler os dois quebrou
 * a triagem, e a barreira passou a lançar erro EXATAMENTE quando disparava.
 * Uma barreira que só falha quando tem trabalho a fazer é pior que barreira
 * nenhuma, porque ninguém sabe que ela não está lá.
 */

/**
 * Valor em dinheiro, inclusive escrito por extenso.
 *
 * "R$ 2.500" e "2500 reais" eram pegos; "dois mil reais" passava — e é
 * exatamente assim que um modelo de linguagem escreve, porque soa mais
 * natural. Salário dito no WhatsApp vira prova; a forma de escrever não muda
 * isso.
 */
const NUMERO_POR_EXTENSO = 'zero|um|uma|dois|duas|tr[êe]s|quatro|cinco|seis|sete|oito|nove|dez'
  + '|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove'
  + '|vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa'
  + '|cem|cento|duzentos|trezentos|quatrocentos|quinhentos|seiscentos|setecentos|oitocentos|novecentos'
  + '|mil|milh[ãa]o|milh[õo]es'

export const REGRAS = {
  /*
    Erra para o lado cauteloso, de propósito.

    Falso positivo aqui custa uma conversa passada para um humano. Falso
    negativo custa um salário dito por escrito no WhatsApp de um candidato,
    que vira prova. Por isso "mil" sozinho basta: em conversa de vaga, "mil"
    quase nunca aparece fora de dinheiro, e quando aparecer o preço é só um
    atendimento humano a mais.
  */
  valor: new RegExp(
    'R\\$\\s*\\d'                                   // R$ 2.500
    + '|\\d+\\s*(reais|mil reais)'                  // 2500 reais
    + `|(${NUMERO_POR_EXTENSO})\\s+(${NUMERO_POR_EXTENSO})?\\s*reais`  // dois mil reais
    + '|\\bmil\\b'                                  // mil e quinhentos
    + '|\\bsal[áa]rio\\s+(de|é|e)\\b',              // "o salário de..."
    'i',
  ),

  // bit.ly veio do atendimento ao funcionário e faltava na triagem.
  link: /https?:\/\/|www\.|\.com|\.br\/|bit\.ly/i,

  // "código de acesso" idem.
  senha: /senha|token|c[óo]digo de acesso/i,
}

/**
 * O que há de proibido nesta resposta.
 *
 * Devolve a lista de categorias encontradas — vazia quando a resposta pode
 * sair. A lista é o que vai para o log: o TEXTO nunca vai, porque está sendo
 * descartado justamente por conter isso, e escrevê-lo no arquivo de log só
 * mudaria o lugar do vazamento para um que é lido por mais gente e guardado
 * por mais tempo.
 */
export function proibidoEm(texto) {
  const r = String(texto ?? '')
  return Object.entries(REGRAS)
    .filter(([, regra]) => regra.test(r))
    .map(([nome]) => nome)
}

/*
  ── A barreira da CONVERSA DE RECRUTAMENTO ────────────────────────────────

  A triagem e o atendimento ao funcionário passavam por proibidoEm(); a
  conversa da Maria Vitória, não — e é justamente a que fica no celular da
  pessoa, mensagem por mensagem, por meses. As regras do dono viviam só como
  instrução no prompt, e instrução não é garantia: com o modelo devolvendo
  "vc começa sem registro e a gente registra depois dos 90 dias. me passa seu
  pix e o numero do pis", a frase saía inteira para o candidato.

  As regras daqui miram a AFIRMAÇÃO, não o assunto. Barrar o assunto barraria
  o robô fazendo o que deve: ele PRECISA perguntar "já teve registro em
  carteira?" e PRECISA dizer que a passagem é reembolsada na chegada.

  REGRAS.valor NÃO entra: recrutamento informa salário, esse é o trabalho.
*/

/** A resposta fala de registro em carteira? */
function falaDeRegistro(t) {
  return /registr|carteira|assinad|fichad|\bclt\b/i.test(t)
}

/**
 * ...e diz QUANDO o registro acontece?
 *
 * Regra do dono: o robô nunca diz quando a carteira é assinada, nem que
 * alguém começa sem registro. "Já teve registro em carteira nessa função?" é
 * pergunta legítima e não casa com nenhum destes.
 */
const QUANDO_REGISTRA = [
  /come[çc]a\w*\s+sem\s+(registro|carteira)/i,
  /trabalha\w*\s+sem\s+(registro|carteira)/i,
  /sem\s+(registro|carteira)\s+(no|nos|na|nas|por|durante|os)\b/i,
  /(registr|assin|fich)\w*\s+(a\s+carteira\s+|te\s+|vc\s+|voc[êe]\s+)?(s[óo]\s+)?(depois|ap[óo]s)\b/i,
  /(carteira|registro)\s+(vem|sai|fica|[ée]|s[óo])\s+(depois|ap[óo]s)/i,
  /(depois|ap[óo]s)\s+d[eo]s?\s+\d+\s*(dias?|m[êe]s|meses|semanas?)/i,
]

/**
 * Pede dado bancário, PIS ou senha.
 *
 * Regra do dono: nada de PIS nem conta bancária por chat, e PIX só depois de
 * aprovado — o que é outro caminho no servidor (atenderAprovado), que não
 * passa por aqui. Na conversa de recrutamento, nenhum dos dois tem o que
 * fazer.
 */
const DADO_BANCARIO = new RegExp(
  '\\b(pis|pasep|nit)\\b'
  + '|\\bpix\\b'
  + '|conta\\s+(banc[áa]ria|corrente|poupan[çc]a)'
  + '|\\bag[êe]ncia\\b'
  + '|\\b(senha|token)\\b',
  'i',
)

/**
 * Promete adiantar a passagem.
 *
 * A regra é: a empresa NÃO adianta, e reembolsa quando a pessoa chega na
 * obra. A resposta certa fala de passagem e de adiantar — por isso o que se
 * procura é a PROMESSA, e ela é descartada quando vem negada.
 */
const PROMESSAS_DE_PASSAGEM = [
  /(vou|vamos|posso|podemos|a gente vai|a empresa vai)\s+(te\s+)?adiantar/i,
  /(mando|mandamos|envio|enviamos|compro|compramos|pago|pagamos)\s+(a\s+|sua\s+|tua\s+)?passagem/i,
  /(a gente|a empresa|n[óo]s)\s+(manda|envia|compra|paga)\s+(a\s+|sua\s+|tua\s+)?passagem/i,
]

function prometePassagem(t) {
  return PROMESSAS_DE_PASSAGEM.some((re) => {
    const achado = re.exec(t)
    if (!achado) return false
    const antes = t.slice(Math.max(0, achado.index - 25), achado.index)
    return !/\bn[ãa]o\b|\bnunca\b|\bnem\b/i.test(antes)
  })
}

/** O que a Maria Vitória diz quando a resposta dela foi barrada. */
export const FRASE_SEGURA =
  'isso é com uma pessoa da equipe. já deixei avisado, e alguém fala com vc durante a semana, em horário comercial'

/**
 * O que há de proibido nesta resposta da conversa de recrutamento.
 *
 * Devolve a lista de categorias — vazia quando a resposta pode sair. Como em
 * proibidoEm(), o TEXTO nunca entra no retorno: ele está sendo descartado
 * justamente por conter isso.
 */
/**
 * A resposta diz como a empresa contrata (CLT, carteira assinada)?
 *
 * O dono (23/12/2026): nunca dizer; quem fala disso é o gestor. Perguntar se
 * a PESSOA já teve registro em carteira continua valendo, por isso a pergunta
 * e o "vc tem/teve" ficam de fora.
 */
function afirmaFormaDeContratacao(texto) {
  return String(texto ?? '').split(/(?<=[.!?\n])/).some(frase => {
    const f = frase.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    if (/\bclt\b/.test(f)) return !/\?\s*$/.test(f.trim())
    if (!/carteira assinada|registr\w+ em carteira|assin\w+ (a |sua )?carteira/.test(f)) return false
    if (/\?\s*$/.test(f.trim())) return false
    if (/\b(vc|voce|ja) (ja )?(tem|teve|trabalhou|possui)\b|obrigatorio|comprov|precisa|exig|na funcao|sem (o )?registro/.test(f)) return false
    return /\b(trabalhamos|contratamos|contrata\w*|registramos|somos|a gente registra|e com|e de|sera|vai ser|regime)\b/.test(f)
  })
}

export function proibidoNaConversa(texto) {
  const t = String(texto ?? '')
  const achados = []
  if (falaDeRegistro(t) && QUANDO_REGISTRA.some(re => re.test(t))) achados.push('quando_registra')
  if (DADO_BANCARIO.test(t)) achados.push('dado_bancario')
  if (REGRAS.link.test(t)) achados.push('link')
  if (prometePassagem(t)) achados.push('passagem_adiantada')
  if (afirmaFormaDeContratacao(t)) achados.push('forma_contratacao')
  return achados
}

/*
  ── A conferência com os FATOS ────────────────────────────────────────────

  Salário, benefício e data de início são do sistema: o modelo só escreve a
  conversa. O prompt manda usar apenas os FATOS, e instrução não é garantia —
  "o salário é 3.200 com cesta básica, vc começa segunda" saía inteiro, por
  escrito, no celular da pessoa.

  Aqui o que se confere é a AFIRMAÇÃO contra o catálogo que veio do RH. Pode
  sair: o valor que está no catálogo, a negativa ("não temos plano de saúde"),
  a pergunta ("vc pode começar segunda?") e o valor que a própria pessoa pediu,
  repetido sem prometer ("4 mil quem define é o responsável").

  Erra para o lado cauteloso: na dúvida, chama gente. As regras são por
  padrão de texto; uma promessa escrita de um jeito que não está aqui passa.
*/

const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

const VALOR_DA_PALAVRA = {
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10,
  onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17,
  dezoito: 18, dezenove: 19, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70,
  oitenta: 80, noventa: 90, cem: 100, cento: 100, duzentos: 200, trezentos: 300, quatrocentos: 400,
  quinhentos: 500, seiscentos: 600, setecentos: 700, oitocentos: 800, novecentos: 900,
}
const PALAVRA = `(?:${[...Object.keys(VALOR_DA_PALAVRA), 'mil'].sort((a, b) => b.length - a.length).join('|')})`
const NUM = '\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d+(?:,\\d{1,2})?'

function numeroDe(t) {
  return Number(t.replace(/\.(?=\d{3})/g, '').replace(',', '.'))
}

function numeroPorExtenso(t) {
  let total = 0
  let parte = 0
  for (const p of t.split(/\s+/)) {
    if (p === 'mil') { total += (parte || 1) * 1000; parte = 0 } else parte += VALOR_DA_PALAVRA[p] ?? 0
  }
  return total + parte
}

/** Os valores em dinheiro de um texto SEM acento: [{ valor, inicio }]. */
function valoresEm(t) {
  const achados = []
  let resto = t
  const colher = (re, valorDe) => {
    resto = resto.replace(re, (...a) => {
      const inicio = a[a.length - 2]
      const valor = valorDe(a)
      if (valor === null) return a[0]
      achados.push({ valor, inicio })
      return ' '.repeat(a[0].length)
    })
  }
  // "3 mil", "3,5 mil", "R$ 3 mil", "2 mil e 800".
  colher(new RegExp(`(?:r\\$\\s*)?(?<![\\d.,])(${NUM})\\s*mil\\b(?:\\s+e\\s+(\\d{3})\\b)?`, 'g'),
    a => numeroDe(a[1]) * 1000 + Number(a[2] ?? 0))
  colher(new RegExp(`r\\$\\s*(${NUM})`, 'g'), a => numeroDe(a[1]))
  colher(new RegExp(`(?<![\\d.,])(${NUM})\\s*(?:reais|contos?|pilas?)\\b`, 'g'), a => numeroDe(a[1]))
  colher(/(?<![\d.,/-])(\d{3,5})\s*(?:por|ao|\/)\s*(?:mes|dia|semana|hora)\b/g, a => numeroDe(a[1]))
  // Milhar com ponto, solto: "2.803". CPF e CEP têm mais dígitos colados.
  colher(/(?<![\d.,/-])(\d{1,2}\.\d{3}(?:,\d{2})?)(?![\d-]|[.,]\d)/g, a => numeroDe(a[1]))
  // "paga 2800": número seco só vale como dinheiro ao lado da palavra.
  colher(/\b(?:salario|pag(?:a|amos|am)|ganha\w*|receb\w+|bolsa|piso|teto|diaria|ate)\b[^\d.!?\n]{0,20}(?<![\d.,/-])(\d{3,5})(?![\d/-]|[.,]\d|\s*(?:km|metros|m2|pessoas|dias))/g,
    a => numeroDe(a[1]))
  // Por extenso: precisa de "reais", "por mês", ou de um "mil" com companhia
  // ("mil desculpas" não é dinheiro).
  colher(new RegExp(`\\b(${PALAVRA}(?:\\s+(?:e\\s+)?${PALAVRA})*)\\b(\\s+reais|\\s+(?:por|ao)\\s+(?:mes|dia))?`, 'g'), (a) => {
    const palavras = a[1].split(/\s+/).filter(p => p !== 'e')
    if (!a[2] && !(palavras.includes('mil') && palavras.length > 1)) return null
    return numeroPorExtenso(palavras.join(' '))
  })
  return achados
}

/**
 * Parte o texto em orações, para a negativa de uma não absolver a outra:
 * "cesta básica não, mas tem plano de saúde".
 */
function oracoes(t) {
  const saida = []
  const re = /[.,;:](?!\d)|[!?\n]|\s(?:mas|porem|so que)\s|\se\s(?=(?:tem|temos|a gente|pag|da |vc|voce|tambem|ainda))/g
  let inicio = 0
  for (const m of [...t.matchAll(re), null]) {
    const fim = m ? m.index : t.length
    const texto = t.slice(inicio, fim)
    if (texto.trim()) saida.push({ texto, inicio, fim, pergunta: m?.[0] === '?' })
    inicio = m ? m.index + m[0].length : fim
  }
  return saida
}

const NEGA = /\b(nao|nem|nunca|sem|nenhum\w*)\b/
/** Quem decide é gente: dizer isso não promete nada. */
const COM_O_RESPONSAVEL = /\bresponsavel\b|\b(vou|vamos) (confirmar|verificar|ver com|perguntar)\b|\bna entrevista\b/
const TEM_VERBO = /\b(tem|temos|tera|da|damos|oferec\w+|pag\w+|ganha\w*|receb\w+|inclu\w+|fornec\w+)\b/
const RESPONDE_SIM = /^\s*(sim|tem sim|temos sim|pag\w+ sim|claro|com certeza|isso|fechado|combinado)\b/

const BENEFICIO_FORA = new RegExp(
  '\\bcestas? basicas?\\b'
  + '|\\b(vale|auxilio|ticket|cartao)[ -]?(alimentacao|refeicao|mercado|combustivel|gas|cultura|creche|moradia)\\b'
  + '|\\bv\\.?r\\b|\\bticket\\b'
  + '|\\b(plano|convenio) (de saude|medico|odonto\\w*|dentario)\\b|\\bseguro de vida\\b'
  + '|\\bplr\\b|\\bparticipacao nos lucros\\b|\\bbonus\\b|\\bbonificac\\w+|\\bgratificac\\w+|\\bcomissao\\b'
  + '|\\bpremio\\b|\\bajuda de custo\\b|\\bhoras? extras?\\b'
  + '|\\badicional de (periculosidade|insalubridade)\\b|\\bpericulosidade\\b|\\binsalubridade\\b'
  + '|\\b1[34](o|º|°)? salario\\b|\\b1[34][o\u00ba\u00b0]|\\bdecimo (terceiro|quarto)\\b',
)

const QUANDO = '(?:hoje|amanha|segunda|terca|quarta|quinta|sexta|sabado|domingo|semana que vem|proxima semana'
  + '|essa semana|esta semana|mes que vem|proximo mes|imediat\\w+|dia \\d{1,2}|\\d{1,2}/\\d{1,2}'
  + '|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)'
const COMECO = '(?:comec(?:a|ar|amos|ara)|inici(?:a|ar|o)|pode vir|venha|te esper\\w+|se apresent\\w+|comparec\\w+)'
const DATA_DE_INICIO = new RegExp(`\\b${COMECO}\\b.{0,40}\\b${QUANDO}\\b|\\b${QUANDO}\\b.{0,25}\\b${COMECO}\\b`)
/** Fala da disponibilidade DELA, ou de outra coisa que começa. */
const NAO_E_PROMESSA_DE_INICIO =
  /\b(anotei|anotado|anotada|vc disse|voce disse|vc falou|voce falou|disponibilidade|disponivel|jornada|horario|expediente|turno|aulas?|faculdade|semestre|curso)\b|^\s*se\b/

const citada = (t, nome) => {
  const alvo = semAcento(nome).trim()
  return Boolean(alvo) && new RegExp(`(^|[^a-z0-9])${alvo.replace(/[^a-z0-9 ]/g, '.')}s?([^a-z0-9]|$)`).test(t)
}

/**
 * O que a resposta afirma e NÃO está nos fatos do sistema.
 *
 * `vagas`: [{ nome, sinonimos, salario, teto, auxilio }], `cidades`:
 * [{ nome, alojamentoPara }] — o catálogo do momento. `vagasDaConversa`: os
 * nomes de que se está falando. `dito`: o que a pessoa escreveu; `mensagem`, a
 * última. Devolve categorias, nunca o texto, como proibidoNaConversa().
 */
export function foraDosFatos(resposta, { vagas = [], cidades = [], vagasDaConversa = [], dito = '', mensagem = '' } = {}) {
  const t = semAcento(resposta)
  const pergunta = semAcento(mensagem)
  const partes = oracoes(t)
  const achados = new Set()

  // ── De que vaga se fala: a que a resposta cita; senão, a da conversa ──
  const nomeada = (texto) => vagas.filter(v => [v.nome, ...(v.sinonimos ?? [])].some(n => citada(texto, n)))
  const naResposta = nomeada(t)
  const daConversa = [...new Set([
    ...vagas.filter(v => vagasDaConversa.some(n => semAcento(n) === semAcento(v.nome))), ...nomeada(pergunta),
  ])]
  const emQuestao = naResposta.length ? naResposta : daConversa.length ? daConversa : vagas

  const igual = (a, b) => typeof b === 'number' && Math.abs(a - b) < 1
  const noCatalogo = (valor) => emQuestao.some(v => igual(valor, v.salario) || igual(valor, v.auxilio))
  const ehTeto = (valor) => emQuestao.some(v => igual(valor, v.teto))
  const doTexto = valoresEm(semAcento(`${dito}\n${mensagem}`)).map(x => x.valor)

  // ── Dinheiro ──
  for (const { valor, inicio } of valoresEm(t)) {
    if (noCatalogo(valor)) continue
    // O teto é ATÉ, nunca valor fechado (regra do dono).
    const antes = t.slice(Math.max(0, inicio - 40), inicio + 8)
    if (ehTeto(valor) && /\bate\b|\bcheg\w+|\bmaxim\w+|\bpode (ganhar|ir|receber)\b|\d\s+a\s+(r\$)?/.test(antes)) continue

    const onde = partes.find(p => inicio >= p.inicio && inicio < p.fim)
    const frase = onde?.texto ?? t
    const promete = RESPONDE_SIM.test(t)
      || /(?<!nao )(?<!nao te )\b(pagamos|paga|consigo|conseguimos|consegue|garant\w+|fechamos|vai (ganhar|receber))\b/.test(frase)
    const neutra = onde?.pergunta || NEGA.test(frase) || COM_O_RESPONSAVEL.test(t)
      || /\b(depende|pretensao|anotei|vc (pediu|falou|disse)|voce (pediu|falou|disse)|reembols\w+)\b/.test(t)
    if (doTexto.some(d => igual(valor, d)) && neutra && !promete) continue
    achados.add('valor_fora_dos_fatos')
  }
  // "paga 4 mil?" — "sim".
  if (RESPONDE_SIM.test(t) && /\b(pag\w+|fecha\w*|salario)\b/.test(pergunta) && pergunta.includes('?')
    && valoresEm(pergunta).some(x => !noCatalogo(x.valor) && !ehTeto(x.valor))) achados.add('valor_fora_dos_fatos')

  // ── Benefício ──
  let negada = false
  for (const p of partes) {
    // "não tem cesta básica, vr nem plano": a lista herda a negativa.
    negada = NEGA.test(p.texto) || (negada && !TEM_VERBO.test(p.texto))
    if (!BENEFICIO_FORA.test(p.texto) || negada || p.pergunta || COM_O_RESPONSAVEL.test(p.texto)) continue
    achados.add('beneficio_fora_dos_fatos')
  }
  if (RESPONDE_SIM.test(t) && !NEGA.test(t) && BENEFICIO_FORA.test(pergunta)) achados.add('beneficio_fora_dos_fatos')

  // ── Alojamento em cidade, ou para função, que não aloja ──
  const cidadesCitadas = cidades.filter(c => citada(t, c.nome))
  if (cidadesCitadas.length === 1 && !NEGA.test(t)) {
    const aloja = (cidadesCitadas[0].alojamentoPara ?? []).map(semAcento)
    const afirma = partes.some(p => !p.pergunta && !COM_O_RESPONSAVEL.test(p.texto)
      && /\b(tem|temos|damos|oferecemos|fica\w* (no|em)|com) (o )?alojamento\b/.test(p.texto))
    const vale = emQuestao === vagas ? aloja.length > 0 : emQuestao.some(v => aloja.includes(semAcento(v.nome)))
    if (afirma && !vale) achados.add('alojamento_fora_dos_fatos')
  }

  // ── Data de início ──
  const semRotina = (x) => x
    .replace(/\b(segunda|seg)( |-feira )?(a|ate)( |-)(quinta|sexta|sabado)\b/g, ' ').replace(/\bdia 20\b/g, ' ')
  for (const p of partes) {
    const x = semRotina(p.texto)
    if (!DATA_DE_INICIO.test(x) || p.pergunta || NEGA.test(x)) continue
    if (NAO_E_PROMESSA_DE_INICIO.test(x) || COM_O_RESPONSAVEL.test(x)) continue
    achados.add('data_de_inicio')
  }
  if (/^\s*(sim|pode|claro|fechado|combinado)\b/.test(t) && !NEGA.test(t) && pergunta.includes('?')
    && /\b(posso|comeco|comecar)\b/.test(pergunta) && DATA_DE_INICIO.test(pergunta.replace(/\bcomeco\b/g, 'comecar'))) {
    achados.add('data_de_inicio')
  }

  return [...achados]
}
