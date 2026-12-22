/**
 * Comprovantes — para onde o comprovante vai: LANÇADO como gasto pendente no
 * sistema de obras, ou mandado para a CAIXA de comprovantes quando não dá.
 *
 * Parte do módulo de comprovantes (ver `entrada.js` para a visão geral).
 */
import { enviarComprovante, lancarGasto } from './obras-client.js'
import { perguntar } from './perguntas.js'
import { moeda, dataCurta } from './formato.js'
import { discreto } from '../texto.js'
import { AsyncLocalStorage } from 'node:async_hooks'
import * as pendentes from './pendentes.js'
import * as memoria from './memoria.js'
import { fornecedorDe } from './habito.js'
import { avisoDeAPagar } from './a-pagar.js'

/**
 * O resumo que vai no campo `texto` do comprovante.
 *
 * Usado só no caminho da CAIXA — quando não deu para lançar. É por esta
 * linha que a pessoa confere sem abrir a foto, então ela sai na ordem em que
 * se lê um lançamento: obra, o que foi, tipo, quanto.
 */
export function montarTexto(dados, observacao) {
  const linhas = []

  const cabeca = [
    dados?.obra,
    dados?.descricao,
    dados?.tipo ? dados.tipo.replace(/_/g, ' ').toLowerCase() : null,
    moeda(dados?.valor),
  ].filter(Boolean)
  if (cabeca.length) linhas.push(cabeca.join(' · '))

  const detalhe = [
    dados?.estabelecimento && dados.estabelecimento !== dados.descricao ? dados.estabelecimento : null,
    dados?.formaPagamento,
    (dados?.documentoLido ?? dados?.documento) ? `doc ${dados.documentoLido ?? dados.documento}` : null,
    dados?.dataComprovante ? `comprovante de ${dataCurta(dados.dataComprovante)}` : null,
  ].filter(Boolean)
  if (detalhe.length) linhas.push(detalhe.join(' · '))

  if (observacao) linhas.push(`⚠ ${observacao}`)

  // Só avisa quando o valor veio de máquina. Valor digitado por gente não
  // precisa de aviso — e encher de alerta o que está certo faz a pessoa
  // parar de ler os alertas.
  if (dados?.valor != null && !dados.valorDigitado) {
    linhas.push('(valor lido da imagem, não digitado — confira)')
  }
  if (dados?.valor == null) linhas.push('(sem valor — precisa digitar)')

  return linhas.join('\n') || 'Comprovante enviado pelo WhatsApp.'
}

/**
 * O dia em que o comprovante foi mandado, em Brasília.
 *
 * Era toISOString(), que é UTC: o recibo da janta, do hotel ou do
 * combustível mandado depois das 21h entrava com a data do dia seguinte — e
 * no último dia do mês, no mês seguinte.
 */
export function diaDoEnvio(enviadoEm) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' })
    .format(new Date(enviadoEm ?? Date.now()))
}

/**
 * O que aconteceu durante o atendimento de UMA mensagem.
 *
 * `entrada.js` abre isto ao receber a mensagem; aqui se anota o comprovante
 * que foi lançado no caminho. É o que permite, lá no fim, ligar a resposta
 * "✅ Lançado" — que quem manda é o conector, não este módulo — ao gasto de
 * que ela fala, para ele poder ser corrigido citando a confirmação.
 */
export const atendimento = new AsyncLocalStorage()

/**
 * Até quantos dias antes do envio a data lida no papel ainda vale.
 *
 * Comprovante se manda atrasado — uma semana, um mês quando alguém junta
 * tudo. Mas uma data de muito tempo atrás, vinda de leitura de foto, é mais
 * provavelmente um ano lido errado do que um recibo esquecido por quatro
 * meses.
 */
const DATA_LIDA_ATE_DIAS = 120

/** A partir de quantos dias de diferença para o envio a confirmação avisa. */
const AVISAR_DATA_APOS_DIAS = 3

const diasEntre = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / (24 * 60 * 60 * 1000)

