FROM alpine:3.22
RUN apk add --no-cache openssh-client && mkdir -p /keys && chown nobody /keys
COPY preview-host /etc/ssh/ssh_known_hosts
COPY preview.sh /preview.sh
USER nobody
ENTRYPOINT ["sh", "/preview.sh"]
