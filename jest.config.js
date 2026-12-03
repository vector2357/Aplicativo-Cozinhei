module.exports = {
  preset: 'jest-expo',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  // O Reanimated 4 roda sobre `react-native-worklets`, cujo pacote publica
  // arquivos `.native.js` que o resolvedor padrão do Jest escolhe por engano —
  // e aí o worklet tenta subir a ponte nativa em ambiente Node, estourando em
  // `loadUnpackers`. Este resolvedor vem do próprio pacote e serve só para
  // preferir a versão de JavaScript puro dentro dele.
  resolver: 'react-native-worklets/jest/resolver.js',
  // `renderRouter` (expo-router/testing-library) chama `jest.useFakeTimers()`
  // por conta própria. Sem este padrão, `setImmediate` seria falsificado junto
  // — e é nele que o `act` assíncrono do testing-library se apoia para
  // esvaziar a fila de renderização, o que trava o teste inteiro.
  fakeTimers: { doNotFake: ['setImmediate'] },
  // 5s é o padrão do Jest e é curto demais para as suítes que montam o
  // navegador inteiro (`renderRouter`): com todas as suítes rodando em
  // paralelo, elas passam sozinhas e estouram o tempo em conjunto, o que dá
  // uma falha que depende da carga da máquina — pior que uma suíte lenta,
  // porque ninguém sabe se é bug ou azar.
  testTimeout: 20000,
  // Mesmo com o teto acima, as suítes que montam o navegador inteiro estouram
  // quando a máquina inteira roda teste ao mesmo tempo: a primeira de cada uma
  // carrega todas as rotas, e com um processo por núcleo isso passa de 20 s.
  // Metade dos núcleos mantém a suíte estável sem deixá-la lenta.
  maxWorkers: '50%',
  collectCoverageFrom: ['src/**/*.{ts,tsx}', '!src/**/*.d.ts', '!src/**/__mocks__/**'],
  coverageReporters: ['text', 'text-summary', 'lcov'],
  // Piso exigido pela etapa 08. Abaixo dele `npm run test:cobertura` falha —
  // cobertura que só é medida, e não cobrada, cai sem ninguém notar.
  coverageThreshold: {
    global: { statements: 70, branches: 70, functions: 70, lines: 70 },
  },
};
