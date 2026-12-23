/**
 * O catálogo do RH: vagas, salários e cidades com obra.
 *
 * Antes a lista morava escrita à mão aqui no robô, salário incluído. O robô
 * informa o valor POR ESCRITO no WhatsApp do candidato — quando a convenção
 * coletiva reajustava o piso, alguém tinha que lembrar de editar um arquivo
 * .js, e enquanto não lembrasse o robô prometia o que a empresa não ia pagar,
 * com a conversa registrada.
 *
 * As cidades vêm junto pelo mesmo motivo: o robô diz "tem alojamento" por
 * escrito para quem está decidindo se muda de cidade. Errar isso faz alguém
 * largar o que tem e chegar sem ter onde dormir.
 *
 * Agora o RH é a fonte, e as duas listas são editadas pela tela.
 *
 * Duas decisões que importam:
 *
 *  1. RESERVA LOCAL. Se o RH estiver fora do ar, o robô continua atendendo
 *     com a última lista que recebeu — e, na falta dela, com a lista abaixo.
 *     Robô mudo é pior que robô com salário de ontem, e ficar mudo por causa
 *     do RH transforma uma indisponibilidade em duas.
 *  2. A reserva NÃO tem salário. Se não dá para confirmar o valor com o RH,
 *     o robô diz "a combinar" em vez de arriscar um número velho. Não saber
 *     é aceitável; prometer errado por escrito, não.
 */
import { norm } from './texto.js'

const RH_API_URL = process.env.RH_API_URL || ''
const RH_API_TOKEN = process.env.RH_API_TOKEN || ''

/** De quanto em quanto tempo reconsultar o RH, quando já se tem a lista. */
const VALIDADE_MS = 1000 * 60 * 15   // 15 min

/**
 * De quanto em quanto tempo tentar, enquanto NUNCA se conseguiu falar com o RH.
 *
 * Num reinício de servidor os dois sobem juntos, e o robô costuma ficar
 * pronto antes: a primeira busca falha. Com um intervalo só, ele passaria os
 * 15 minutos seguintes dizendo "a combinar" para todo mundo, com o RH no ar
 * do lado. Enquanto está na reserva, insiste de minuto em minuto.
 */
const REPETIR_MS = 1000 * 60        // 1 min

/**
 * Lista de reserva, sem salário de propósito (ver decisão 2 acima).
 * Serve só para o robô conseguir conversar enquanto o RH não responde.
 */
const RESERVA = [
  // Só o que está ABERTO (dono, 12/09/2026). A reserva ainda oferecia
  // armador, serralheiro e eletricista — e é ela que atende quando o RH não
  // responde, justamente quando ninguém está olhando.
  // Meio oficial virou vaga à parte em 11/2026, e a PREFERIDA no lugar do
  // ajudante (dono). Antes era apelido do servente.
  { nome: 'Meio Oficial', salario: null, profissional: false, sinonimos: ['meio oficial', 'meia colher', 'meio-oficial'] },
  { nome: 'Servente',    salario: null, profissional: false, sinonimos: ['servente', 'ajudante', 'auxiliar', 'ajudante geral'] },
  { nome: 'Pedreiro',    salario: null, profissional: true, sinonimos: ['pedreiro', 'alvenaria', 'bloqueiro', 'broqueiro'] },
  { nome: 'Carpinteiro', salario: null, profissional: true, sinonimos: ['carpinteiro', 'carpintaria', 'carpinteiro armador', 'armador'] },
  { nome: 'Estagiário',  salario: null, profissional: false, sinonimos: ['estagiario', 'estagiaria', 'estagio'] },
]

/**
 * Cidades de reserva.
 *
 * Diferente das vagas, aqui o alojamento vem como FALSE em todas: se não dá
 * para confirmar com o RH, é melhor dizer "vou confirmar" do que prometer
 * alojamento que talvez não exista. Prometer errado custa a mudança de
 * alguém.
 */
const CIDADES_RESERVA = [
  // O que cada cidade contrata (dono, 04/11/2026). O alojamento continua
  // desligado aqui: ver o comentário acima.
  { nome: 'Peruíbe',      uf: 'SP', alojamento: false, alojamentoPara: [], vagas: ['Pedreiro', 'Carpinteiro', 'Meio Oficial', 'Servente', 'Estagiário'] },
  { nome: 'Pereiras',     uf: 'SP', alojamento: false, alojamentoPara: [], vagas: ['Pedreiro'] },
  { nome: 'Praia Grande', uf: 'SP', alojamento: false, alojamentoPara: [], vagas: ['Pedreiro', 'Servente', 'Estagiário'] },
  { nome: 'Bastos',       uf: 'SP', alojamento: false, alojamentoPara: [], vagas: ['Pedreiro', 'Meio Oficial', 'Servente'] },
  { nome: 'Buritama',     uf: 'SP', alojamento: false, alojamentoPara: [], vagas: ['Pedreiro', 'Servente', 'Estagiário'] },
]

