/**
 * Cérebro do robô de recrutamento (desenho híbrido). Funções puras: `iniciar()`
 * e `responder(estado, msg)`. A criação da candidatura é feita pelo chamador
 * (rh-client), após a conclusão. Esta é a FONTE DA VERDADE do robô.
 *
 * Melhorias: seleção por número, opção "Outros" (função fora da lista),
 * comando "recomeçar", e confirmação de envio tratada pelo servidor (só diz
 * "registrada" depois de salvar de verdade).
 */

import { norm, melhorMatch, contemAlgum, distancia } from './texto.js'
import { fraseDeRegistro } from './ficha-rh.js'
import {
  vagasAtuais, cidadesAtuais, termosDasVagas, tetoDe, alojamentoVale,
  perguntaExperiencia, AUXILIO_TRANSPORTE_ESTAGIO,
  vagaAbertaEm, vagasDaCidade, cidadesComVaga, alojamentoParaDe, soComGestor, cidadesSemTeto,
  exigeCarteira, exigeComprovacao,
} from './catalogo.js'

// ─── Base de conhecimento ────────────────────────────────────────────────────
// As vagas vêm do RH (ver vagas.js). Antes moravam aqui, com salário escrito
// à mão — e o robô informa o valor por escrito, no WhatsApp do candidato.

// As cidades também. Moravam aqui escritas à mão, e a lista dizia que SEIS
// tinham alojamento quando só duas têm: alguém podia largar o que tem e
// chegar numa cidade sem onde dormir, com a promessa por escrito no celular.
// Agora vêm do RH, pelo catálogo — a mesma fonte da Maria Vitória.

export const JORNADA = 'Segunda a quinta das 7h às 17h, e sexta das 7h às 16h.'

// ─── Helpers de texto ────────────────────────────────────────────────────────
// norm() agora vem de texto.js — mesma ideia, mas também tira pontuação.
function fmtMoeda(v) {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}
/**
 * O termo aparece na mensagem, ainda que escrito errado?
 *
 * Era comparação exata: "salrio" e "alojamneto" não casavam, e a pessoa
 * ouvia "não entendi" por ter errado uma letra. Trocando só esta função,
 * todo o robô — FAQ, sim/não, comandos — passa a tolerar erro de escrita.
 */
function temAlguma(msg, termos) {
  return contemAlgum(msg, termos)
}
/** Se a mensagem é só um número (ex.: "2", "2)", "2."), devolve o índice (1..len). */
function indiceEscolhido(msg, len) {
  const m = (msg || '').trim().match(/^(\d{1,2})[).\s-]*$/)
  if (!m) return null
  const n = parseInt(m[1], 10)
  return n >= 1 && n <= len ? n : null
}
/**
 * Como cada vaga pode ser chamada.
 *
 * Inclui o jeito que se fala na obra, não só o nome do cargo: "meio
 * oficial" é servente, "ferreiro" é armador, "soldador" é serralheiro.
 */

function matchVaga(msg, lista = vagasAtuais()) {
  // O número vale na lista que foi MOSTRADA (só as vagas da cidade); o nome,
  // em todas — para poder dizer "essa não tem aí".
  const i = indiceEscolhido(msg, lista.length)
  if (i) return lista[i - 1]
  const nome = melhorMatch(msg, termosDasVagas(vagasAtuais()))
  return nome ? vagasAtuais().find(v => v.nome === nome) || null : null
}
/** Apelidos que a gente da região usa. */
const APELIDOS_CIDADE = {
  'Caraguatatuba': ['caragua'],
  'Praia Grande': ['pg'],
}

function matchCidade(msg, lista = cidadesComVaga()) {
  // Mesma ideia de matchVaga: número na lista mostrada, nome em todas.
  const i = indiceEscolhido(msg, lista.length)
  if (i) return lista[i - 1]
  const nome = melhorMatch(msg, cidadesAtuais().map(c => ({
    valor: c.nome,
    termos: [c.nome, ...(APELIDOS_CIDADE[c.nome] ?? [])],
  })))
  return nome ? cidadesAtuais().find(c => c.nome === nome) || null : null
}
function ehSim(msg) {
  return temAlguma(msg, ['sim', 'tenho', 'ja tenho', 'ja', 'possuo', 'claro', 'positivo', 'isso', 'com certeza'])
}
function ehNao(msg) {
  return temAlguma(msg, ['nao', 'nunca', 'ainda nao', 'negativo', 'sem experiencia', 'nenhuma'])
}
function ehPergunta(msg) {
  return /\?/.test(msg) || temAlguma(msg, ['quanto', 'qual', 'quais', 'quando', 'como', 'onde', 'porque', 'por que', ' tem ', 'possui', 'pode', 'posso', 'sera', 'voces'])
}
/**
 * Pediu para recomeçar o cadastro?
 *
 * Sem a tolerância geral a erro de escrita, porque aqui ela APAGAVA a ficha:
 * "começar" fica a duas letras de "recomeçar", e "iniciar" de "reiniciar".
 * Quem respondia "posso começar segunda" à pergunta "quando pode começar?"
 * perdia a conversa inteira e ouvia a apresentação de novo. O erro de escrita
 * só vale em palavra que já começa com "re", e de uma letra.
 */
export function ehReset(msg) {
  const t = norm(msg)
  if (/(^| )(comecar (de novo|denovo)|voltar (ao|pro) inicio|cancelar tudo|menu inicial|recomessar)( |$)/.test(t)) return true
  // "quando recomeça a obra?" fala da obra; "recomeça" sozinho é o pedido.
  const palavras = t.split(' ')
  if (palavras.length > 2 && !/(^| )(recomecar|reiniciar)( |$)/.test(t)
    && palavras.some(p => p === 'recomeca' || p === 'reinicia')) return false
  return palavras.some(p => p.startsWith('re')
    && ['recomecar', 'reiniciar'].some(alvo => distancia(p, alvo) <= 1))
}
/**
 * Isto parece um nome completo?
 *
 * Bastava ter 3 letras, então "valeu" e "ok" viravam o nome do candidato e
 * chegavam assim ao RH. Agora exige nome E sobrenome — que é o que a
 * pergunta pede e o que o registro em carteira precisa — e recusa as
 * palavras de conversa que não são nome de ninguém.
 */
