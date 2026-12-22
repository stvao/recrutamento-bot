/**
 * Comprovantes — o miolo: junta o que foi escrito com o que foi lido da
 * imagem e decide se lança, pergunta ou manda para a caixa.
 *
 * Parte do módulo de comprovantes (ver `entrada.js` para a visão geral).
 */
import { lerComprovante } from './ia-visao.js'
import { obrasDoSistema, pagadoresConhecidos, lancadosDoSistema } from './obras-client.js'
import { enviarMensagem } from '../connectors.js'
import { interpretar, combinar, acharValor, nomesDe, acharObra, temNomeDePessoa, nomesDePessoaNoTexto, obrasDaCidade } from './lancamento.js'
import { quemE } from '../rh-client.js'
import { entenderFrase, iaFraseLigada, CORRIGINDO } from './ia-frase.js'
import { norm, discreto } from '../texto.js'
import { perguntar, perguntarPagador, perguntarValorLido, perguntarObraDoHabito, perguntarObraDoRh, perguntarObraDaCidade, EMPRESA_NO_TEXTO } from './perguntas.js'
import { fornecedorDe, habitoDe, eventosDoFornecedor, habitoAutomatico, HABITO_DIAS } from './habito.js'
import { ehGrupoDeLeitura } from './autorizacao.js'
import { lancar, paraCaixa, diaDoEnvio, dataDoGasto, mandarParaContasAPagar } from './saida.js'
import { pagoOuAPagar, perguntaDePago } from './a-pagar.js'
import {
  mesmoArquivo, parecido, classificar, avisoDeMesmoArquivo, avisoDeJaLancado, perguntaDeRepetido, documentoComparavel,
} from './duplicata.js'
import * as pendentes from './pendentes.js'
import * as memoria from './memoria.js'

/**
 * Obras de reserva, do .env.
 *
 * A fonte de verdade é o sistema de obras (obrasDoSistema). Esta lista só
 * cobre o intervalo em que ele não responde — sem nome de obra nenhum, toda
 * legenda escrita corrido viraria "faltou a obra".
 */
export const OBRAS_RESERVA = (process.env.GASTOS_OBRAS || '')
  .split(',').map(o => o.trim()).filter(Boolean)

/**
 * As obras conhecidas agora: as do sistema, ou a reserva do .env.
 *
 * Os apelidos APRENDIDOS entram junto. Eles vêm no campo do endereço, que a
 * busca por palavra distintiva já varre — assim "escola do zé", uma vez
 * confirmado por você, passa a achar a obra sozinho, sem caminho novo.
 */
export async function obrasConhecidas() {
  const doSistema = (await obrasDoSistema()) ?? OBRAS_RESERVA
  const aprendidos = memoria.apelidosPorObra(doSistema)
  if (!aprendidos.size) return doSistema

  return doSistema.map((o) => {
    const nome = typeof o === 'string' ? o : o.nome
    const apelidos = aprendidos.get(nome)
    if (!apelidos?.length) return o
    // Mantém o resto (o município, sobretudo): sem ele a cidade da obra
    // sumia justamente das obras que já tinham apelido aprendido.
    return typeof o === 'string' ? { nome, endereco: '', apelidos } : { ...o, apelidos }
  })
}

/**
 * Diz alguma coisa FORA da resposta a uma mensagem.
 *
 * A cobrança sai horas depois, e o prazo estoura sozinho: não há mensagem a
 * que responder. O canal é quem sabe mandar; aqui só se usa o que ele
 * entregou. Sem isso, registra e segue — falar é desejável, e não conseguir
 * falar não pode derrubar o lançamento.
 */