let cache = null          // { vagas, cidades, buscadoEm, doRH }
let buscando = null       // promessa em andamento, p/ não consultar em paralelo

/** A lista está boa o bastante para usar sem reconsultar? */
function estaFresca() {
  if (!cache) return false
  const validade = cache.doRH ? VALIDADE_MS : REPETIR_MS
  return cache.doRH && Date.now() - cache.buscadoEm < validade
}

/** Quanto esperar até a próxima tentativa automática. */
export function intervaloDeAtualizacao() {
  return cache?.doRH ? VALIDADE_MS : REPETIR_MS
}

async function buscarNoRH() {
  if (!RH_API_URL || !RH_API_TOKEN) {
    console.warn('[vagas] RH_API_URL/RH_API_TOKEN não configurados — usando a lista de reserva (sem salário).')
    return null
  }
  try {
    const r = await fetch(`${RH_API_URL}/api/integracao/vagas`, {
      headers: { Authorization: `Bearer ${RH_API_TOKEN}` },
      // Vale também para a leitura do corpo: travando nela, a lista de vagas
      // nunca mais era atualizada (a próxima busca espera esta terminar).
      signal: AbortSignal.timeout(Number(process.env.VAGAS_PRAZO_MS || 5000)),
    })

    if (!r.ok) {
      console.warn(`[vagas] RH respondeu ${r.status} — mantendo a lista anterior.`)
      return null
    }
    const j = await r.json()
    if (!Array.isArray(j.vagas) || j.vagas.length === 0) {
      // Lista vazia é quase certamente erro de configuração, não a empresa
      // sem vagas. Trocar a lista boa por uma vazia deixaria o robô sem ter
      // o que oferecer.
      console.warn('[vagas] RH devolveu lista vazia — mantendo a anterior.')
      return null
    }
    return {
      vagas: j.vagas.map(v => ({
        nome: String(v.nome),
        salario: typeof v.salario === 'number' ? v.salario : null,
        profissional: Boolean(v.profissional),
        sinonimos: Array.isArray(v.sinonimos) ? v.sinonimos : [],
      })),
      cidades: Array.isArray(j.cidades) && j.cidades.length
        ? j.cidades.map(c => ({
            nome: String(c.nome),
            uf: String(c.uf ?? 'SP'),
            alojamento: Boolean(c.alojamento),
            // null = o RH ainda não diz quais (versão antiga): todas valem.
            vagas: Array.isArray(c.vagas) ? c.vagas.map(String) : null,
            // RH antigo não manda a lista: vale a regra de antes, só pedreiro.
            alojamentoPara: !c.alojamento ? []
              : Array.isArray(c.alojamentoPara) ? c.alojamentoPara.map(String) : ['Pedreiro'],
          }))
        : CIDADES_RESERVA,
    }
  } catch (e) {
    console.warn('[vagas] não consegui falar com o RH:', e.message)
    return null
  }
}

/**
 * As vagas de agora. Nunca lança e nunca devolve vazio — na pior hipótese
 * devolve a reserva.
 */
export async function getVagas() {
  if (estaFresca()) return cache.vagas

  // Várias mensagens chegando juntas não devem virar várias consultas.
  if (!buscando) {
    buscando = buscarNoRH().finally(() => { buscando = null })
  }
  const doRH = await buscando

  if (doRH) {
    cache = { ...doRH, buscadoEm: Date.now(), doRH: true }
  } else if (!cache) {
    cache = { vagas: RESERVA, cidades: CIDADES_RESERVA, buscadoEm: Date.now(), doRH: false }
  }
  return cache.vagas
}

/** Os apelidos de cada vaga, no formato que o melhorMatch() espera. */
export function termosDasVagas(vagas) {
  return vagas.map(v => ({
    valor: v.nome,
    // O próprio nome sempre entra: uma vaga sem apelido cadastrado ainda
    // precisa ser reconhecida por quem escreve o nome dela.
    termos: [v.nome, ...(v.sinonimos ?? [])].filter(t => norm(t).length > 0),
  }))
}

/**
 * A lista de agora, SEM esperar.
 *
 * O cérebro do robô é síncrono e responde a uma mensagem por vez; fazer ele
 * esperar o RH a cada frase acrescentaria latência a toda conversa. Quem
 * mantém a lista fresca é o server, chamando getVagas() de tempos em tempos.
 * Aqui só se lê o que já está em mãos.
 */
