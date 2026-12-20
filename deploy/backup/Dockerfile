# syntax=docker/dockerfile:1.7

FROM postgres:17.12

ENV TZ=UTC

USER root
RUN apt-get update \
  && apt-get install -y --no-install-recommends awscli ca-certificates openssl \
  && rm -rf /var/lib/apt/lists/*

COPY backup-postgres.sh /usr/local/bin/backup-postgres.sh
COPY entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod 0755 /usr/local/bin/backup-postgres.sh /usr/local/bin/entrypoint.sh

USER postgres
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