const NAO_SAO_NOMES = new Set([
  'valeu', 'obrigado', 'obrigada', 'ok', 'sim', 'nao', 'blz', 'beleza',
  'bom dia', 'boa tarde', 'boa noite', 'oi', 'ola', 'tudo bem', 'quero',
  'vaga', 'trabalho', 'emprego', 'nome', 'meu nome',
])

function pareceNome(msg) {
  const limpo = (msg || '').trim()
  if (ehPergunta(limpo)) return false
  const n = norm(limpo)
  if (!n || NAO_SAO_NOMES.has(n)) return false
  // Só letras e espaço: número ou símbolo no meio não é nome.
  if (!/^[a-zÀ-ÿ ]+$/i.test(limpo.normalize('NFC'))) return false
  // Nome e sobrenome, cada um com 2 letras no mínimo.
  const partes = n.split(' ').filter(p => p.length >= 2)
  return partes.length >= 2
}

function querOutros(msg) {
  return temAlguma(msg, ['outro', 'outra', 'nao tem na lista', 'nenhuma dessas', 'nenhuma destas', 'fora da lista', 'minha funcao', 'minha area', 'nao achei'])
}
function listaVagasTexto(cidade = null) {
  // Sem "outra função": a empresa só contrata o que está na lista, e a opção
  // convidava a pedir vaga que não existe — e registrava.
  // Com a cidade escolhida, só o que ELA contrata (dono, 11/2026).
  return vagasDaCidade(cidade).map((v, i) => `${i + 1}. ${v.nome}${v.salario ? ` — ${fmtMoeda(v.salario)}` : ' — a combinar'}`).join('\n')
}
/**
 * As cidades que estão contratando, com o que cada uma contrata.
 *
 * Desde 11/2026 cada cidade tem as suas vagas (Peruíbe é a única com
 * carpinteiro). Mostrar ao lado evita o pedreiro escolher a cidade e só depois
 * descobrir. Com a vaga já dita, só as cidades que a têm.
 */
function listaCidadesTexto(vaga = null) {
  return cidadesComVaga(vaga).map((c, i) => {
    if (vaga || !Array.isArray(c.vagas)) return `${i + 1}. ${c.nome}`
    const nomes = vagasDaCidade(c).map(v => v.nome.toLowerCase())
    return `${i + 1}. ${c.nome} (${juntar(nomes)})`
  }).join('\n')
}
const cidadeDoEstado = (estado) => estado?.cidade
  ? cidadesAtuais().find(c => c.nome === estado.cidade) ?? null
  : null

/** "pedreiro e carpinteiro" — quem pode ficar no alojamento da cidade. */
function quemAloja(c) {
  return juntar(alojamentoParaDe(c).map(f => f.toLowerCase()))
}

/** A frase para quem quer uma vaga que esta cidade não tem. */
function naoTemNaCidade(c, vaga) {
  const outras = cidadesComVaga(vaga).map(x => x.nome)
  const aqui = vagasDaCidade(c).map(v => v.nome.toLowerCase())
  if (!aqui.length) {
    return `Em ${c.nome} no momento não estamos contratando.${outras.length ? ` ${vaga} temos em ${juntar(outras)}.` : ''}`
  }
  return `Em ${c.nome} no momento não temos vaga de ${vaga.toLowerCase()}; lá estamos contratando ${juntar(aqui)}.`
    + (outras.length ? ` ${vaga} temos em ${juntar(outras)}.` : '')
}

// ─── FAQ ────────────────────────────────────────────────────────────────────────────
/** "a, b e c" */
function juntar(nomes) {
  return nomes.length <= 1 ? (nomes[0] ?? '') : `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}`
}

/**
 * "a partir de R$ 2.803,00; pode chegar até R$ 3.500,00 com experiência…"
 *
 * O teto é ATÉ, nunca um valor fechado (regra do dono: "até R$ 3.500 só com
 * experiência comprovada em carteira"). O texto anterior dizia
 * "R$ 3.500,00 para quem tem experiência comprovada em carteira" — e um
 * carpinteiro com seis meses de carteira ficava com a promessa por escrito no
 * WhatsApp. O próprio catalogo.js diz que o teto "é dito como possibilidade,
 * nunca como promessa", e o prompt diz que salário acima do inicial nunca é
 * promessa; só o código dizia o contrário.
 */
function faixaSalarial(v, cidade = null) {
  if (!v.salario) return 'a combinar'
  // Praia Grande e Peruíbe não têm faixa (dono, 23/12/2026): com a cidade
  // dita, vale o teto DELA; sem cidade, a faixa sai com a ressalva.
  const teto = tetoDe(v.nome, cidade)
  if (!teto) return fmtMoeda(v.salario)
  const fixo = cidade ? [] : cidadesSemTeto(v.nome).map(c => c.nome)
  return `a partir de ${fmtMoeda(v.salario)}; pode chegar até ${fmtMoeda(teto)} com experiência comprovada em carteira — quem define é o responsável na entrevista`
    + (fixo.length ? ` (em ${juntar(fixo)} é ${fmtMoeda(v.salario)})` : '')
}

/** Meio oficial em Praia Grande e Peruíbe: valor só com o gestor. */
const VALOR_COM_GESTOR = (c, vaga) =>
  `Para ${vaga.toLowerCase()} em ${c.nome}, o valor é combinado direto com o gestor.`
const avisoGestor = (c, vaga) => (c && vaga && soComGestor(c, vaga) ? ` ${VALOR_COM_GESTOR(c, vaga)}` : '')

/**
 * Funções que existem na obra, mas NÃO estão abertas.
 *
 * Sem esta lista, quem pedia uma delas caía na vaga aberta mais parecida ou
 * no "outra função". Em 12/09/2026 um mestre de obras foi registrado como
 * "Outros: Mestre de obras" e, ao perguntar "quanto está o salário do
 * mestre?", recebeu o valor da bolsa de estágio. O dono: "não temos vagas
 * para mestre de obras, apenas pedreiro".
 *
 * Comparação exata, sem tolerância: aqui confundir é pior que não reconhecer.
 */
const FUNCOES_FECHADAS = [
  ['mestre de obras', /(^| )mestres?( |$)/],
  ['encarregado', /(^| )encarregad[oa]s?( |$)/],
  ['eletricista', /(^| )eletricistas?( |$)/],
  ['armador', /(^| )armador(es)?( |$)/],
  ['serralheiro', /(^| )serralheir[oa]s?( |$)/],
  ['soldador', /(^| )soldador(es)?( |$)/],
  ['pintor', /(^| )pintor(es)?( |$)/],
  ['encanador', /(^| )encanador(es)?( |$)/],
  ['azulejista', /(^| )azulejistas?( |$)/],
  ['gesseiro', /(^| )gesseir[oa]s?( |$)/],
  ['operador de máquinas', /(^| )operador(es)?( |$)/],
]