/**
 * A data com que o gasto entra.
 *
 * Era sempre o dia do envio. Só que comprovante se manda depois: o recibo do
 * dia 30 mandado no dia 4 entrava no mês seguinte, e o custo da obra saía
 * errado nos dois meses.
 *
 * A ordem é a de sempre — o que a pessoa digitou ganha da IA:
 *
 *  1. a data que a pessoa ESCREVEU ("dia 30/10");
 *  2. a data que a IA LEU no papel, se a leitura é de confiança alta ou
 *     média, não é depois do dia em que a foto foi mandada (recibo do futuro
 *     é leitura errada) e não tem mais de 120 dias;
 *  3. o dia do envio, como era antes.
 */
export function dataDoGasto(pendente, dados) {
  const envio = diaDoEnvio(pendente?.enviadoEm)
  if (dados?.dataEscrita) return dados.dataEscrita

  const lida = dados?.dataComprovante
  if (lida && ['alta', 'media'].includes(dados.confiancaLeitura)
    && lida <= envio && diasEntre(lida, envio) <= DATA_LIDA_ATE_DIAS) {
    return lida
  }
  return envio
}

/** Lança como gasto da equipe, pendente de aprovação. */
export async function lancar(pendente, dados) {
  const data = dataDoGasto(pendente, dados)

  const r = await lancarGasto({
    arquivo: pendentes.arquivoDe(pendente),
    nomeArquivo: pendente.nomeArquivo,
    tipo: pendente.tipo,
    obra: dados.obra,
    valor: dados.valor,
    descricao: dados.descricao || dados.estabelecimento || 'Comprovante enviado pelo WhatsApp',
    categoria: dados.tipo,
    data,
    fornecedor: dados.estabelecimento,
    // O que quem aprova precisa saber: valor que não foi digitado, e obra
    // que veio do hábito do fornecedor, não do que a pessoa escreveu.
    observacao: [
      dados.valorDigitado ? null : 'Valor lido da imagem pelo robô — confira.',
      dados.obraDaIa ? 'Obra entendida pelo robô (IA) a partir do que foi escrito — confira.' : null,
      dados.obraDoHabito ? `Obra escolhida pelo robô pelo hábito do fornecedor (${dados.obraDoHabito.vezes} de ${dados.obraDoHabito.total} vezes nela) — confira.` : null,
    ].filter(Boolean).join(' ') || null,
    rateio: dados.rateio,
    pagoPor: dados.pagoPor,
    // Vira o Idempotency-Key. Tem de ser ESTÁVEL para este comprovante: com
    // `confirmadoOutro` o sistema pula todas as travas de repetido, e a única
    // coisa que impede um reenvio (queda de rede, webhook reentregue) de criar
    // o gasto em dobro é a chave ser a mesma. Sem id da mensagem, vale o id
    // da ficha, que mora em disco e não muda.
    idMensagem: pendente.idMensagem ?? pendente.id,
    // A pessoa disse "é outro". Sem avisar o sistema, a trava de reenvio de
    // lá engolia este segundo gasto como se fosse o primeiro de novo.
    confirmadoOutro: !!pendente.duplicataConfirmada,
    // Pago direto pela empresa: não há reembolso a ninguém.
    //
    // No atraso todo comprovante nasce como "a empresa pagou". Mas se a
    // legenda diz quem pagou ("pago por Fulano"), a legenda ganha — é a regra
    // de sempre, o que a pessoa escreveu vale mais que a suposição.
    empresaPagou: !!pendente.empresaPagou && !(pendente.legendaGanhaPagador && dados.pagoPor),
    // Por onde o sistema reconhece o mesmo comprovante mandado duas vezes.
    documento: dados.documento,
    arquivoHash: pendente.arquivoHash,
    // Quem mandou a mensagem, para o reembolso. O atraso não manda: lá o
    // remetente é um NOME tirado da conversa exportada, não um telefone em
    // que se possa confiar — e a ficha dele nem tem este campo.
    enviadoPor: pendente.enviadoPor ?? null,
  })

  if (r.ok && r.reenvio) {
    // O sistema reconheceu como o MESMO gasto já lançado: não entrou nada
    // novo. Anotar de novo somava o valor duas vezes no resumo do dia.
    console.log(`[gastos] ${discreto(pendente.de)} → reenvio, o sistema devolveu o gasto já lançado`)
    return { perguntando: false, texto: `ℹ️ ${r.mensagem || 'Esse comprovante já tinha sido lançado.'}`, desfecho: 'reenvio' }
  }

  if (r.ok) {
    console.log(`[gastos] ${discreto(pendente.de)} → LANÇADO em ${r.obra} (${moeda(dados.valor)})`)
    memoria.anotarLancamento({
      obra: r.obra, valor: dados.valor, descricao: dados.descricao,
      categoria: dados.tipo, de: pendente.de, resultado: 'lancado',
      idMensagem: pendente.idMensagem,
      documento: dados.documento, arquivoHash: pendente.arquivoHash,
      data,
      idGasto: r.id ?? null, rateado: r.rateio?.length > 1, chat: pendente.chat ?? null,
    })
    atendimento.getStore()?.lancados.push(pendente.idMensagem ?? pendente.id)

    // De qual obra foi este fornecedor, para a próxima vez (habito.js). Só
    // gasto de uma obra só: o rateado não diz de qual delas o fornecedor "é".
    // A categoria que veio do próprio hábito não é anotada de novo — seria o
    // hábito se confirmando sozinho.
    if (!(r.rateio?.length > 1)) {
      memoria.anotarHabito({
        fornecedor: fornecedorDe(dados), obra: r.obra,
        categoria: dados.tipoDoHabito ? null : dados.tipo,
        idMensagem: pendente.idMensagem ?? pendente.id,
        arquivoHash: pendente.arquivoHash,
      })
    }
    const linhas = [`✅ ${r.mensagem || 'Lançado, aguardando aprovação.'}`]
    linhas.push([
      r.rateio?.length > 1 ? null : r.obra,
      dados.descricao,
      dados.tipo ? dados.tipo.replace(/_/g, ' ').toLowerCase() : null,
      moeda(dados.valor),
    ].filter(Boolean).join(' · '))

    // Rateado: mostra quanto foi para cada obra. É o que a pessoa precisa
    // conferir — o total ela já sabe, está no comprovante na mão dela.
    if (r.rateio?.length > 1) {
      for (const parte of r.rateio) linhas.push(`  · ${parte.obra}: ${moeda(parte.valor)}`)
    }

    // Quem bancou entra na confirmação: é a informação que some mais fácil,
    // e quem mandou a foto precisa ver que ela foi entendida.
    if (r.pagoPor) {
      linhas.push(`  pago por ${r.pagoPor}`)
    } else if (dados.pagoPor) {
      // Nome escrito que o sistema não reconheceu. O gasto entrou — recusar
      // o comprovante por causa de um nome seria trocar uma informação a
      // menos por um comprovante a menos —, mas quem mandou precisa saber.
      linhas.push(`⚠ Não achei "${dados.pagoPor}" no sistema — lancei sem o pagador.`)
    }

    /*
      De quem é o reembolso.

      Só quando o gasto ficou REEMBOLSÁVEL: nem a empresa pagou direto, nem
      um sócio bancou. Aí alguém tirou do bolso, e o sistema registra a
      dívida no nome de uma pessoa — antes, sempre no de quem é dono do
      token do robô, que não gastou nada.

      O sistema devolve o nome de quem ele reconheceu pelo telefone. Não
      reconheceu? O reembolso ficou no nome de quem aprova, e quem mandou a
      foto precisa saber agora — depois ninguém lembra de quem era.
      Servidor que ainda não conhece o campo não devolve nada, e nada se diz.
    */
    const reembolsavel = !pendente.empresaPagou && !r.pagoPor
    if (reembolsavel && typeof r.enviadoPor === 'string' && r.enviadoPor.trim()) {
      linhas.push(`  reembolso para ${r.enviadoPor.trim()}`)
    } else if (reembolsavel && r.enviadoPor === null && pendente.enviadoPor) {
      linhas.push('⚠ O número de quem mandou não está cadastrado no sistema — o reembolso ficou no nome de quem aprova.')
    }

    // O gasto entrou num dia que não é o de hoje — às vezes em outro mês.
    // Sem dizer, a pessoa procura o lançamento no dia em que mandou a foto e
    // conclui que ele sumiu.
    if (diasEntre(data, diaDoEnvio(pendente.enviadoEm)) > AVISAR_DATA_APOS_DIAS) {
      linhas.push(`  comprovante de ${dataCurta(data)}`)
    }

    if (!dados.valorDigitado) linhas.push('⚠ Esse valor eu li da imagem. Confere ao aprovar.')

    // A obra veio do hábito, não do que foi escrito: diz isso, e como corrigir.
    if (dados.obraDoHabito) {
      linhas.push(`📌 Obra pelo hábito: das últimas ${dados.obraDoHabito.total} vezes deste fornecedor, ${dados.obraDoHabito.vezes} foram nessa obra. Se não for, cita esta mensagem e escreve *obra* e o nome certo.`)
    }

    // Dizer que aprendeu não é enfeite: é o que faz a pessoa confiar em
    // escrever daquele jeito de novo, em vez de achar que deu sorte.
    if (pendente.apelidoAprendido) {
      linhas.push(`_(anotei que "${pendente.apelidoAprendido}" é essa obra — da próxima vez já sei)_`)
    }

    return { perguntando: false, texto: linhas.join('\n'), desfecho: 'lancado' }
  }

  // A obra não foi reconhecida pelo SISTEMA (não pela nossa lista): pergunta
  // de novo com os nomes que ele mesmo devolveu, que são os certos.
  if (r.obraNaoAchada && !pendente.jaPerguntouObra) {
    pendente.jaPerguntouObra = true
    pendente.jaPerguntou = false
    // O que a pessoa escreveu COMO obra e o sistema não reconheceu. É daqui
    // que se aprende o apelido quando ela apontar a obra — e não da descrição
    // da compra, que é o que sobrava depois de zerar a obra.
    if (dados.obra) pendente.obraEscrita = String(dados.obra)
    pendente.dados = { ...dados, obra: null }
    return { perguntando: true, texto: perguntar(pendente, ['obra'], r.obras ?? []), desfecho: 'pergunta', pergunta: 'obra' }
  }

  if (r.semRota) console.warn('[gastos] servidor ainda sem /lancar — mandando para a caixa.')
  else console.warn('[gastos] lançamento falhou:', r.motivo ?? r.status)

  const cx = await paraCaixa(pendente)
  return { perguntando: false, texto: cx.texto, caixaRecusou: !cx.ok, desfecho: cx.ok ? 'caixa' : 'caixa-recusou' }
}