export async function avisar(pendente, texto) {
  if (!texto) return null

  // Comprovante que não chegou pela conversa (veio do grupo antigo): tudo que
  // se diz sobre ele começa dizendo DE QUAL se está falando — data, quem
  // mandou, o que escreveu. Não há foto ali para a pessoa olhar.
  if (pendente?.prefixo) texto = `${pendente.prefixo}\n${texto}`

  // A última trava do grupo só de leitura: aconteça o que acontecer acima,
  // nada é dito num grupo onde o robô só lê.
  if (pendente?.chat && ehGrupoDeLeitura(pendente.chat)) {
    console.error('[gastos] BLOQUEADO: tentativa de falar num grupo só de leitura. Nada foi enviado.')
    return null
  }

  try {
    if (typeof pendente?.enviar === 'function') {
      const r = await pendente.enviar(texto)
      return r?.id ?? null
    }

    /*
      Sem a função de envio, mas com o endereço da conversa.

      É o caso do comprovante recuperado do DISCO depois de um reinício: a
      ficha sobrevive, a função não — ela é um fecho sobre a mensagem que
      chegou. Sem esta saída, a cobrança e o aviso de prazo desses ficariam
      só no log, e a pessoa nunca saberia que o comprovante dela foi para a
      caixa.
    */
    if (pendente?.chat) {
      // O id da mensagem volta para quem chamou: é por ele que a pessoa
      // responde CITANDO. Antes era jogado fora, e uma pergunta feita por
      // este caminho saía duas vezes — quem chamava, sem o id, concluía que
      // nada tinha sido dito e mandava de novo.
      const r = await enviarMensagem(pendente.chat, texto)
      return r?.id ?? null
    }

    console.log(`[gastos] (sem canal para avisar) ${discreto(pendente?.de)}: ${String(texto).replace(/\n/g, ' / ')}`)
  } catch (e) {
    console.warn('[gastos] não consegui avisar:', e.message)
  }
  return null
}

/**
 * A obra do funcionário citado, pelo RH. Devolve { nome, obra } ou null.
 *
 * Os nomes vêm da legenda (e das respostas) e, num Pix, de quem recebeu
 * (lido da imagem). Tenta o nome mais completo e depois só o primeiro nome.
 * Só vale resposta de FUNCIONÁRIO com obra, e a obra tem de ser uma das que
 * estão abertas no sistema de obras.
 */
async function obraPeloRh(pendente, dados, obras) {
  const escrito = [pendente.descricao, ...(pendente.respostas ?? [])].filter(Boolean).join(' ')
  const nomes = [
    ...(dados.estabelecimento && temNomeDePessoa(dados.estabelecimento) ? [dados.estabelecimento] : []),
    ...nomesDePessoaNoTexto(escrito),
  ]
  const tentativas = [...new Set(nomes.flatMap(n => [n, n.split(' ')[0]]))].slice(0, 4)
  const lista = nomesDe(obras)
  for (const nome of tentativas) {
    const ficha = await quemE({ nome }).catch(() => null)
    if (ficha?.tipo !== 'funcionario' || !ficha.obra) continue
    const obra = lista.find(o => norm(o) === norm(ficha.obra)) ?? acharObra(String(ficha.obra), obras).achado
    if (obra) return { nome: ficha.primeiroNome || nome.split(' ')[0], obra }
  }
  return null
}

/** Sugerir a obra pela cidade impressa no comprovante? Ligado por padrão; GASTOS_CIDADE_COMPROVANTE=off desliga. */
const cidadeLigada = () => String(process.env.GASTOS_CIDADE_COMPROVANTE ?? 'on').toLowerCase() !== 'off'

/** Timers da espera pela legenda, por comprovante. Fora da ficha: não vão para o disco. */
export const timersLegenda = new Map()
/** Comprovantes sendo processados agora (a leitura da foto leva até ~100 s). */
export const emAndamento = new Set()
/** Os que já passaram da última decisão e estão sendo lançados agora. */
export const emLancamento = new Set()

/** O mesmo comprovante nunca é processado por dois caminhos ao mesmo tempo. */
export function processarUmaVez(p) {
  if (emAndamento.has(p.id)) return Promise.resolve(null)
  emAndamento.add(p.id)
  return resolveDireto(p).finally(() => emAndamento.delete(p.id))
}

/**
 * Processa um comprovante e devolve o texto para quem estiver ouvindo.
 *
 * Resolvido, sai da lista e do disco. Faltando informação, vira pergunta e
 * continua esperando — cada um por conta própria.
 */