/** Qual função fechada a pessoa citou, se alguma. */
export function funcaoFechadaCitada(msg) {
  const t = norm(msg ?? '')
  const achada = FUNCOES_FECHADAS.find(([, re]) => re.test(t))
  return achada ? achada[0] : null
}

/**
 * A vaga aberta que a pessoa escreveu com todas as letras, sem tolerância.
 *
 * "Mestre carpinteiro" é carpinteiro: a vaga aberta dita por inteiro ganha
 * da função fechada que vem junto.
 */
export function vagaCitadaExata(msg) {
  const t = norm(msg ?? '')
  return vagasAtuais().find(v =>
    [v.nome, ...(v.sinonimos ?? [])].some(s => {
      const termo = norm(s)
      return termo && new RegExp(`(^| )${termo}( |$)`).test(t)
    })) ?? null
}

/** "servente, pedreiro, carpinteiro e estagiário" */
function vagasAbertasTexto() {
  return juntar(vagasAtuais().map(v => v.nome.toLowerCase()))
}

/** A resposta para quem pediu função que não está aberta. */
function semVagaPara(funcao) {
  return `no momento não temos vaga de ${funcao}. hoje estamos contratando ${vagasAbertasTexto()}. alguma dessas te interessa?`
}

/** O que pedreiro e carpinteiro exigem (dono, 04/11/2026). */
const REQUISITO_CARTEIRA = (vaga) =>
  `Para ${vaga.toLowerCase()} é obrigatório ter registro em carteira na função — é assim que a gente comprova a experiência.`
/** Meio oficial: comprova, mas aceita outro documento (dono, 04/11/2026). */
const REQUISITO_COMPROVACAO = (vaga) =>
  `Para ${vaga.toLowerCase()} é preciso comprovar a experiência: registro em carteira ou outro comprovante da função.`

/** O que o estágio exige. Informado pelo dono em 11/09/2026. */
const REQUISITO_ESTAGIO = 'É preciso estar cursando engenharia, arquitetura ou algum curso ligado a obras.'

const ehVagaDeEstagio = (v) => norm(v?.nome ?? '').startsWith('estagi')

/** A conversa é sobre estágio: citado na mensagem, ou a vaga escolhida. */
function ehEstagio(t, estado) {
  return /(^| )estagi/.test(t) || norm(estado?.vaga ?? '').startsWith('estagi')
}

