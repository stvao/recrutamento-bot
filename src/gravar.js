/**
 * Gravar um arquivo de estado sem nunca deixá-lo pela metade.
 *
 * Escreve num temporário ao lado e renomeia por cima. Escrevendo direto, uma
 * queda (deploy, falta de memória, disco cheio) no meio da gravação deixava o
 * arquivo cortado — e quem relê um arquivo cortado começa do zero: o robô
 * esquecia o que já tinha mandado hoje, ou perdia a ficha que ia reenviar.
 */
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export function gravarInteiro(caminho, conteudo) {
  mkdirSync(dirname(caminho), { recursive: true })
  const temp = `${caminho}.tmp`
  try {
    writeFileSync(temp, conteudo)
    renameSync(temp, caminho)
  } catch (e) {
    try { rmSync(temp, { force: true }) } catch { /* o erro que importa é o de cima */ }
    throw e
  }
}