export function vagasAtuais() {
  return cache?.vagas ?? RESERVA
}

/** As cidades de agora, sem esperar. Mesma ideia de vagasAtuais(). */
export function cidadesAtuais() {
  return cache?.cidades ?? CIDADES_RESERVA
}

/**
 * Até quanto uma vaga pode pagar, conforme experiência comprovada.
 *
 * Mora aqui, e não no RH, por um motivo só: o cadastro de vaga do RH tem o
 * campo do salário, e não tem o do teto. O dono informou em 10/09/2026 que
 * pedreiro entra com o salário do quadro e pode chegar a R$ 3.500 com
 * experiência comprovada. Quando o RH ganhar esse campo, isto sai daqui.
 *
 * O teto é dito como possibilidade, nunca como promessa: quem define é o
 * responsável, na entrevista. Escrito como promessa no WhatsApp do
 * candidato, viraria salário combinado.
 */
const TETO_SALARIAL = { pedreiro: 3500, carpinteiro: 3500 }

/**
 * Praia Grande e Peruíbe (dono, 23/12/2026).
 *
 * Nas duas o pedreiro ganha o salário do quadro, sem faixa: o "até R$ 3.500"
 * vale só para as outras cidades. E meio oficial não é vaga anunciada lá —
 * o que se oferece é ajudante de obras (servente). Se a pessoa disser que é
 * meio oficial, a ficha segue, e o valor é combinado com o gestor: o robô
 * não diz salário.
 */
const CIDADES_SEM_TETO = ['praia grande', 'peruibe']
const SO_COM_GESTOR = { 'praia grande': ['meio oficial'], 'peruibe': ['meio oficial'] }
const nomeDaCidade = (c) => norm((typeof c === 'string' ? c : c?.nome) ?? '')

/** Com a cidade, o teto DELA (nenhum em Praia Grande e Peruíbe). */
export function tetoDe(nomeVaga, cidade = null) {
  if (cidade && CIDADES_SEM_TETO.includes(nomeDaCidade(cidade))) return null
  return TETO_SALARIAL[norm(nomeVaga ?? '')] ?? null
}

/** Nesta cidade, esta função não se anuncia e o valor é com o gestor? */
export function soComGestor(cidade, nomeVaga) {
  const funcoes = SO_COM_GESTOR[nomeDaCidade(cidade)]
  const v = norm(nomeVaga ?? '')
  return Boolean(funcoes && v) && funcoes.some(f => v.includes(f))
}

/**
 * Esta vaga tem pergunta de experiência e de registro em carteira?
 *
 * Quem decidia era só o flag `profissional` do cadastro do RH — e Pedreiro
 * vem com ele DESLIGADO, tanto no cadastro quanto na lista de reserva acima
 * (experiência deixou de ser porta e virou faixa, dono 12/09/2026). O roteiro
 * então pulava as duas perguntas e mandava a ficha ao RH sem o registro em
 * carteira, que é justamente o que separa o salário inicial do teto.
 *
 * Vaga com TETO sempre pergunta: sem a resposta não dá para saber em que
 * faixa a pessoa entra.
 */
export function perguntaExperiencia(nomeVaga) {
  if (!nomeVaga) return false
  if (tetoDe(nomeVaga) || exigeCarteira(nomeVaga) || exigeComprovacao(nomeVaga)) return true
  const alvo = norm(nomeVaga)
  return Boolean(vagasAtuais().find(v => norm(v.nome) === alvo)?.profissional)
}

/**
 * O que cada cidade contrata, e quem pode ficar no alojamento dela.
 *
 * Era uma regra só ("alojamento só para pedreiro", dono, 12/09/2026). Em
 * 11/2026 virou por cidade: Peruíbe aloja pedreiro e carpinteiro, Pereiras só
 * pedreiro, e ajudante continua sem alojamento. Quem marca é o RH, na tela de
 * vagas; aqui só se lê.
 *
 * Isto não é detalhe de benefício: é o que decide se vale a pessoa se
 * candidatar. Um ajudante de outra cidade que descobre isso só na entrevista
 * viajou à toa — e é o tipo de coisa que o robô tem que dizer na primeira
 * mensagem.
 */
const mesmoNome = (a, b) => norm(a ?? '') === norm(b ?? '')

/**
 * Esta vaga está aberta nesta cidade? Sem cidade, ou cidade sem lista: sim.
 *
 * O estágio também é por cidade desde 04/11/2026 (Buritama, Peruíbe e Praia
 * Grande): o estagiário acompanha a obra.
 */