export function responderFAQ(msg, estado = {}) {
  /*
    As perguntas novas usam comparação EXATA, e não a tolerância a erro de
    digitação do resto do arquivo. Nelas uma letra muda o sentido: com
    tolerância, "quanto paga pedreiro?" casava com "quando paga" e recebia o
    dia do pagamento, e "quais cidades têm vaga?" casava com "idade" e
    recebia "precisa ter 18 anos".
  */
  const t = norm(msg)

  // Função que não está aberta, e nenhuma vaga aberta dita por inteiro: diz
  // que não tem, e quais têm. Só quando é mesmo sobre vaga ou salário —
  // "vou falar com o encarregado" não é pedido de vaga de encarregado.
  const fechada = funcaoFechadaCitada(msg)
  if (fechada && !vagaCitadaExata(msg)
    && /(^| )(vaga|vagas|salario|ganha|paga|pagando|contrat\w*|emprego|servico|trabalh\w*|sou|procuro|procurando|tem pra|tem para)( |$)/.test(t)) {
    return { texto: semVagaPara(fechada) }
  }
  /*
    Benefício e registro, ANTES de tudo — e sem resposta pronta.

    "Recebo seguro-desemprego, dá pra não registrar?" é uma pergunta cuja
    resposta escrita, qualquer que seja, vira prova. A resposta antiga dizia
    que "no momento da contratação verificamos essa possibilidade": por
    escrito, a empresa se oferecendo para não registrar alguém que recebe
    benefício. Isto quem conversa é uma pessoa.
  */
  // Sem "auxilio": com tolerância ou sem, fica perto demais de "auxiliar",
  // que é como muita gente chama a vaga de servente.
  if (/\b(beneficio|bolsa familia|bpc|seguro desemprego)\b|nao (posso )?registrar|(perco|perder) o beneficio/.test(t)) {
    return { texto: 'Essa parte eu prefiro que o responsável converse direto com você, tá? Vou pedir pra ele te chamar durante a semana, em horário comercial.', escalar: true }
  }
  /*
    Registro: diz as formas de contratação, e NUNCA quando o registro é
    feito."Sim, é CLT " era promessa escrita de carteira assinada — e
    a contratação também é por diária e por empreita.
  */
  if (temAlguma(msg, ['registrado', 'registro', 'registra', 'registram', 'carteira', 'clt', 'fichado', 'assinada'])) {
    if (/primeiro dia|desde o (inicio|comeco)|quando (registra|vou ser)|quanto tempo|demora (pra|para) registrar/.test(t)) {
      // O dono decidiu (11/09/2026): isto se combina com o responsável, e o
      // robô pode dizer exatamente isso — sem chamar ninguém. Continua sem
      // dizer QUANDO registra.
      return { texto: 'Isso você combina direto com o responsável, na entrevista.' }
    }
    // O dono (23/12/2026): nunca dizer que a contratação é CLT, nem outra
    // forma. Quem fala disso é o gestor.
    return { texto: 'A forma de contratação você combina direto com o gestor, na entrevista.' }
  }
  // O DIA do pagamento antes do salário: "quando cai o pagamento" não é
  // "quanto paga".
  if (/quando (cai|paga|recebe|e o pagamento)|dia (do|de) pagamento|que dia (paga|cai|recebe)|quinto dia|dia util|adiantamento/.test(t)) {
    return { texto: 'O pagamento é no 5º dia útil de cada mês, e no dia 20 tem o vale (adiantamento).' }
  }
  if (ehEstagio(t, estado)) {
    /*
      O estágio tem bolsa e auxílio-transporte (R$ 300), e é isso que se diz.
      Vem antes do vale dos contratados: "estagiário tem vale?" recebia a
      regra deles — "a partir do primeiro dia, sem adiantamento" —, que não é
      a do estágio.

      O resto (almoço, qualquer outro benefício) quem combina é o
      responsável: o dono informou bolsa e auxílio, e nada além disso se
      promete por escrito.
    */
    if (/(^| )(vale|transporte|passe|passagem|conducao|onibus)( |$)/.test(t)) {
      return { texto: `No estágio, além da bolsa, tem ${fmtMoeda(AUXILIO_TRANSPORTE_ESTAGIO)} de auxílio-transporte.` }
    }
    if (/(^| )(almoco|comida|refeicao|alimentacao|beneficios?|auxilio)( |$)/.test(t)) {
      return { texto: `No estágio são a bolsa e o auxílio-transporte de ${fmtMoeda(AUXILIO_TRANSPORTE_ESTAGIO)}. Outros detalhes o responsável combina com você na entrevista.` }
    }
    if (/(^| )(precisa|requisito|estudando|estudar|faculdade|curso|cursando|matriculad)/.test(t)) {
      return { texto: REQUISITO_ESTAGIO }
    }
  }
  /*
    PASSAGEM para chegar na obra é outra coisa que o vale-transporte, e é a
    pergunta que mais aparece de quem mora longe: em 180 dias de conversa,
    mais de trinta vezes ("vcs pagam passagem?", "só dá certo se a empresa
    fornecer passagem pra mim chegar aí").

    A regra do dono (16/09/2026): a empresa REEMBOLSA quando a pessoa chega
    no local da obra. Não manda dinheiro nem passagem antes. Dizer isso claro
    e cedo evita que alguém atravesse o país esperando outra coisa.

    Vem antes do vale-transporte porque "vcs pagam passagem?" casaria com ele.
  */
  if (temAlguma(msg, ['passagem', 'passagens', 'ajuda de custo', 'custo da viagem', 'comprar passagem'])) {
    return { texto: 'A empresa não faz adiantamento da passagem. Mas quando você chega no local da obra, a gente reembolsa o valor que você gastou. A empresa não manda dinheiro nem passagem antes.' }
  }
  if (temAlguma(msg, ['vale', 'passe', 'transporte', 'conducao', 'onibus'])) {
    const pedeAgora = temAlguma(msg, ['amanha', 'hoje', 'agora', 'ir trabalhar', 'me da', 'me dar', 'manda', 'enviar'])
    return { texto: 'O vale-transporte é a partir do primeiro dia de trabalho. A gente não consegue adiantar: você começa e, chegando lá, o RH envia o vale.', escalar: pedeAgora }
  }
  if (temAlguma(msg, ['salario', 'quanto ganha', 'quanto paga', 'quanto e', 'remuneracao', 'pagamento'])) {
    // A vaga citada na pergunta vem antes da já escolhida: quem pergunta
    // "e o do pedreiro?" quer o do pedreiro, não a lista inteira.
    const v = matchVaga(msg) || (estado.vaga ? vagasAtuais().find(x => x.nome === estado.vaga) : null)
    if (v && ehVagaDeEstagio(v)) {
      return { texto: `A bolsa de estágio é de ${faixaSalarial(v)}, mais ${fmtMoeda(AUXILIO_TRANSPORTE_ESTAGIO)} de auxílio-transporte. ${REQUISITO_ESTAGIO}` }
    }
    // A cidade dita na pergunta, ou a já escolhida: o valor é o DELA.
    const c = matchCidade(msg) || cidadeDoEstado(estado)
    if (v && soComGestor(c, v.nome)) return { texto: VALOR_COM_GESTOR(c, v.nome) }
    if (v) return { texto: v.salario ? `O salário de ${v.nome} é ${faixaSalarial(v, c)}.` : `Para ${v.nome} o salário é a combinar, conforme a sua experiência.` }
    return { texto: `Os salários${c ? ` em ${c.nome}` : ''}:\n${vagasDaCidade(c).map(v => `• ${v.nome}: ${faixaSalarial(v, c)}`).join('\n')}` }
  }
  if (temAlguma(msg, ['horario', 'que horas', 'dias', 'jornada', 'expediente', 'turno'])) {
    return { texto: `A jornada é: ${JORNADA}` }
  }
  // Alimentação antes do alojamento: "quem fica no alojamento tem janta?" é
  // pergunta de comida.
  if (/\b(almoco|comida|refeicao|alimentacao|marmita|janta|jantar)\b|cafe da manha/.test(t)) {
    return { texto: 'A empresa fornece o almoço na obra. Quem fica no alojamento tem também café da manhã e janta.' }
  }
  // "estagio" fica a uma letra de "estadia": com a tolerância a erro, "quero
  // estagio" caía aqui e recebia a lista de alojamentos (04/11/2026).
  if (!/(^| )estagi/.test(t) && temAlguma(msg, ['alojamento', 'moradia', 'dormir', 'ficar', 'hospeda', 'morar', 'estadia'])) {
    /*
      O alojamento depende da FUNÇÃO antes de depender da cidade.

      Hoje só pedreiro fica alojado; ajudante precisa morar na cidade da obra
      (dono, 12/09/2026). Dizer isso na primeira pergunta evita o pior
      desfecho: o ajudante de outra cidade que só descobre na entrevista, e
      viajou à toa.
    */
    const vagaEmJogo = matchVaga(msg)?.nome ?? estado.vaga ?? null
    const c = matchCidade(msg) || cidadeDoEstado(estado)
    const comAlojamento = cidadesComVaga().filter(x => alojamentoParaDe(x).length)

    // Por função e por cidade (dono, 11/2026): Peruíbe aloja pedreiro e
    // carpinteiro, Pereiras só pedreiro, ajudante em nenhuma.
    if (vagaEmJogo && !ehVagaDeEstagio({ nome: vagaEmJogo })) {
      const vaga = vagaEmJogo.toLowerCase()
      const ondeTem = comAlojamento.filter(x => alojamentoVale(vagaEmJogo, x)).map(x => x.nome)
      if (c) {
        if (alojamentoVale(vagaEmJogo, c)) return { texto: `Sim! Em ${c.nome} tem alojamento para ${vaga}.` }
        return { texto: `Em ${c.nome} não tem alojamento para ${vaga}.`
          + (ondeTem.length ? ` Para ${vaga}, o alojamento é em ${juntar(ondeTem)}.` : ` Para ${vaga}, a gente contrata quem mora na cidade da obra.`) }
      }
      return { texto: ondeTem.length
        ? `Para ${vaga}, tem alojamento em ${juntar(ondeTem)}.`
        : `Para ${vaga} não temos alojamento: a gente contrata quem mora na cidade da obra.` }
    }

    const resumo = comAlojamento.map(x => `${x.nome} (${quemAloja(x)})`)
    // Sem alojamento não quer dizer sem vaga: quem não precisa de onde
    // dormir trabalha na cidade que preferir (decisão do dono, 11/09/2026).
    // Confirma a cidade, não promete a vaga.
    if (c) return { texto: alojamentoParaDe(c).length
      ? `Sim! Em ${c.nome} temos alojamento, para ${quemAloja(c)}.`
      : `Em ${c.nome} não temos alojamento.${resumo.length ? ` Hoje o alojamento é em ${juntar(resumo)}.` : ''} Se você não precisar de alojamento, pode trabalhar em ${c.nome} sim — a cidade você escolhe.` }
    return { texto: resumo.length
      ? `Hoje temos alojamento em ${juntar(resumo)}. O alojamento fica na própria cidade da obra.`
      : 'No momento não temos alojamento disponível.' }
  }
  if (/idade minima|menor de idade|(qual|que) (a )?idade|quantos anos (precisa|tem que)|tenho 1[4-7] anos/.test(t)) {
    return { texto: 'É preciso ter 18 anos ou mais.' }
  }
  if (/como funciona|proximo passo|como e o processo|tem entrevista|quando (me )?chamam/.test(t)) {
    return { texto: 'Funciona assim: a gente conversa aqui e eu já preencho a sua ficha. Depois o pessoal analisa a ficha e a carteira de trabalho e, se der tudo certo, o responsável te liga pra marcar a entrevista.' }
  }
  if (temAlguma(msg, ['experiencia', 'precisa saber', 'sou iniciante', 'nunca trabalhei'])) {
    const v = matchVaga(msg) || (estado.vaga ? vagasAtuais().find(x => x.nome === estado.vaga) : null)
    /*
      Registro em carteira OBRIGATÓRIO para pedreiro e carpinteiro (dono,
      04/11/2026) — é como se comprova a experiência. Meio oficial precisa
      comprovar (carteira ou outro comprovante). Substitui a "faixa" de
      12/09/2026, em que dava para começar sem experiência.
    */
    if (v) {
      if (exigeCarteira(v.nome)) return { texto: `${REQUISITO_CARTEIRA(v.nome)}${tetoDe(v.nome) && v.salario ? ` O salário é ${faixaSalarial(v, cidadeDoEstado(estado))}.` : ''}` }
      if (exigeComprovacao(v.nome)) return { texto: REQUISITO_COMPROVACAO(v.nome) }
      if (ehVagaDeEstagio(v)) return { texto: REQUISITO_ESTAGIO }
      if (!v.profissional) return { texto: `Para ${v.nome} não é preciso experiência.` }
      return { texto: `Para ${v.nome} é necessário ter experiência na função.` }
    }
    return { texto: `Para servente não precisa de experiência. Para pedreiro e carpinteiro é obrigatório ter registro em carteira na função. Para meio oficial é preciso comprovar a experiência (carteira ou outro comprovante). Para estágio, ${REQUISITO_ESTAGIO.charAt(0).toLowerCase()}${REQUISITO_ESTAGIO.slice(1)}` }
  }
  if (temAlguma(msg, ['cidade', 'onde tem', 'qual cidade', 'tem vaga em', 'regiao', 'local'])) {
    const c = matchCidade(msg)
    if (c) {
      const aqui = vagasDaCidade(c).map(v => v.nome.toLowerCase())
      if (!aqui.length) return { texto: `Em ${c.nome} no momento não estamos contratando. Hoje temos vagas nestas cidades:\n${listaCidadesTexto()}` }
      const aloja = alojamentoParaDe(c).length ? ` Tem alojamento para ${quemAloja(c)}.` : ' (Sem alojamento nesta cidade.)'
      return { texto: `Sim, em ${c.nome} estamos contratando ${juntar(aqui)}.${aloja}` }
    }
    return { texto: `Hoje temos vagas nestas cidades:\n${listaCidadesTexto()}` }
  }
  return null
}