async function resolveDireto(p) {
  let r = await processar(p)

  // A pessoa cancelou enquanto a foto era lida, e o que saiu foi uma pergunta:
  // não pergunta, vai para a caixa. O "a pagar" já foi para lá.
  if (r.perguntando && p.cancelado) {
    r = p.naCaixaAPagar ? { ...r, perguntando: false } : await caixaDoCancelado(p)
  }

  // Como terminou, para quem está acompanhando de fora (o atraso). Fica no
  // objeto, que continua na mão de quem chamou mesmo depois de sair do disco.
  p.desfecho = r.desfecho ?? null

  // Para o relatório da semana: o que aconteceu com este comprovante.
  if (r.perguntando && r.desfecho === 'pergunta') {
    p.perguntas = (p.perguntas ?? 0) + 1
    memoria.contar('pergunta')
  }
  if (r.desfecho === 'mesmo-arquivo' || r.desfecho === 'ja-lancado') memoria.contar('repetidoBarrado')
  if (r.desfecho === 'lancado') {
    memoria.contar('lancado')
    if (!p.perguntas) memoria.contar('semPergunta')
    if (p.dados?.obraDoHabito) memoria.contar('habitoDireto')
    if (p.dados?.obraDaIa || p.iaFrase?.r) memoria.contar('ia')
  }

  if (!r.perguntando) {
    // A caixa recusou: o comprovante CONTINUA esperando, e a ronda tenta de
    // novo. Apagar aqui era perdê-lo sem rastro.
    if (r.caixaRecusou) pendentes.atualizar(p)
    else pendentes.remover(p.id)
    return r.texto
  }

  // Ficou esperando. Quantos mais estão na mesma situação? Dizer isso evita
  // a sensação de bagunça de quem mandou vários e não sabe o que falta.
  const outros = pendentes.doRemetente(p.de).filter(x => x.id !== p.id && x.perguntadoEm).length
  const texto = outros
    ? `${r.texto}\n_(responde citando esta mensagem — tenho mais ${outros} esperando)_`
    : r.texto

  const idPergunta = await avisar(p, texto)
  if (idPergunta) {
    // Guarda o id da PERGUNTA: citar a pergunta é o jeito mais natural de
    // responder, e sem isto só citar a foto funcionaria.
    p.idPergunta = idPergunta
  }
  p.perguntadoEm = Date.now()
  pendentes.atualizar(p)

  // Já foi dito por `avisar`; devolver de novo mandaria a mesma coisa duas
  // vezes. Quando não há canal, volta como resposta normal.
  return idPergunta ? null : texto
}

/**
 * O que dizer da leitura no log: o tipo, a confiança e QUAIS campos vieram.
 * O conteúdo (quem recebeu, documento, valor) fica na ficha — o log é lido por
 * mais gente e guardado por mais tempo.
 */
function resumoDaLeitura(lido) {
  if (!lido) return 'nenhuma'
  const campos = Object.keys(lido).filter(k => lido[k] != null && lido[k] !== '')
  return `${lido.tipoDocumento ?? 'tipo não identificado'}, confiança ${lido.confianca ?? '?'}, campos: ${campos.join(', ')}`
}

async function caixaDoCancelado(p) {
  const cx = await paraCaixa(p)
  return { perguntando: false, texto: cx.texto, caixaRecusou: !cx.ok, desfecho: cx.ok ? 'caixa' : 'caixa-recusou' }
}

/** Entrega pela promessa que ficou aberta, quando existe. */
export function entregar(p, texto) {
  if (p.responder) {
    p.responder(texto)
    p.responder = null
    return null
  }
  return texto
}

/**
 * Junta tudo que se sabe e decide: lança, pergunta, ou manda para a caixa.
 *
 * Devolve `{ perguntando, texto }`. Quem chama precisa saber a diferença:
 * uma pergunta trava a fila esperando resposta; o resto segue adiante.
 *
 * Devolve também `desfecho` — 'lancado', 'reenvio', 'mesmo-arquivo',
 * 'ja-lancado', 'caixa', 'caixa-recusou', 'pergunta' (com `pergunta` dizendo
 * qual) — e, quando bateu com um lançamento, o `item`.
 *
 * Com `ensaio`, decide tudo igual e NÃO ESCREVE nada: não lança, não manda
 * para a caixa. Onde lançaria, devolve o desfecho 'lancaria'. É o que permite
 * ao atraso mostrar o que faria antes de fazer — pela MESMA decisão, e não
 * por uma cópia dela que um dia divergiria.
 */
