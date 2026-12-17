# calendar

## Cérebro do João (ler antes, alimentar depois)
- O cérebro é o repositório MxTxDEV/cerebro-mota, pasta `cerebro/`. Ao abrir a sessão, o hook
  `.claude/cerebro.sh` mostra onde ele está e o índice curto. Se não aparecer, procure em
  `../cerebro-mota/`, `~/projetos/cerebro-mota/` ou `docs/cerebro/`.
- **Antes** de pesquisar na web, instalar biblioteca ou escrever do zero: veja se o cérebro já
  resolve (padrões fixos, receitas, integrações, a nota deste projeto em `por-projeto/`).
  Leia só as notas que o pedido usa; nunca o cérebro inteiro.
- **Depois** de terminar um trabalho que ensinou algo (decisão, erro resolvido, receita, passo do
  João): grave uma entrada curta em `cerebro-mota/diario/` no formato de `diario/LEIA-ME.md` e
  rode `bash .claude/cerebro.sh salvar <arquivo>`. O hook lembra uma vez por sessão.
- Nunca grave no cérebro senha, chave, token, URL de banco ou dado de cliente. Só o NOME da variável.
- Se o cérebro estiver errado ou velho, diga na entrada do diário; a rotina diária corrige a nota.