// ─── Fluxo ────────────────────────────────────────────────────────────────────
export function iniciar(whatsapp) {
  return {
    // A CIDADE vem antes da vaga (dono, 17/09/2026): é ela que decide quase
    // tudo — ajudante a empresa só contrata na cidade da obra, e alojamento
    // só existe em duas cidades. Perguntar a vaga primeiro fazia gente
    // escolher função para depois descobrir que não dava.
    // `modo` vai daqui: sem ele, uma conversa começada sem GEMINI_API_KEY
    // ficava com modo indefinido, e na segunda mensagem o servidor não a
    // reconhecia como candidatura em andamento (ver responder(), abaixo).
    estado: { modo: 'roteiro', etapa: 'cidade', whatsapp },
    resposta:
      'Olá!  Que bom seu interesse em fazer parte da nossa equipe!\n\n' +
      'Vou te ajudar com a candidatura, é rapidinho. Em qual cidade você quer trabalhar?\n' +
      '(responda o número ou o nome)\n\n' +
      listaCidadesTexto(),
  }
}

function promptAtual(estado) {
  switch (estado.etapa) {
    case 'vaga':        return `Para qual vaga você quer se candidatar? (número ou nome)\n\n${listaVagasTexto(cidadeDoEstado(estado))}`
    case 'cidadeQualquer': return `Em qual cidade você quer trabalhar?\n\n${listaCidadesTexto(estado.vaga)}`
    case 'vagaOutros':  return 'Qual é a função que você procura? Pode escrever.'
    case 'cidade':      return `Em qual cidade você quer trabalhar? (número ou nome)\n\n${listaCidadesTexto(estado.vaga)}`
    case 'experiencia': return `Você tem experiência na função de ${estado.vaga}?`
    case 'registro':    return 'Você já tem (ou já teve) registro em carteira nessa função?'
    case 'nome':        return 'Para finalizar, qual é o seu nome completo?'
    default:            return 'Se tiver mais alguma dúvida, é só perguntar!'
  }
}

