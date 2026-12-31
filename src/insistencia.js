/**
 * Quem insiste para alguém ligar, ou fica ligando.
 *
 * O robô responde a qualquer hora, e "o responsável te liga" era lido como
 * "vai ligar agora": domingo à noite chegavam "cadê a ligação" e "que horas
 * vai ligar". Pedido do dono (31/12/2026): a conversa segue normal, mas quem
 * insistir, ligar ou forçar a barra ouve que o atendimento é eletrônico, que a
 * ficha é analisada em horário comercial e que o contato vem SE der certo:
 * ligar é uma possibilidade, nunca uma promessa.
 *
 * As frases vêm das conversas de dezembro/2026.
 */
import { norm } from './texto.js'

export const TEXTO_INSISTENCIA = 'esse atendimento aqui é eletrônico, então ninguém consegue te ligar nem atender ligação na hora. '
  + 'o pessoal trabalha de segunda a sexta, em horário comercial. eles analisam sua ficha e sua carteira de trabalho, '
  + 'e se der tudo certo entram em contato com vc. o que precisar pode deixar escrito aqui que fica anotado'

/** Cobrança clara, que já merece a explicação na primeira vez. */
const FORTE = [
  /\bningu?em (ainda )?(me |mim |m )?(ligou|liga|respondeu|responde|entrou em contato|atende|atendeu|chamou)\b/,
  /\bnao (me |mim |m )?(ligou|ligaram|atende|atendeu|atenderam)\b/,
  /\bnunca (ele |ninguem )?(me |mim |m )?(ligou|ligaram)\b/,
  /\b(cade|kd) (a |o |essa |esse )?(ligacao|responsavel|supervisor|rapaz|gestor|retorno)\b/,
  /\b(que horas|que dia|quando|hoje|agora) .{0,25}\b(ligar|liga|ligam)\b/,
  /\b(liga|ligar|ligam)( pra mim| para mim)? (agora|hoje|quando|que horas|ja)\b/,
  /\bnada (de|da) (alguem ligar|ligacao)\b/,
]

/** Pedido ou espera: normal uma vez, insistência quando se repete. */
const FRACO = [
  /\b(me|mim) (liga|ligar|ligue|atende|atenda|responde|responda)\b/,
  /\b(liga|ligue|ligar) (pra|para) mim\b/,
  /\b(to|tou|estou|ainda|fico) (aqui |ainda )?(esperando|aguardando)\b/,
  /\balguem (me )?(responde|atende|liga)\b/,
  /\b(quero|preciso|queria|posso) falar com (alguem|uma pessoa|o responsavel|o gestor|o dono)\b/,
]

/*
  "ok, fico aguardando" é quem ACEITOU esperar; e "não posso ligar agora" ou
  "pode ligar depois das 3" é combinação, não cobrança.
*/
const ACEITOU = /^(ok|okay|ta bom|ta bem|tabom|certo|crt|beleza|blz|sim|obrigad\w*|combinado|entendi)\b/
const COMBINANDO = /\b(pode|podem|poder|puder|quiser|quiserem) (me |mim )?(ligar|liga)\b/

/** 'forte' | 'fraca' | null */
export function tipoDeInsistencia(texto) {
  const t = norm(texto ?? '')
  // Mensagem longa traz dado da pessoa: quem responde é a conversa normal.
  if (!t || t.length > 160) return null
  if (ACEITOU.test(t) && !/\b(mas|mais|so que)\b/.test(t)) return null
  if (FORTE.some(re => re.test(t)) && !COMBINANDO.test(t)) return 'forte'
  if (FRACO.some(re => re.test(t)) || COMBINANDO.test(t)) return 'fraca'
  return null
}

const JANELA_MS = 24 * 3600_000
/** O aviso não se repete antes disto: repetir a mesma frase é o que irrita. */
const REPETIR_MS = 6 * 3600_000
const LIGACAO_MS = 3600_000
const MAX = 2000

/** numero -> { fracaEm, avisouEm, ligacoes: [] } — só na memória. */
const porNumero = new Map()

function registro(numero, agora) {
  if (porNumero.size > MAX) {
    for (const [n, r] of porNumero) if (agora - r.vistoEm > JANELA_MS) porNumero.delete(n)
  }
  const r = porNumero.get(numero) ?? { fracaEm: 0, avisouEm: 0, ligacoes: [] }
  r.vistoEm = agora
  porNumero.set(numero, r)
  return r
}

function avisar(r, agora) {
  if (agora - r.avisouEm < REPETIR_MS) return false
  r.avisouEm = agora
  return true
}

/** Esta mensagem deve receber a explicação? */
export function insistiu(numero, texto, agora = Date.now()) {
  const tipo = tipoDeInsistencia(texto)
  if (!tipo) return false
  const r = registro(numero, agora)
  const repetiu = agora - r.fracaEm < JANELA_MS
  r.fracaEm = agora
  return tipo === 'forte' || repetiu ? avisar(r, agora) : false
}

/**
 * A pessoa ligou para o número e a chamada acabou.
 *
 * `tocouAteOFim`: ninguém atendeu, com certeza. Nas outras o WhatsApp não diz
 * se alguém atendeu no celular ou se ela desligou — por isso só a segunda em
 * uma hora conta: quem foi atendido não liga de novo em seguida.
 */
export function ligou(numero, { tocouAteOFim = false } = {}, agora = Date.now()) {
  const r = registro(numero, agora)
  r.ligacoes = [...r.ligacoes.filter(q => agora - q < LIGACAO_MS), agora]
  return tocouAteOFim || r.ligacoes.length >= 2 ? avisar(r, agora) : false
}

/** Para os testes. */
export const _limpar = () => porNumero.clear()
