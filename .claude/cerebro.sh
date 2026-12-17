#!/usr/bin/env bash
# Liga este projeto ao cérebro do João (repositório MxTxDEV/cerebro-mota).
# Chamado pelos hooks do Claude Code (.claude/settings.json ou ~/.claude/settings.json).
#   inicio          -> SessionStart: atualiza o cérebro e entrega o índice curto ao Claude
#   fim             -> Stop: uma vez por sessão, se houve trabalho, pede para gravar o aprendizado
#   salvar ARQUIVO  -> confere segredos, faz commit e push só desse arquivo do diário
# Funciona no Git Bash do Windows, no Mac, no Linux e no Claude Code na web.
set -u
modo="${1:-inicio}"
proj="${CLAUDE_PROJECT_DIR:-$(pwd)}"
nome="$(basename "$proj")"
tmp="${TMPDIR:-/tmp}"

entrada=""
if [ "$modo" != "salvar" ] && [ ! -t 0 ]; then entrada="$(cat)"; fi
sid="$(printf '%s' "$entrada" | sed -n 's/.*"session_id"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1)"
[ -n "$sid" ] || sid="manual"
sid8="$(printf '%s' "$sid" | tr -cd 'A-Za-z0-9' | cut -c1-8)"

# Se o projeto tem a própria cópia deste script, a cópia global não roda (evita duas vezes).
aqui="$(cd "$(dirname "$0")" && pwd)"
if [ -f "$proj/.claude/cerebro.sh" ] && [ "$aqui" != "$(cd "$proj/.claude" && pwd)" ]; then exit 0; fi
# O próprio cérebro não alimenta a si mesmo por este caminho.
[ "$nome" = "cerebro-mota" ] && exit 0

achar_cerebro() {
  for d in "${CEREBRO_DIR:-}" "$proj/../cerebro-mota" "$HOME/projetos/cerebro-mota" \
           "$HOME/cerebro-mota" "/home/user/cerebro-mota" "$proj/docs/cerebro"; do
    if [ -n "$d" ] && [ -f "$d/cerebro/README.md" ]; then (cd "$d" && pwd); return 0; fi
  done
  return 1
}

cerebro="$(achar_cerebro || true)"

case "$modo" in
inicio)
  if [ -z "$cerebro" ] && [ "${CLAUDE_CODE_REMOTE:-}" = "true" ]; then
    git clone -q --depth 20 https://github.com/MxTxDEV/cerebro-mota "$proj/../cerebro-mota" >/dev/null 2>&1 \
      && cerebro="$(cd "$proj/../cerebro-mota" && pwd)"
  fi
  if [ -z "$cerebro" ]; then
    if [ "${CLAUDE_CODE_REMOTE:-}" = "true" ]; then
      echo "CÉREBRO: o repositório MxTxDEV/cerebro-mota não veio nesta sessão. Se você tiver uma ferramenta para adicionar repositório à sessão (ex.: add_repo), adicione MxTxDEV/cerebro-mota, clone em ../cerebro-mota e siga a regra do CLAUDE.md. Se não tiver, avise o João na primeira linha: da próxima vez, selecione também o cerebro-mota ao abrir a sessão. Siga o trabalho normalmente."
    else
      echo "CÉREBRO: não encontrado. Avise o João em uma linha: clonar MxTxDEV/cerebro-mota em ~/projetos/ (ou definir CEREBRO_DIR). Siga o trabalho normalmente."
    fi
    exit 0
  fi
  git -C "$cerebro" pull -q --ff-only >/dev/null 2>&1 || true
  git -C "$proj" rev-parse HEAD > "$tmp/cerebro-$sid8.inicio" 2>/dev/null || true
  echo "CÉREBRO DO JOÃO em: $cerebro/cerebro/"
  echo "Regra: consulte o cérebro ANTES de pesquisar na web ou escrever do zero. Leia só as notas que este pedido usa (tabela abaixo). Não leia tudo."
  nota="$(grep -l -i "MxTxDEV/$nome\b" "$cerebro"/cerebro/por-projeto/*.md 2>/dev/null | head -n 1)"
  [ -n "$nota" ] && echo "Nota deste projeto: ${nota#$cerebro/}"
  echo
  indice="$cerebro/cerebro/INDICE-RAPIDO.md"
  [ -f "$indice" ] || indice="$cerebro/cerebro/README.md"
  # mostra o índice sem o cabeçalho YAML, no máximo 70 linhas (economiza tokens)
  awk 'NR==1 && /^---$/ {y=1; next} y && /^---$/ {y=0; next} !y' "$indice" | head -n 70
  exit 0
  ;;
