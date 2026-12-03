// Escrita à mão, sem `new URL`, pela mesma razão de `features/receitas/endereco.ts`:
// a implementação de `URL` do React Native é parcial. Exige um host logo depois
// do `https://`, sem usuário e senha embutidos (`@`) e sem espaço.
const HTTPS = /^https:\/\/[^\s/?#@]+(?:[/?#]\S*)?$/i;

/** Se o endereço é uma requisição cifrada. Qualquer outro protocolo é `false`. */
export function ehHttps(endereco: string): boolean {
  return HTTPS.test(endereco);
}
