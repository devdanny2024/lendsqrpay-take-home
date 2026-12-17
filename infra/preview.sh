set -eu
if [ ! -f /keys/preview ]; then
  ssh-keygen -q -t ed25519 -N '' -C assessment-preview -f /keys/preview
fi
exec ssh -tt -i /keys/preview -o IdentitiesOnly=yes -o BatchMode=yes \
  -o StrictHostKeyChecking=yes -o ExitOnForwardFailure=yes \
  -o ServerAliveInterval=30 -o ServerAliveCountMax=3 \
  -R 80:web:3000 preview@proxy.tunnl.gg