export async function processar(pendente, { ensaio = false } = {}) {
  const obras = await obrasConhecidas()

  /*
    Tudo que a pessoa escreveu, na legenda e nas respostas, lido JUNTO.

    Junto e não separado: quem manda a foto com "zeta" e depois responde
    "1400" tem um lançamento só na cabeça, e interpretar as duas frases
    isoladamente perderia a metade de cada uma.
  */
  const escritoTudo = [pendente.descricao, ...(pendente.respostas ?? [])]
    .filter(Boolean).join(', ')

  const escrito = interpretar(escritoTudo, obras, pagadoresConhecidos())

  /*
    Resposta a "Vi dois valores aí... qual é o do comprovante?".

    Tudo é lido junto (legenda + respostas), então a resposta se SOMAVA aos
    dois valores da legenda e o texto continuava ambíguo — a pergunta voltava
    para sempre. A resposta mais recente com um valor só decide.
  */
  if (escrito.valorAmbiguo?.length && pendente.respostas?.length) {
    for (const r of [...pendente.respostas].reverse()) {
      const v = acharValor(r)
      if (v.valor != null && !v.ambiguo) {
        escrito.valor = v.valor
        escrito.valorAmbiguo = null
        escrito.valorIncerto = false
        break
      }
    }
  }

  /*
    É O MESMO ARQUIVO de um gasto já lançado? Então não há o que perguntar.

    Antes de ler a imagem, e antes de perguntar obra ou valor: a impressão
    digital não depende de nada disso, e fazer a pessoa responder duas
    perguntas para só então ouvir "esse já entrou" seria gastar o tempo dela
    — e uma leitura da IA — à toa.

    É a ÚNICA situação em que o robô deixa de lançar sem ninguém dizer "é o
    mesmo". Vale porque aqui não há palpite: bytes iguais são o mesmo
    comprovante, e não dois pagamentos de mesmo valor.
  */
  // Ficha gravada por uma versão anterior não tem a impressão: calcula agora.
  if (!pendente.arquivoHash) pendente.arquivoHash = pendentes.impressaoDigital(pendentes.arquivoDe(pendente))

  // Comprovante do atraso é de semanas atrás: a comparação com o sistema
  // tem de começar antes dele, e não nos últimos 30 dias.
  //
  // Fora do atraso, a lista vem dos últimos 90 dias: é dela que sai também o
  // HÁBITO do fornecedor (ver habito.js). Para comparar repetido, só os
  // últimos 30 contam — como sempre foi.
  const DIA = 24 * 60 * 60 * 1000
  const desde = pendente.atraso?.desde ?? diaDoEnvio(Date.now() - HABITO_DIAS * DIA)
  const listaDoSistema = await lancadosDoSistema(desde)
  const corteRepetido = pendente.atraso?.desde ?? diaDoEnvio(Date.now() - memoria.DIAS_DE_COMPARACAO * DIA)
  const jaLancados = {
    // `simulados`: num ensaio, o que os comprovantes anteriores DO MESMO
    // ensaio lançariam — senão dois iguais no mesmo zip passariam os dois.
    locais: [...memoria.lancadosRecentes(), ...(pendente.simulados ?? [])],
    doSistema: listaDoSistema ? listaDoSistema.filter(l => !l.data || String(l.data).slice(0, 10) >= corteRepetido) : null,
  }

  const identico = mesmoArquivo(
    { arquivoHash: pendente.arquivoHash, idMensagem: pendente.idMensagem }, jaLancados,
  )
  if (identico) {
    console.log(`[gastos] ${discreto(pendente.de)} → mesmo arquivo de um gasto já lançado, não lancei de novo`)
    return { perguntando: false, texto: avisoDeMesmoArquivo(identico), desfecho: 'mesmo-arquivo', item: identico }
  }

  // A imagem é lida UMA vez e guardada: numa segunda passada, depois da
  // resposta, reler custaria mais 20 segundos e daria o mesmo resultado.
  if (pendente.lido === undefined) {
    pendente.lido = await lerComprovante({
      arquivo: pendentes.arquivoDe(pendente), tipo: pendente.tipo, descricao: escritoTudo,
    }).catch(() => null)
    console.log('[gastos] leitura da imagem:', resumoDaLeitura(pendente.lido))
  }

  const dados = combinar(escrito, pendente.lido)

  // Obra escolhida pelo número da lista manda em tudo: foi a pessoa que
  // apontou, e não há leitura de texto que valha mais que isso.
  if (pendente.obraEscolhida) dados.obra = pendente.obraEscolhida

  // Idem para o sócio apontado na resposta à pergunta "quem pagou?".
  if (pendente.pagadorEscolhido) dados.pagoPor = pendente.pagadorEscolhido

  // As outras obras apontadas na resposta ("1 e 2", "as duas"): rateio.
  if (pendente.rateioEscolhido?.length) {
    dados.rateio = pendente.rateioEscolhido.filter(o => o !== dados.obra)
  }

  /*
    "Caixa da empresa", "pago pela empresa", escrito na legenda ou numa
    resposta: quem pagou foi a empresa. Não há o que perguntar.

    Sem isto a frase virava descrição e o gasto entrava como reembolsável —
    caso real, 23/11/2026: "Marmita Caixa da empresa", com o aviso de que o
    reembolso tinha ficado no nome de quem aprova.
  */
  if (!dados.pagoPor && EMPRESA_NO_TEXTO.test(escritoTudo)) {
    pendente.empresaPagou = true
    pendente.pagadorPerguntado = true
  }

  /*
    A DESCRIÇÃO vem da legenda — não das respostas.

    Tudo que se escreve é lido junto para achar obra, valor e quem pagou. Mas
    a descrição montada desse jeito juntava as respostas às perguntas: "Pode
    manda para o sistema, Ratear entre todas, menos", "corrigindo, não é é
    para ratear e e pagamento feito por simão". É essa linha que quem
    aprova lê.

    Então: a descrição da legenda; sem legenda, o que a IA leu (quem
    recebeu); e só se não houver nenhum dos dois, a das respostas.
  */
  if (pendente.respostas?.length) {
    const daLegenda = pendente.descricao ? interpretar(pendente.descricao, obras, pagadoresConhecidos()).descricao : null
    dados.descricao = daLegenda || pendente.lido?.estabelecimento || dados.descricao
  }

  /*
    O nº do documento, numa forma só — aqui, antes de mandar, guardar ou
    comparar.

    O sistema de obras grava o que recebe e compara letra por letra: "000123"
    e "123" são, para ele, dois documentos. E a IA lê o mesmo cupom de um
    jeito numa foto e de outro na seguinte. Mandando cada leitura como veio,
    a trava de repetido do sistema nunca fecharia.

    O que foi lido fica guardado à parte (`documentoLido`), para o texto da
    caixa mostrar o número como está no papel.
  */
  dados.documentoLido = dados.documento
  dados.documento = documentoComparavel(dados.documento)

  // A pessoa confirmou o valor lido ("sim"): passa a valer como digitado —
  // sai o aviso de "confira", e a pergunta não se repete. Só enquanto o
  // valor for AQUELE: se uma resposta posterior trouxer outro número, é o
  // número novo que vale, e ele já é digitado por conta própria.
  if (dados.valorDaImagem && pendente.valorConfirmado != null
    && Math.abs(dados.valor - pendente.valorConfirmado) < 0.005) {
    dados.valorDaImagem = false
    dados.valorDigitado = true
    dados.confianca = 'digitado'
  }

  /*
    O hábito do fornecedor (ver habito.js): de qual obra e de qual categoria
    costumam ser os gastos dele.

    A CATEGORIA entra direto quando nem a legenda nem a imagem deram — errar
    a categoria é barato, quem aprova vê e troca. A OBRA nunca entra direto:
    vira pergunta, mais abaixo.
  */
  /*
    A IA lendo a FRASE, quando as regras não dão conta (ver ia-frase.js).

    Só quando vale a pena: faltou obra ou valor, ou a pessoa está
    corrigindo ("não é zeta, é keiko"). Corrigindo, o que a IA entendeu
    vale mais que as regras — elas não entendem negação. Sem correção, a IA
    só preenche o que faltou. O resultado fica guardado: a mesma frase não é
    perguntada de novo.
  */
  const trechos = [pendente.descricao, ...(pendente.respostas ?? [])].filter(Boolean)
  const ultimo = trechos.at(-1) ?? ''
  const corrigindo = CORRIGINDO.test(ultimo)
  const faltaAlgo = !dados.obra || dados.valor == null
  if (iaFraseLigada() && trechos.length && (corrigindo || (faltaAlgo && escritoTudo.split(/\s+/).length >= 3))) {
    if (pendente.iaFrase?.chave !== escritoTudo) {
      pendente.iaFrase = { chave: escritoTudo, r: await entenderFrase({ trechos, obras, socios: pagadoresConhecidos() }) }
    }
    const ia = pendente.iaFrase.r
    if (ia) {
      if (ia.obras && !pendente.obraEscolhida && (corrigindo || !dados.obra)) {
        dados.obra = ia.obras[0]
        dados.rateio = ia.obras.slice(1)
        dados.candidatos = null
        dados.obraDaIa = true
      }
      if (ia.valor != null && (corrigindo || (dados.valor == null && !dados.valorAmbiguo?.length))) {
        dados.valor = ia.valor
        dados.valorAmbiguo = null
        dados.valorDigitado = true
        dados.valorDaImagem = false
        dados.confianca = 'digitado'
      }
      if (ia.pagoPor && (corrigindo || !dados.pagoPor)) dados.pagoPor = ia.pagoPor
      if (ia.empresaPagou && !dados.pagoPor) {
        pendente.empresaPagou = true
        pendente.pagadorPerguntado = true
      }
      if (ia.categoria && !dados.tipo) dados.tipo = ia.categoria
    }
  }

  const fornecedor = fornecedorDe(dados)
  const { eventos, eventosCategoria } = eventosDoFornecedor(fornecedor, listaDoSistema, memoria.habitosDe(fornecedor))
  const habito = habitoDe(eventos, { obrasAtuais: nomesDe(obras), eventosCategoria })
  if (!dados.tipo && habito?.categoria) {
    dados.tipo = habito.categoria
    dados.tipoDoHabito = true
  }

  /*
    O hábito serve quando falta a obra — ou quando a pessoa escreveu a
    cidade e a cidade tem duas obras, e o hábito aponta uma delas ("Material
    Bastos", e esse fornecedor é sempre da Keiko).
  */
  const habitoServe = !dados.obra && habito?.obra
    && (!dados.candidatos?.length || dados.candidatos.includes(habito.obra))

  /*
    Hábito FORTE: lança direto, sem perguntar.

    Tantas vezes, e quase sempre na mesma obra, que perguntar de novo só
    atrapalha (decisão do dono, 24/11/2026). A confirmação diz que a obra
    veio do hábito e quantas vezes — quem ler e discordar corrige citando
    ("obra zeta"), e a correção corrige o hábito junto. Nunca depois de a
    pessoa já ter recusado a sugestão neste comprovante.
  */
  if (habitoServe && habito.forte && habitoAutomatico() && !pendente.habitoPerguntado) {
    dados.obra = habito.obra
    dados.candidatos = null
    dados.obraDoHabito = { vezes: habito.vezes, total: habito.total }
  }

  pendente.dados = dados

  // "Cancelar tudo" chegou enquanto a foto era lida: vai para a caixa, com o
  // que foi lido, e não vira lançamento.
  if (pendente.cancelado && !ensaio) return caixaDoCancelado(pendente)

  /*
    É PAGAMENTO FEITO, ou conta a pagar? (ver a-pagar.js)

    Antes de qualquer outra pergunta: não faz sentido pedir a obra de um
    boleto que nem vai virar gasto.

    Boleto ou orçamento sem prova de pagamento não é lançado. Vai para a
    caixa, marcado, e o robô avisa — e o comprovante CONTINUA esperando: se
    já foi pago, a pessoa responde *pago* e ele segue daqui como qualquer
    outro. No atraso não fica esperando (lá cada espera segura o lote de
    perguntas): vai para a caixa e pronto.
  */
  const pg = pagoOuAPagar({
    tipoDocumento: dados.tipoDocumento,
    pagamentoComprovado: dados.pagamentoComprovado,
    vencimento: dados.vencimento,
    escrito: escritoTudo,
    respondeu: pendente.pagamentoConfirmado ? 'pago' : pendente.aPagarConfirmado ? 'a-pagar' : null,
    hoje: diaDoEnvio(pendente.enviadoEm),
  })

  if (pg?.decisao === 'a-pagar') {
    if (ensaio) return { perguntando: false, texto: null, desfecho: 'a-pagar', aPagar: pg }
    const saida = await mandarParaContasAPagar(pendente, pg)
    if (!saida.ok) return { perguntando: false, texto: saida.texto, caixaRecusou: true, desfecho: 'caixa-recusou' }
    if (pendente.atraso) return { perguntando: false, texto: saida.texto, desfecho: 'a-pagar', aPagar: pg }
    pendente.naCaixaAPagar = true
    pendente.jaPerguntou = true
    pendente.ultimaPergunta = 'Se já foi pago, responde *pago*.'
    return { perguntando: true, texto: saida.texto, desfecho: 'a-pagar', aPagar: pg }
  }

  if (pg?.decisao === 'perguntar') {
    pendente.esperandoPago = true
    pendente.jaPerguntou = true
    const pergunta = perguntaDePago(pg)
    pendente.ultimaPergunta = pergunta
    return { perguntando: true, texto: pergunta, desfecho: 'pergunta', pergunta: 'se já foi pago' }
  }

  const falta = []
  if (!dados.obra) falta.push('obra')
  if (dados.valor == null) falta.push('valor')

  /*
    Falta a obra, e este fornecedor é quase sempre da mesma: pergunta "é da
    <obra>, como das outras vezes?" em vez de mostrar a lista inteira.

    Uma vez só por comprovante. Se a pessoa escreveu algo que serve para mais
    de uma obra (a cidade), vale a pergunta entre aquelas — ela já disse
    alguma coisa, e o hábito não deve passar por cima.
  */
  if (falta.includes('obra') && habitoServe && !pendente.habitoPerguntado
    && (!pendente.jaPerguntou || ensaio)) {
    pendente.habitoPerguntado = true
    pendente.esperandoHabito = habito.obra
    pendente.jaPerguntou = true
    return {
      perguntando: true,
      texto: perguntarObraDoHabito(pendente, dados, habito.obra, falta),
      desfecho: 'pergunta',
      pergunta: `${falta.join(' e ')} (pelo hábito do fornecedor, seria ${habito.obra})`,
    }
  }

  /*
    Falta a obra e a legenda fala de uma PESSOA ("Vale Rogério", "Pgto Yuri
    Flor"), ou o comprovante é um Pix para uma pessoa: o RH sabe em que obra
    o funcionário está. Pergunta "É da <obra>? No RH, o Rogério está nela."

    Sugestão, nunca lançamento direto: gente muda de obra, e o mesmo nome
    pode ser de duas pessoas. Uma vez por comprovante.
  */
  if (falta.includes('obra') && !pendente.rhPerguntado && !pendente.habitoPerguntado && (!pendente.jaPerguntou || ensaio)) {
    const doRh = await obraPeloRh(pendente, dados, obras)
    if (doRh && (!dados.candidatos?.length || dados.candidatos.includes(doRh.obra))) {
      pendente.rhPerguntado = true
      pendente.habitoPerguntado = true
      pendente.esperandoHabito = doRh.obra
      pendente.jaPerguntou = true
      return {
        perguntando: true,
        texto: perguntarObraDoRh(pendente, dados, doRh, falta),
        desfecho: 'pergunta',
        pergunta: `${falta.join(' e ')} (pelo RH, ${doRh.nome} está em ${doRh.obra})`,
      }
    }
  }

  /*
    Falta a obra, ninguém escreveu nada que ajude, e o comprovante traz a
    CIDADE de quem recebeu (decisão do dono, 28/11/2026): o cupom do posto
    de Peruíbe quase sempre é da obra de Peruíbe.

    Sugestão, nunca lançamento direto — compra-se numa cidade para a obra da
    vizinha. Uma obra na cidade: "É da <obra>? O comprovante é de <cidade>."
    Mais de uma (Bastos): a pergunta de sempre, só entre elas. Depois do
    hábito e do RH, que sabem mais: o fornecedor de sempre e a pessoa citada
    valem mais do que o endereço da loja. Uma vez por comprovante.
  */
  if (falta.includes('obra') && cidadeLigada() && dados.cidade && !dados.candidatos?.length
    && !pendente.cidadePerguntada && !pendente.habitoPerguntado && (!pendente.jaPerguntou || ensaio)) {
    const daCidade = obrasDaCidade(dados.cidade, obras)
    if (daCidade.length === 1) {
      pendente.cidadePerguntada = true
      pendente.habitoPerguntado = true
      pendente.esperandoHabito = daCidade[0]
      pendente.jaPerguntou = true
      return {
        perguntando: true,
        texto: perguntarObraDaCidade(pendente, dados, daCidade[0], dados.cidade, falta),
        desfecho: 'pergunta',
        pergunta: `${falta.join(' e ')} (pela cidade do comprovante, ${dados.cidade}, seria ${daCidade[0]})`,
      }
    }
    if (daCidade.length > 1) {
      pendente.cidadePerguntada = true
      dados.candidatos = daCidade
      dados.candidatosDaCidade = dados.cidade
    }
  }

  if (falta.length && (!pendente.jaPerguntou || ensaio)) {
    return { perguntando: true, texto: perguntar(pendente, falta, obras), desfecho: 'pergunta', pergunta: falta.join(' e ') }
  }
  if (falta.length) {
    const cx = await paraCaixa(pendente)
    return { perguntando: false, texto: cx.texto, caixaRecusou: !cx.ok, desfecho: cx.ok ? 'caixa' : 'caixa-recusou' }
  }

  /*
    O valor veio só da imagem, e a leitura não é de confiança alta: confirma
    antes de lançar.

    Depois da obra — sem ela o comprovante nem pode entrar, e perguntar as
    duas coisas juntas faz a pessoa responder uma e esquecer a outra — e
    antes de "quem pagou" e da suspeita de repetido, que dependem de o valor
    estar certo. Quando falta o valor INTEIRO a pergunta já foi feita acima
    ("qual foi o valor?"), e a resposta dela é digitada: não há segunda
    pergunta.

    Sem resposta, a ronda cuida como dos outros: um lembrete e, no prazo, a
    caixa — com o valor lido indo como sugestão para quem completar à mão.
  */
  if (dados.valorDaImagem && dados.confiancaLeitura !== 'alta') {
    pendente.esperandoValor = true
    pendente.jaPerguntou = true
    return { perguntando: true, texto: perguntarValorLido(pendente, dados), desfecho: 'pergunta', pergunta: 'confirmar o valor lido' }
  }

  /*
    Obra e valor resolvidos. Falta saber quem bancou — e aí sim se pergunta.

    Depois dos outros dois de propósito: obra e valor decidem SE o gasto pode
    entrar; o sócio decide apenas como ele fica registrado. Perguntar os três
    de uma vez faria a pessoa responder um e esquecer os outros.

    E, ao contrário dos outros dois, esta pergunta NUNCA segura o lançamento.
    Ninguém respondeu? O gasto entra sem o sócio, como entrava antes de esta
    pergunta existir. Trocar um gasto lançado por um campo preenchido seria
    um mau negócio: o campo se completa na aprovação, o gasto perdido não.
  */
  const socios = pagadoresConhecidos()
  if (!dados.pagoPor && socios.length && !pendente.pagadorPerguntado) {
    pendente.pagadorPerguntado = true
    pendente.esperandoPagador = true
    pendente.jaPerguntou = true
    return { perguntando: true, texto: perguntarPagador(pendente, dados, socios), desfecho: 'pergunta', pergunta: 'quem pagou' }
  }

  /*
    Parece com um lançamento recente: pode ser duplicata.

    PERGUNTA, não recusa. Valor repetido é comum de verdade — dois sacos de
    cimento no mesmo dia, a diária do mesmo pedreiro na semana seguinte. Quem
    sabe se é o mesmo pagamento é quem pagou, e barrar sozinho faria o robô
    engolir gasto legítimo em silêncio, que é o pior erro que ele pode
    cometer aqui.

    O que conta como "parece" está em duplicata.js. Olha a memória do robô e
    o que está no sistema — inclusive o que foi lançado à mão.
  */
  if (!pendente.duplicataConfirmada) {
    const novo = {
      obra: dados.obra,
      valor: dados.valor,
      documento: dados.documento,
      // A data com que este gasto vai entrar — a do comprovante, quando é
      // conhecida, que é a que quem lança à mão também usa — e o dia em que
      // foi mandado. A data lida no papel entra mesmo quando a leitura não
      // foi boa o bastante para valer no lançamento: aqui ela só serve para
      // PERGUNTAR, e perguntar a mais custa menos que deixar passar.
      datas: [dataDoGasto(pendente, dados), diaDoEnvio(pendente.enviadoEm), dados.dataComprovante],
      idMensagem: pendente.idMensagem,
    }

    /*
      No ATRASO a régua é outra, e mais graduada (ver `classificar`, em
      duplicata.js). Ali o robô não está conversando com quem acabou de
      pagar: está passando por centenas de comprovantes antigos, parte já
      digitada à mão. Mesmo documento e mesmo valor é "já lançado" e segue
      sem pergunta — perguntar cem vezes o óbvio faria a pessoa parar de
      responder antes de chegar nas dúvidas de verdade.
    */
    const igual = pendente.atraso ? classificar(novo, jaLancados) : parecido(novo, jaLancados)

    if (igual?.grau === 'ja-lancado') {
      console.log(`[gastos] ${discreto(pendente.de)} → já lançado (mesmo documento e valor), não lancei de novo`)
      return { perguntando: false, texto: avisoDeJaLancado(igual), desfecho: 'ja-lancado', item: igual }
    }

    if (igual) {
      pendente.esperandoDuplicata = true
      pendente.jaPerguntou = true
      return {
        perguntando: true,
        texto: perguntaDeRepetido(igual),
        desfecho: 'pergunta',
        pergunta: igual.grau === 'duvida' ? 'dúvida de repetido' : 'provável repetido',
        item: igual,
      }
    }
  }

  if (ensaio) return { perguntando: false, texto: null, desfecho: 'lancaria' }

  // De novo, no último instante: entre a leitura e aqui há consultas ao RH.
  if (pendente.cancelado) return caixaDoCancelado(pendente)

  emLancamento.add(pendente.id)
  try {
    return await lancar(pendente, dados)
  } finally {
    emLancamento.delete(pendente.id)
  }
}
