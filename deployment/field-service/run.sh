#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
docker compose version >/dev/null
[ -f .env ] || { echo '请先运行 python3 init.py --help'; exit 2; }
chmod 600 .env
unset XQ_DATABASE
target="$(sed -n 's/^XQ_DATABASE=//p' .env)"
target="${target:-xiangqiao}"
validate_db(){
    case "$1" in xiangqiao) return 0;; esac
    case "$1" in verify_[0-9]*) case "${1#verify_}" in *[!0-9]*) return 1;; esac;; *) return 1;; esac
}
validate_db "$target" || { echo "库名不符合部署规则";exit 1; }
case "${1:-start}" in
 start)
    sha256sum -c SHA256SUMS >/dev/null
    chmod 644 platform.jar Caddyfile
    chmod 755 initdb.sh run.sh
    find web -type d -exec chmod 755 {} +
    find web -type f -exec chmod 644 {} +
    [ -d private ] || { echo '缺少 private 目录';exit 2; }
    chmod 700 private
    if [ -f private/accounts.json ]; then chmod 600 private/accounts.json; fi
    docker compose config -q
    docker compose up -d
    domain="$(sed -n 's/^DOMAIN=//p' .env)"
    for i in $(seq 1 60); do
      if curl --max-time 5 -fsS "https://$domain/api/v1/health" 2>/dev/null | grep -q '"status":"up"'; then echo "工作台已就绪 https://$domain/";exit;fi
      sleep 3
    done
    echo '健康检查未通过，请检查 DNS、HTTPS 证书和 docker compose logs api'; exit 1;;
 backup)
    mkdir -p backups
    file="backups/xiangqiao-$(date -u +%Y%m%dT%H%M%SZ).dump"
    docker compose exec -T db pg_dump -U postgres -Fc -d "$target" >"$file.part"
    docker compose exec -T db pg_restore --list <"$file.part" >/dev/null
    mv "$file.part" "$file"; sha256sum "$file" >"$file.sha256"; echo "$file";;
 verify-backup)
    file="${2:?需要备份路径}"
    sha256sum -c "$file.sha256"
    dbname="verify_$(date +%s)"
    docker compose exec -T db createdb -U postgres -O xq_migrator "$dbname"
    docker compose exec -T db pg_restore --single-transaction --exit-on-error -U postgres -d "$dbname" <"$file"
    docker compose exec -T db psql -U postgres -d "$dbname" -c 'select count(*) as migrations from flyway_schema_history where success;'
    echo "独立还原库 $dbname 已保留。";;
 switch-db)
    next="${2:?需要目标库名}"
    validate_db "$next" || { echo '仅允许切回主库或指定还原库';exit 2; }
    check="$(docker compose exec -T db psql -XqtA -v ON_ERROR_STOP=1 -U postgres -d "$next" -c "SELECT count(*) FROM flyway_schema_history WHERE success AND has_table_privilege('xq_app','xq_accounts','SELECT')")"
    [ "$check" -gt 0 ] || { echo '目标库不可用';exit 1; }
    docker compose stop proxy api
    cp .env ".env.before-$(date -u +%Y%m%dT%H%M%SZ)"
    sed '/^XQ_DATABASE=/d' .env >.env.switch
    printf 'XQ_DATABASE=%s\n' "$next" >>.env.switch
    mv .env.switch .env
    echo "原数据库 $target 已保留，目标数据库 $next。请核对程序版本并运行 ./run.sh start。";;
 stop) docker compose stop;;
 *) echo '可用命令 start / backup / verify-backup / switch-db / stop';exit 2;;
esac