/**
 * Para onde vai o que NÃO é gasto ainda: boleto a vencer, orçamento, nota a
 * prazo.
 *
 * É O ÚNICO LUGAR QUE SABE ESSE DESTINO. Hoje é a caixa de comprovantes, com
 * uma marca no começo do texto ("A PAGAR — boleto, vence 05/12"), porque o
 * agente de contas a pagar ainda não existe. No dia em que existir, troca-se
 * o corpo desta função — quem decide que é "a pagar" (a-pagar.js) e quem
 * chama (processar.js) não mudam.
 *
 * Devolve `{ ok, texto }`: o que dizer no grupo, ou o motivo de a caixa ter
 * recusado.
 */
export async function mandarParaContasAPagar(pendente, situacao) {
  pendente.marcaDaCaixa = situacao.marca
  /*
    Chave PRÓPRIA para esta ida à caixa.

    O documento "a pagar" fica esperando um *pago* — e aí é LANÇADO, com a
    chave de sempre (o id da mensagem). O Obras guarda a chave por usuário do
    token, não por rota, e devolve a resposta guardada para quem repete: com
    a mesma chave aqui, o /lancar do "pago" recebia de volta a resposta desta
    caixa. Nenhum gasto era criado, e o robô dizia "✅" e anotava como
    lançado — o que ainda barrava o mesmo arquivo por 30 dias.
  */
  const cx = await paraCaixa(pendente, { chave: `${pendente.idMensagem ?? pendente.id}:a-pagar` })
  if (!cx.ok) return { ok: false, texto: cx.texto }
  console.log(`[gastos] ${discreto(pendente.de)} → A PAGAR (${situacao.tipo ?? 'dito pela pessoa'}), não lançado`)
  return { ok: true, texto: avisoDeAPagar(situacao) }
}

