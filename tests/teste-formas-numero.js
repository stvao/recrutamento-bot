import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formasDoNumero } from '../src/baileys.js'

test('celular digitado com o 9 também tenta sem o 9', () => {
  assert.deepEqual(formasDoNumero('(48) 99111-2222'), ['5548991112222', '554891112222'])
})
test('celular sem o 9 também tenta com o 9', () => {
  assert.deepEqual(formasDoNumero('554891112222'), ['554891112222', '5548991112222'])
})
test('fixo não ganha 9', () => {
  assert.deepEqual(formasDoNumero('1432001000'), ['551432001000'])
})