function respostaSatisfazEtapa(estado, msg) {
  switch (estado.etapa) {
    case 'vaga':        return !!matchVaga(msg, vagasDaCidade(cidadeDoEstado(estado))) && !ehPergunta(msg)
    case 'vagaOutros':  return msg.trim().length >= 2 && !ehPergunta(msg)
    case 'cidade':      return !!matchCidade(msg, cidadesComVaga(estado.vaga)) && !ehPergunta(msg)
    case 'experiencia':
    case 'registro':    return ehSim(msg) || ehNao(msg)
    case 'nome':        return pareceNome(msg)
    default:            return false
  }
}

/**
 * Todo estado que SAI do roteiro leva a marca do roteiro.
 *
 * Sem GEMINI_API_KEY, iniciar() devolvia { etapa, whatsapp } — sem `modo`. Na
 * mensagem seguinte, primeiroContato() só continua a conversa quando o modo é
 * 'ia' ou 'roteiro': ela caía na triagem, que sem IA responde "deixa eu
 * chamar alguém da equipe", escala e grava modo 'triagem' por cima. A
 * candidatura nunca era registrada, e cada mensagem virava um alerta.
 *
 * A marca só é posta quando não há outra: a queda da IA define `modo` de
 * propósito, depois de chamar o roteiro, e não pode ser desfeita aqui.
 */
export function responder(estado, mensagem) {
  const r = responderPasso(estado, mensagem)
  return r?.estado ? { ...r, estado: { modo: 'roteiro', ...r.estado } } : r
}

function responderPasso(estado, mensagem) {
  // Comando de recomeçar a qualquer momento
  if (ehReset(mensagem)) return iniciar(estado.whatsapp)
  // 1) Responde à etapa atual?
  if (respostaSatisfazEtapa(estado, mensagem)) return avancar(estado, mensagem)
  // 2) Dúvida conhecida → responde e repete a etapa
  const faq = responderFAQ(mensagem, estado)
  if (faq) return { estado, resposta: `${faq.texto}\n\n${promptAtual(estado)}`, escalarHumano: faq.escalar }
  // 3) Não entendi → valida/repergunta
  return avancar(estado, mensagem)
}

