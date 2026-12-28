# A computer with a desktop that never had ACVX; the deb brings what it needs, the AppImage has only what a desktop has
ARG BASE
FROM $BASE AS desktop
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update -q && apt-get install -yq --no-install-recommends ca-certificates curl dbus dbus-x11 xvfb x11-utils fonts-dejavu-core libgl1 libegl1 libgles2 libgbm1 libfontconfig1 libfribidi0 libharfbuzz0b libx11-xcb1 libxcb1 libgpg-error0
RUN useradd -m person
COPY tools/linux-open/open.sh /open.sh

FROM desktop AS appimage
COPY new/ /tmp/new/
RUN f=$(find /tmp/new -name '*.AppImage') && chmod +x "$f" && cd /opt && "$f" --appimage-extract >/dev/null && chmod -R a+rX squashfs-root && rm -rf /tmp/new
USER person
CMD ["sh", "/open.sh", "/opt/squashfs-root/AppRun"]

FROM desktop AS deb
COPY new/ /tmp/new/
RUN apt-get install -yq --no-install-recommends $(find /tmp/new -name '*.deb') && rm -rf /tmp/new
USER person
CMD ["sh", "/open.sh", "/usr/bin/acvx"]