export function vagaAbertaEm(cidade, nomeVaga) {
  if (!cidade || !nomeVaga) return true
  // Não se anuncia, mas quem aparece dizendo que é tem a ficha feita.
  if (soComGestor(cidade, nomeVaga)) return true
  if (!Array.isArray(cidade.vagas)) return true
  return cidade.vagas.some(v => mesmoNome(v, nomeVaga))
}

/**
 * Esta vaga é ANUNCIADA nesta cidade? É o que vale para listar e oferecer.
 * Difere de vagaAbertaEm() só no que é combinado com o gestor.
 */
export function vagaAnunciadaEm(cidade, nomeVaga) {
  if (cidade && soComGestor(cidade, nomeVaga)) return false
  return vagaAbertaEm(cidade, nomeVaga)
}

/** As cidades onde esta vaga é anunciada e NÃO tem faixa até o teto. */
export function cidadesSemTeto(nomeVaga) {
  if (!tetoDe(nomeVaga)) return []
  return cidadesAtuais().filter(c => vagaAnunciadaEm(c, nomeVaga) && !tetoDe(nomeVaga, c)
    && (!Array.isArray(c.vagas) || c.vagas.length))
}

/** As vagas anunciadas nesta cidade (todas, sem cidade). */
export function vagasDaCidade(cidade) {
  return vagasAtuais().filter(v => vagaAnunciadaEm(cidade, v.nome))
}

/** As cidades que estão contratando — e, com vaga, as que contratam ELA. */
export function cidadesComVaga(nomeVaga = null) {
  return cidadesAtuais().filter(c =>
    (!Array.isArray(c.vagas) || c.vagas.some(v => vagasAtuais().some(x => mesmoNome(x.nome, v))))
    && (!nomeVaga || vagaAnunciadaEm(c, nomeVaga)))
}

/** Quem pode ficar no alojamento desta cidade (vazio se ela não tem). */
export function alojamentoParaDe(cidade) {
  if (!cidade?.alojamento) return []
  return Array.isArray(cidade.alojamentoPara) ? cidade.alojamentoPara : ['Pedreiro']
}

/**
 * Esta função pode ficar alojada? Com cidade, NAQUELA cidade; sem cidade, em
 * alguma. `null` quando não se sabe a vaga.
 */
export function alojamentoVale(nomeVaga, cidade = null) {
  if (!norm(nomeVaga ?? '')) return null
  const onde = cidade ? [cidade] : cidadesAtuais()
  return onde.some(c => alojamentoParaDe(c).some(f => mesmoNome(f, nomeVaga)))
}

/** As funções que podem ficar alojadas em alguma cidade, para dizer em voz alta. */
export function funcoesComAlojamento() {
  const todas = cidadesAtuais().flatMap(alojamentoParaDe)
  return [...new Map(todas.map(f => [norm(f), f])).values()]
}

/**
 * Registro em carteira OBRIGATÓRIO na função (dono, 04/11/2026).
 *
 * Pedreiro e carpinteiro (armador incluso) só com registro em carteira: é como
 * se comprova a experiência. Substitui a regra de 12/09/2026, em que dava para
 * começar sem experiência e a carteira só subia a faixa.
 *
 * Meio oficial precisa COMPROVAR, mas aceita outro comprovante ("registro em
 * carteira ou algo do tipo"): não barra, avisa e deixa o RH avaliar.
 */
const EXIGE_CARTEIRA = ['pedreiro', 'carpinteiro', 'armador']
const EXIGE_COMPROVACAO = ['meio oficial']

export function exigeCarteira(nomeVaga) {
  const v = norm(nomeVaga ?? '')
  return Boolean(v) && EXIGE_CARTEIRA.some(f => v.includes(f))
}

export function exigeComprovacao(nomeVaga) {
  const v = norm(nomeVaga ?? '')
  return Boolean(v) && EXIGE_COMPROVACAO.some(f => v.includes(f))
}

/**
 * Auxílio-transporte do estágio, além da bolsa.
 *
 * Informado pelo dono em 11/09/2026: bolsa (o valor da vaga, no RH) mais
 * R$ 300 de auxílio-transporte. Mora aqui pelo mesmo motivo do teto: o
 * cadastro de vaga do RH não tem esse campo.
 *
 * É o que a Lei do Estágio (11.788, art. 12) exige no estágio não
 * obrigatório — bolsa E auxílio-transporte —, então pode ser dito por
 * escrito sem medo.
 */
export const AUXILIO_TRANSPORTE_ESTAGIO = 300

/** Só para teste: esquece o que foi buscado. */
export function _limparCache() {
  cache = null
  buscando = null
}

/** Diagnóstico: de onde veio a lista que está em uso. */
export function origemDaLista() {
  if (!cache) return 'ainda não buscada'
  return cache.doRH ? 'RH' : 'reserva local (sem salário)'
}