function avancar(estado, mensagem) {
  switch (estado.etapa) {
    case 'vaga': {
      // Função fechada, sem vaga aberta dita por inteiro: diz que não tem.
      const fechada = funcaoFechadaCitada(mensagem)
      if (fechada && !vagaCitadaExata(mensagem)) {
        return { estado: { ...estado, tentativasVaga: 0 }, resposta: semVagaPara(fechada) }
      }
      // "Outras" = item N+1 da lista, ou pedido explícito
      const idxOutros = indiceEscolhido(mensagem, vagasAtuais().length + 1)
      if (querOutros(mensagem) || idxOutros === vagasAtuais().length + 1) {
        return { estado: { ...estado, etapa: 'vagaOutros' }, resposta: 'Sem problema! Qual é a função que você procura? Pode escrever.' }
      }
      const daCidade = cidadeDoEstado(estado)
      // Meio oficial em Praia Grande/Peruíbe não está na lista, mas quem diz
      // que é tem a ficha feita — e o valor fica com o gestor.
      const dita = vagaCitadaExata(mensagem)
      const v = (dita && soComGestor(daCidade, dita.nome)) ? dita : matchVaga(mensagem, vagasDaCidade(daCidade))
      if (!v) {
        const tent = (estado.tentativasVaga || 0) + 1
        const dica = ''
        return { estado: { ...estado, tentativasVaga: tent }, resposta: `Não consegui identificar a vaga. Pode me dizer o número ou o nome?\n\n${listaVagasTexto(daCidade)}${dica}` }
      }
      // Vaga que existe, mas não NESTA cidade: diz onde tem e deixa escolher.
      if (!vagaAbertaEm(daCidade, v.nome)) {
        return {
          estado: { ...estado, tentativasVaga: 0 },
          resposta: `${naoTemNaCidade(daCidade, v.nome)}\n\nQual vaga de ${daCidade.nome} te interessa? (número ou nome) Se preferir outra cidade, é só escrever "recomeçar".\n\n${listaVagasTexto(daCidade)}`,
        }
      }
      /*
        Quem decide se o roteiro pergunta experiência e registro é
        perguntaExperiencia(), não o flag `profissional` sozinho.

        Pedreiro vem com profissional=false (experiência virou faixa, não
        porta), e o roteiro ia da cidade direto para o nome: a ficha chegava
        ao RH sem registro em carteira — o dado que separa R$ 2.803 do teto —
        e o "pronto para ligar" marcava "experiência" como faltando.
      */
      const base = { ...estado, vaga: v.nome, vagaProfissional: perguntaExperiencia(v.nome), tentativasVaga: 0 }
      const escolha = soComGestor(daCidade, v.nome)
        ? `Certo, *${v.nome}*. ${VALOR_COM_GESTOR(daCidade, v.nome)}`
        : `Boa escolha! Vaga de *${v.nome}*${v.salario ? ` (${fmtMoeda(v.salario)})` : ' (salário a combinar)'}.`
      /*
        Sem cidade ainda, a próxima pergunta é a CIDADE.

        Quando a IA cai, o roteiro entra pela vaga (atendimento.js,
        estadoDeRoteiro) sem a cidade. Aqui ele pedia o nome; a mensagem
        seguinte voltava a entrar pela primeira coisa que falta — a cidade —
        e o nome da pessoa recebia "Não encontrei essa cidade". Ela desistia,
        e a ficha nunca era criada (186 conversas em 30 dias, 23/12/2026).
      */
      if (!base.cidade) {
        return { estado: { ...base, etapa: 'cidade' }, resposta: `${escolha}\n\nEm qual cidade você quer trabalhar? (número ou nome)\n\n${listaCidadesTexto(v.nome)}` }
      }
      if (base.vagaProfissional) {
        return { estado: { ...base, etapa: 'experiencia' }, resposta: `${escolha}\n\nVocê tem experiência na função de ${v.nome}? (sim ou não)` }
      }
      return { estado: { ...base, etapa: 'nome' }, resposta: `${escolha}\n\nPara finalizar, qual é o seu nome completo?` }
    }
    case 'vagaOutros': {
      const funcao = mensagem.trim()
      if (funcao.length < 2) return { estado, resposta: 'qual função vc procura?' }

      // A função dita é uma das abertas: segue com ela.
      const aberta = vagaCitadaExata(funcao) ?? matchVaga(funcao)
      if (aberta) {
        const pede = perguntaExperiencia(aberta.nome)
        // Sem cidade ainda, pergunta a cidade (ver o passo 'vaga').
        if (!estado.cidade) {
          return {
            estado: { ...estado, etapa: 'cidade', vaga: aberta.nome, vagaProfissional: pede, tentativasVaga: 0 },
            resposta: `certo, ${aberta.nome.toLowerCase()}. em qual cidade vc quer trabalhar?\n\n${listaCidadesTexto(aberta.nome)}`,
          }
        }
        const proxima = pede ? 'experiencia' : 'nome'
        return {
          estado: { ...estado, etapa: proxima, vaga: aberta.nome, vagaProfissional: pede, tentativasVaga: 0 },
          resposta: pede
            ? `certo, ${aberta.nome.toLowerCase()}. vc tem experiência nessa função? (sim ou não)`
            : `certo, ${aberta.nome.toLowerCase()}. pra finalizar, qual seu nome completo?`,
        }
      }

      // Não está aberta: diz que não tem, e NÃO registra. Antes virava
      // "Outros: Mestre de obras" e chegava ao RH uma candidatura para vaga
      // que a empresa não tem.
      return {
        estado: { ...estado, etapa: 'vaga', tentativasVaga: 0 },
        resposta: semVagaPara(funcaoFechadaCitada(funcao) ?? funcao.toLowerCase()),
      }
    }
    case 'cidade': {
      /*
        "Qualquer uma / a combinar" era a resposta mais escolhida (48 fichas),
        e não serve para nada: o gestor não sabe para onde chamar, e a nota de
        proximidade fica no meio. Aqui ele pede uma cidade de verdade.
      */
      if (temAlguma(mensagem, ['qualquer', 'tanto faz', 'a combinar', 'qualquer lugar', 'onde tiver', 'qualquer cidade'])) {
        return { estado, resposta: `Nossas obras são nestas cidades — me diz qual fica melhor pra você:\n\n${listaCidadesTexto(estado.vaga)}` }
      }
      const c = matchCidade(mensagem, cidadesComVaga(estado.vaga))
      if (!c) {
        /*
          A pergunta era a cidade, mas a pessoa disse a VAGA ("sou pedreiro").
          Guarda a vaga e pede só a cidade — antes ouvia "não encontrei essa
          cidade" e depois tinha que dizer a vaga de novo.
        */
        const vagaDita = funcaoFechadaCitada(mensagem) ? null : matchVaga(mensagem)
        if (vagaDita && !estado.vaga) {
          return {
            estado: { ...estado, vaga: vagaDita.nome, vagaProfissional: perguntaExperiencia(vagaDita.nome) },
            resposta: `certo, ${vagaDita.nome.toLowerCase()}. e em qual cidade vc quer trabalhar?\n\n${listaCidadesTexto(vagaDita.nome)}`,
          }
        }
        return { estado, resposta: `Hoje só temos obra nestas cidades, no interior e no litoral de São Paulo. Em qual delas você consegue trabalhar? (número ou nome)\n\n${listaCidadesTexto(estado.vaga)}` }
      }
      /*
        Cidade que existe, mas sem a vaga (ou sem vaga nenhuma agora): diz o
        que tem lá e onde tem a vaga dela, e pergunta de novo. Registrar
        "pedreiro em Itapevi" mandaria ao RH uma ficha para obra que não
        está contratando.
      */
      const vagaPedida = (funcaoFechadaCitada(mensagem) ? null : matchVaga(mensagem))?.nome ?? estado.vaga ?? null
      if (!vagasDaCidade(c).length || (vagaPedida && !vagaAbertaEm(c, vagaPedida))) {
        const texto = vagaPedida ? naoTemNaCidade(c, vagaPedida) : `Em ${c.nome} no momento não estamos contratando.`
        return {
          estado: vagaPedida && !estado.vaga ? { ...estado, vaga: vagaPedida, vagaProfissional: perguntaExperiencia(vagaPedida) } : estado,
          resposta: `${texto}\n\nEm qual cidade você quer trabalhar?\n\n${listaCidadesTexto(vagaPedida)}`,
        }
      }
      const comCidade = { ...estado, cidade: c.nome }
      const ondeEh = `Perfeito, ${c.nome}.${alojamentoParaDe(c).length ? ` (Temos alojamento aí, para ${quemAloja(c)}.)` : ''}`

      /*
        Disse a cidade E a função na mesma frase ("quero vaga de pedreiro em
        Buritama"): registra as duas e segue. Perguntar de novo o que ela
        acabou de falar é o jeito mais rápido de parecer que ninguém leu.
      */
      const jaDisse = funcaoFechadaCitada(mensagem) ? null : matchVaga(mensagem)
      if (jaDisse) {
        const pede = perguntaExperiencia(jaDisse.nome)
        const base = { ...comCidade, vaga: jaDisse.nome, vagaProfissional: pede, tentativasVaga: 0 }
        return pede
          ? { estado: { ...base, etapa: 'experiencia' }, resposta: `${ondeEh}${avisoGestor(c, jaDisse.nome)}\n\nVocê tem experiência na função de ${jaDisse.nome}? (sim ou não)` }
          : { estado: { ...base, etapa: 'nome' }, resposta: `${ondeEh}${avisoGestor(c, jaDisse.nome)}\n\nPara finalizar, qual é o seu nome completo?` }
      }

      // Já tinha dito a vaga antes da cidade: segue sem perguntar de novo.
      if (estado.vaga) {
        return perguntaExperiencia(estado.vaga)
          ? { estado: { ...comCidade, etapa: 'experiencia' }, resposta: `${ondeEh}${avisoGestor(c, estado.vaga)}\n\nVocê tem experiência na função de ${estado.vaga}? (sim ou não)` }
          : { estado: { ...comCidade, etapa: 'nome' }, resposta: `${ondeEh}${avisoGestor(c, estado.vaga)}\n\nPara finalizar, qual é o seu nome completo?` }
      }

      return {
        estado: { ...comCidade, etapa: 'vaga' },
        resposta: `${ondeEh}\n\nPara qual vaga você quer se candidatar? (número ou nome)\n\n${listaVagasTexto(c)}`,
      }
    }
    case 'experiencia': {
      const sim = ehSim(mensagem), nao = ehNao(mensagem)
      if (!sim && !nao) return { estado, resposta: `Só para eu registrar: você *tem* experiência como ${estado.vaga}? (sim ou não)` }
      /*
        Quem não tem experiência NÃO ouve "normalmente é preciso experiência".

        Experiência virou faixa (dono, 12/09/2026): para pedreiro e
        carpinteiro dá para começar sem, e quem tem carteira na função entra
        na faixa maior. A FAQ já tinha sido corrigida; esta frase ficou para
        trás e dizia o contrário, espantando justamente quem a empresa
        contrata.
      */
      const semExperiencia = exigeCarteira(estado.vaga)
        ? `Entendi. ${REQUISITO_CARTEIRA(estado.vaga)}`
        : exigeComprovacao(estado.vaga)
          ? `Entendi. ${REQUISITO_COMPROVACAO(estado.vaga)}`
          : `Entendi, vou registrar e o RH avalia.`
      return {
        estado: { ...estado, etapa: 'registro', temExperiencia: sim },
        resposta: sim
          ? `Ótimo! E você já tem (ou já teve) registro em carteira nessa função? (sim ou não)`
          : `${semExperiencia} Você já teve registro em carteira nessa função? (sim ou não)`,
      }
    }
    case 'registro': {
      const sim = ehSim(mensagem), nao = ehNao(mensagem)
      if (!sim && !nao) return { estado, resposta: 'Você já tem ou já teve registro em carteira nessa função? (sim ou não)' }
      const comRegistro = { ...estado, temRegistro: sim }
      /*
        Pedreiro e carpinteiro sem registro na função: não dá (dono,
        04/11/2026). Diz com clareza, sem registrar a ficha nessa função, e
        oferece o que a cidade tem sem essa exigência. Meio oficial segue: o
        dono aceita outro comprovante, e quem avalia é o RH.
      */
      if (nao && exigeCarteira(estado.vaga)) {
        const cidade = cidadeDoEstado(estado)
        const alternativas = vagasDaCidade(cidade).filter(v => !exigeCarteira(v.nome))
        const oferta = alternativas.length
          ? `\n\nSe quiser, posso fazer sua ficha para outra vaga${cidade ? ` em ${cidade.nome}` : ''}:\n\n${alternativas.map((v, i) => `${i + 1}. ${v.nome}`).join('\n')}`
          : ''
        return {
          estado: { ...comRegistro, etapa: 'vaga', vaga: null, vagaProfissional: false, semCarteiraPara: estado.vaga },
          resposta: `Entendi. ${REQUISITO_CARTEIRA(estado.vaga)} Sem o registro, não conseguimos contratar como ${estado.vaga.toLowerCase()}.${oferta}`,
        }
      }
      /*
        Com o nome já em mãos, esta etapa NÃO volta a pedir o nome.

        Este passo ia sempre para 'nome'. Numa queda da IA no meio da ficha, o
        roteiro assume em 'registro' — e só chega aqui quando o nome já
        existe —, então a resposta era "Anotado! Para finalizar, qual é o seu
        nome completo?" para quem tinha dado o nome três mensagens antes. Cem
        por cento das vezes.
      */
      if (pareceNome(comRegistro.nome ?? '')) return avancar({ ...comRegistro, etapa: 'nome' }, comRegistro.nome)
      return { estado: { ...comRegistro, etapa: 'nome' }, resposta: 'Anotado! Para finalizar, qual é o seu nome completo?' }
    }
    case 'nome': {
      const nome = mensagem.trim()
      if (!pareceNome(nome)) {
        return { estado, resposta: 'Preciso do seu *nome completo* (nome e sobrenome), para o registro.' }
      }
      const estadoFinal = { ...estado, etapa: 'fim', nome }
      // Se a experiência FOI perguntada, ela vai — independentemente do flag
      // `profissional` da vaga, que hoje vem desligado para pedreiro. Antes a
      // ficha do roteiro chegava ao RH com tempoExperiencia null mesmo com a
      // resposta em mãos, e o "pronto para ligar" cobrava experiência.
      const sabeDaExperiencia = typeof estado.temExperiencia === 'boolean'
      const dados = {
        nomeCompleto: nome,
        vagaPretendida: estado.vaga || null,
        cidadePreferencia: estado.cidade || null,
        whatsapp: estado.whatsapp || null,
        tempoExperiencia: sabeDaExperiencia
          ? (estado.temExperiencia ? 'Com experiência' : 'Sem experiência')
          : null,
        // As frases de registro são as que o RH sabe ler (ver ficha-rh.js).
        resumoExperiencia: [
          'Via WhatsApp.',
          sabeDaExperiencia ? `Experiência: ${estado.temExperiencia ? 'sim' : 'não'}.` : null,
          fraseDeRegistro(estado.temRegistro),
        ].filter(Boolean).join(' '),
        transcricao: estadoFinal,
      }
      // A confirmação de sucesso é enviada pelo SERVIDOR só depois de salvar.
      return {
        estado: estadoFinal,
        acao: { tipo: 'criar_candidatura', dados },
        resposta: `Prontinho, ${nome.split(' ')[0]}!  Sua candidatura para *${estado.vaga}* em *${estado.cidade}* foi registrada.\n\nO nosso RH vai analisar sua ficha${/est[aá]gi/i.test(estado.vaga) ? '' : ' e sua carteira de trabalho'} e, se der tudo certo, entra em contato com você. Qualquer dúvida (salário, horário, alojamento), pode perguntar!`,
        respostaFalha: `${nome.split(' ')[0]}, recebi todos os seus dados! Tive um probleminha técnico para registrar agora, mas já anotei tudo pro RH analisar.`,
      }
    }
    /*
      Ficha pronta e a pessoa continua escrevendo algo que a FAQ não cobre.

      Era a frase mais repetida do robô: 126 vezes em 180 dias, sempre igual,
      para quem estava perguntando outra coisa. Agora a primeira vez chama
      gente — é o momento em que uma pessoa resolve —, e depois ele para de
      repetir a mesma frase.
    */
    default:
      if (!estado.avisouPosFicha) {
        return {
          estado: { ...estado, avisouPosFicha: true },
          resposta: 'sua ficha já está com o rh. vou pedir pra alguém te responder durante a semana, em horário comercial',
          escalarHumano: true,
        }
      }
      return { estado, resposta: 'sua ficha está em análise. se der tudo certo, entram em contato com vc' }
  }
}
