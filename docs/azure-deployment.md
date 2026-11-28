# Azure deployment

The existing `skilltrade-demo` Container App in `skilltrade-demo-rg` runs one image.
`docker/Dockerfile.azure` builds the React app and API together. Nginx serves the UI
on port 80 and proxies `/api` to Node on port 3001. Supervisor starts/restarts both
processes. The web startup script creates `/run/nginx` at runtime, since the directory
may not survive the hosted runtime mount. Test the image with an empty `/run` mount.
The normal local Dockerfiles and Compose services are unchanged.

The image uses the Container App's existing PostgreSQL environment and password secret.
`PGSSLMODE=verify-full` verifies the database certificate and hostname. The bundled
public Node root certificates also satisfy the existing `/app/azure-ca.pem` setting.
No database credentials or backups belong in the image or build context.

Apply reviewed database migrations after a verified backup before updating the image.
Do not run the full schema or seed against the shared database. Build an immutable
commit-tagged image in the existing `skilltradepg920261114` registry, then update only
the existing app image. For the initial move from the tutorial image, replace its old
`node /app/start.js` command override with `supervisord` and the argument
`--configuration=/etc/supervisord.conf`. Express apps do not support custom revision
suffixes or revision restart operations. Preserve secret references, managed identity
and ingress.

Verify HTTPS `/api/health`, `/api/listings`, the login page and protected API responses.
`/api/health` checks the database connection and returns 503 when it is unavailable.
Creating a GitHub commit or a green placeholder GitLab pipeline does not deploy Azure.

App: https://skilltrade-demo.victoriousforest-9c783ce5.westus.azurecontainerapps.io