/**
 * Manda para a caixa — o caminho de quando não dá para lançar.
 *
 * Devolve { ok, texto }. Quem chama só tira o comprovante da espera com
 * ok: antes ele era apagado mesmo quando a caixa recusava (Obras fora do ar,
 * token revogado, limite de envios) — e não ficava em lugar nenhum.
 *
 * `chave` troca o Idempotency-Key; sem ela vale o id da mensagem, o mesmo do
 * /lancar — de propósito: se um /lancar passou no sistema e só a resposta se
 * perdeu, a caixa com a mesma chave não cria uma segunda cópia.
 */
export async function paraCaixa(pendente, { chave = null } = {}) {
  const texto = await textoDaCaixa(pendente, chave)
  const ok = !pendente.caixaRecusouEm
  if (ok) memoria.contar('caixa')
  return { ok, texto }
}

async function textoDaCaixa(pendente, chave = null) {
  const dados = pendente.dados ?? {}
  const envio = await enviarComprovante({
    arquivo: pendentes.arquivoDe(pendente),
    nomeArquivo: pendente.nomeArquivo,
    tipo: pendente.tipo,
    // A marca ("A PAGAR — boleto, vence 05/12") abre o texto: é a primeira
    // coisa que quem olha a caixa tem de ver.
    texto: [pendente.marcaDaCaixa, montarTexto(dados, pendente.lido?.observacao)].filter(Boolean).join('\n'),
    idMensagem: chave ?? pendente.idMensagem ?? pendente.id,
    extras: {
      obra: dados.obra,
      descricao: dados.descricao,
      categoria: dados.tipo,
      valor: dados.valor,
      // A mesma data que o lançamento usaria: é com ela que o formulário
      // da caixa abre preenchido.
      data: dataDoGasto(pendente, dados),
      dataComprovante: dados.dataComprovante,
      estabelecimento: dados.estabelecimento,
      documento: dados.documento,
      arquivoHash: pendente.arquivoHash,
      enviadoPor: pendente.enviadoPor ?? null,
      formaPagamento: dados.formaPagamento,
      confianca: dados.confianca,
    },
  })

  console.log(`[gastos] ${discreto(pendente.de)} → caixa: ${envio.ok ? 'ok' : envio.motivo}`)
  if (envio.ok) delete pendente.caixaRecusouEm
  else pendente.caixaRecusouEm = Date.now()
  if (envio.ok) {
    memoria.anotarLancamento({
      obra: dados.obra, valor: dados.valor, descricao: dados.descricao,
      categoria: dados.tipo, de: pendente.de, resultado: 'caixa',
      idMensagem: pendente.idMensagem,
      documento: dados.documento, arquivoHash: pendente.arquivoHash,
      data: dataDoGasto(pendente, dados),
    })
  }

  if (!envio.ok) {
    if (envio.status === 401) return '❌ Meu acesso ao sistema de obras foi recusado (token inválido ou revogado). Avisa quem cuida do sistema.'
    if (envio.status === 429) return '⏳ Muitos envios de uma vez. Manda esse de novo daqui a um minuto, por favor.'
    if (envio.motivo === 'grande-demais') return '❌ O arquivo passou de 20 MB. Manda a foto em vez do PDF, ou tira outra foto.'
    if (envio.status === 400) return `❌ O sistema de obras não aceitou esse arquivo (${envio.motivo}).`
    return '❌ Não consegui falar com o sistema de obras agora. Manda de novo daqui a pouco — não vai duplicar.'
  }

  const linhas = [`📥 ${envio.mensagem || 'Comprovante recebido.'}`]
  const resumo = [
    dados.obra, dados.descricao,
    dados.tipo ? dados.tipo.replace(/_/g, ' ').toLowerCase() : null,
    moeda(dados.valor),
  ].filter(Boolean)
  if (resumo.length) linhas.push(resumo.join(' · '))

  const falta = [!dados.obra && 'a obra', dados.valor == null && 'o valor'].filter(Boolean)
  if (falta.length) linhas.push(`Faltou ${falta.join(' e ')} — completa em /m/gasto, na caixa.`)
  return linhas.join('\n')
}
