#!/bin/sh
set -eu
# Azure may mount /run empty, so this directory must be created at startup.
mkdir -p /run/nginx
exec nginx -g 'daemon off;'