fim)
  [ -n "$cerebro" ] || exit 0
  marca="$tmp/cerebro-$sid8.feito"
  [ -f "$marca" ] && exit 0
  inicio_head="$(cat "$tmp/cerebro-$sid8.inicio" 2>/dev/null || true)"
  agora_head="$(git -C "$proj" rev-parse HEAD 2>/dev/null || true)"
  mudou=""
  [ -n "$(git -C "$proj" status --porcelain 2>/dev/null | head -n 1)" ] && mudou="sim"
  [ -n "$inicio_head" ] && [ "$inicio_head" != "$agora_head" ] && mudou="sim"
  [ -n "$mudou" ] || exit 0            # conversa sem mudança: não gasta nada
  touch "$marca"
  ls "$cerebro/diario/"*"-$sid8.md" >/dev/null 2>&1 && exit 0
  arq="$cerebro/diario/$(date +%Y-%m-%d)-$nome-$sid8.md"
  {
    echo "Antes de encerrar, alimente o cérebro (uma vez por sessão):"
    echo "1. Crie $arq seguindo o formato de $cerebro/diario/LEIA-ME.md (5 a 15 linhas)."
    echo "2. Só o que serve para o próximo sistema: decisão tomada, erro resolvido e a correção, receita que funcionou, passo que é do João. Sem senha, chave, token, URL de banco nem dado de cliente (nome, telefone, CPF)."
    echo "3. Rode: bash \"$aqui/cerebro.sh\" salvar \"$arq\""
    echo "Se esta sessão não ensinou nada novo, não crie o arquivo e diga só: nada novo para o cérebro."
  } >&2
  exit 2
  ;;
salvar)
  arq="${2:-}"
  [ -n "$cerebro" ] || { echo "Cérebro não encontrado." >&2; exit 1; }
  [ -f "$arq" ] || { echo "Arquivo não existe: $arq" >&2; exit 1; }
  base="$(basename "$arq")"
  [ "$(cd "$(dirname "$arq")" && pwd)" = "$cerebro/diario" ] || { echo "O arquivo precisa estar em $cerebro/diario/" >&2; exit 1; }
  fortes='sk-[A-Za-z0-9_-]{20,}|sk-ant-|ghp_[A-Za-z0-9]{20,}|github_pat_|gho_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY|xox[abp]-[A-Za-z0-9-]{10,}|eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}|(postgres|postgresql|mysql|mongodb(\+srv)?|redis|rediss)://[^[:space:]/:@]+:[^[:space:]@]+@'
  chave='(senha|password|passwd|secret|token|api[_-]?key)[[:space:]]*[:=][[:space:]]*["'"'"'`]?[^[:space:]"'"'"'`<>]{8,}'
  nome_var='[:=][[:space:]]*["'"'"'`]?[A-Z][A-Z0-9_]+["'"'"'`]?([[:space:]]|$)'
  achou="$( { grep -nEi "$fortes" "$arq"; grep -nEi "$chave" "$arq" | grep -vE "$nome_var"; } | cut -d: -f1 | sort -un | tr '\n' ' ')"
  if [ -n "$achou" ]; then
    echo "Parece haver segredo nas linhas: $achou. Troque o valor pelo NOME da variável e rode salvar de novo. Nada foi enviado." >&2
    exit 1
  fi
  git -C "$cerebro" add -- "diario/$base" || exit 1
  git -C "$cerebro" commit -q -m "diario: $nome $(date +%Y-%m-%d)" -- "diario/$base" || { echo "Nada para gravar." >&2; exit 0; }
  git -C "$cerebro" pull -q --rebase >/dev/null 2>&1 || git -C "$cerebro" rebase --abort >/dev/null 2>&1
  if git -C "$cerebro" push -q origin HEAD:main >/dev/null 2>&1; then
    echo "Gravado no cérebro: diario/$base"
  else
    ramo="claude/diario-${base%.md}"
    if git -C "$cerebro" push -q origin "HEAD:refs/heads/$ramo" >/dev/null 2>&1; then
      echo "Gravado no ramo $ramo; a rotina diária junta na main."
    else
      echo "Não consegui enviar. O arquivo ficou salvo em diario/$base e vai na próxima vez." >&2
    fi
  fi
  exit 0
  ;;
esac
exit 0
