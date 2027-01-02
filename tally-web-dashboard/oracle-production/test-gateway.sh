#!/bin/sh
set -eu
cd "$(dirname "$0")"
image=$(sudo docker inspect tally-test-web --format '{{.Image}}')
test -f production.nginx.conf
sudo docker run --rm --pull=never --network none --memory=96m --cpus=0.5 --pids-limit 40 \
  --add-host prod-otp:127.0.0.1 --add-host prod-recovery:127.0.0.1 \
  --add-host prod-staff:127.0.0.1 --add-host prod-kong:127.0.0.1 \
  -v "$PWD/production.nginx.conf:/etc/nginx/nginx.conf:ro" --entrypoint sh "$image" -ec '
nginx -t
nginx
check(){
  expected=$1; host=$2; path=$3; shift 3
  status=$(wget -T 3 -S -O /dev/null --header="Host: $host" "$@" "http://127.0.0.1:8080$path" 2>&1 | awk "/HTTP\\//{print \$2;exit}")
  echo "$path expected=$expected got=$status"
  test "$status" = "$expected"
}
site=tallyonmob.com
check 204 "$site" /_gateway-health
check 421 test.tallyonmob.com /_gateway-health
check 403 "$site" /api/whatsapp-otp --header="Origin: https://test.tallyonmob.com"
for route in whatsapp-otp recovery staff-whatsapp; do
  check 405 "$site" /api/$route
  check 502 "$site" /api/$route --post-data="{}"
done
check 410 "$site" /functions/v1/rbac-send-invite
check 404 "$site" /auth/v1/admin/users
check 404 "$site" /api/unknown
check 503 "$site" /api/connector-download
check 200 "$site" /api/connector-download?format=json
check 405 "$site" /api/connector-download --post-data="{}"
check 410 "$site" /api/whatsapp
check 502 "$site" /rest/v1/
cat > /tmp/fake.conf <<EOF
pid /tmp/mock.pid;
events {}
http {
 access_log off;
 server {listen 8787; location = /api/whatsapp-otp {return 201;} }
 server {listen 8788; location = /api/recovery {return 202;} }
 server {listen 8789; location = /api/staff-whatsapp {return 203;} }
 server {listen 8000; location / {return 204;} }
}
EOF
nginx -c /tmp/fake.conf
check 201 "$site" /api/whatsapp-otp --post-data="{}"
check 202 "$site" /api/recovery --post-data="{}"
check 203 "$site" /api/staff-whatsapp --post-data="{}"
for prefix in rest auth functions storage; do check 204 "$site" /$prefix/v1/; done
nginx -c /tmp/fake.conf -s quit
nginx -s quit
'
