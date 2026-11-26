import { test } from "node:test";
import assert from "node:assert/strict";
import { validarCnpj, mascararCnpj, limparCnpj } from "./cnpj.mjs";

test("CNPJ numérico válido e inválido", () => {
  assert.equal(validarCnpj("11.222.333/0001-81"), true);
  assert.equal(validarCnpj("11222333000181"), true);
  assert.equal(validarCnpj("11.222.333/0001-82"), false);
  assert.equal(validarCnpj("00.000.000/0000-00"), false);
  assert.equal(validarCnpj("1122233300018"), false);
});

test("CNPJ alfanumérico (exemplo oficial da Receita)", () => {
  assert.equal(validarCnpj("12.ABC.345/01DE-35"), true);
  assert.equal(validarCnpj("12.ABC.345/01DE-36"), false);
});

test("máscara", () => {
  assert.equal(mascararCnpj("11222333000181"), "11.222.333/0001-81");
  assert.equal(mascararCnpj("12abc34501de35"), "12.ABC.345/01DE-35");
  assert.equal(mascararCnpj("1122"), "11.22");
  assert.equal(mascararCnpj("11222333000AB1"), "11.222.333/000A-1"); // letra no DV é ignorada
  assert.equal(limparCnpj("12.ABC.345/01DE-35"), "12ABC34501DE35");
});
