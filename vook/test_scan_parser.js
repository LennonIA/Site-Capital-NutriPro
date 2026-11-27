// Testes do extrator do Vook Scan (roda em Node, sem navegador): node test_scan_parser.js
const assert = require("assert");
const {parse} = require("./web/scan.js");
const catalog = [["padeiro","Padeiro"],["confeiteiro","Confeiteiro"],["confeiteira","Confeiteiro"],["auxiliar de cozinha","Auxiliar de cozinha"],["cozinheiro","Cozinheiro"]];
let n = 0; const ok = (label, cond) => { assert(cond, label); n++; console.log("  ✓", label); };

let r = parse(`CONTRATO DE TRABALHO\nEmpregador: PADARIA SOL LTDA\nCNPJ 12.345.678/0001-90\nCargo: Padeiro\nCBO 848305\nData de admissão: 01/03/2021\nData de saída: 15/08/2023\nSalário R$ 2.100,00\nCPF 123.456.789-00`, catalog);
ok("CTPS: função, empresa e período", r.funcao === "Padeiro" && r.empresa === "PADARIA SOL LTDA" && r.periodo === "03/2021 a 08/2023");
ok("CTPS: não extrai CPF, CNPJ nem salário", !JSON.stringify(r).match(/123\.456|12\.345|2\.100|CPF/));

r = parse("Confeiteira | Doce Arte Ltda | 2019 - 2022", catalog);
ok("Currículo em linha: sinônimo vira profissão do catálogo", r.funcao === "Confeiteiro" && r.empresa === "Doce Arte Ltda" && r.periodo === "2019 a 2022");

r = parse("Auxiliar de cozinha — Restaurante Bom Prato (mar/2022 - atual)", catalog);
ok("Currículo: mês por extenso e vínculo atual", r.funcao === "Auxiliar de cozinha" && r.empresa === "Restaurante Bom Prato" && r.periodo === "03/2022 a atual");

r = parse("Empresa: Mercado Central\nFunção: Cozinheiro\nData de admissão: 10/03/2021\nContrato vigente atualmente", catalog);
ok("Admissão sem saída e vínculo atual", r.periodo === "03/2021 a atual" && r.funcao === "Cozinheiro");

r = parse("texto aleatório sem dados profissionais", catalog);
ok("Texto sem dados não inventa nada", !r.funcao && !r.empresa && !r.periodo);

r = parse("Cargo:\nPadeiro\nEmpregador:\nPadaria Estrela", catalog);
ok("Valor na linha seguinte ao rótulo", r.funcao === "Padeiro" && r.empresa === "Padaria Estrela");

r = parse("C4rgo: Padeiro\nEmpresa Padaria Lua\n", catalog);
ok("OCR ruidoso: cai no catálogo de profissões", r.funcao === "Padeiro");
console.log(`Extrator do Scan: ${n} verificações aprovadas.`);
