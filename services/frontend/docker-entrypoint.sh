#!/bin/sh
set -eu

: "${MSB_API_UPSTREAM:=https://api.example.com}"

envsubst '${MSB_API_UPSTREAM}' \
  < /opt/msb/default.conf.template \
  > /etc/nginx/conf.d/default.conf
