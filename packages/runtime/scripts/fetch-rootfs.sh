#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RUNTIME_DIR="$(dirname "$SCRIPT_DIR")"
ROOTFS_DIR="$RUNTIME_DIR/rootfs"

ALPINE_VERSION="3.20.0"
ALPINE_BRANCH="v3.20"
ARCH="x86_64"
TARBALL_NAME="alpine-minirootfs-${ALPINE_VERSION}-${ARCH}.tar.gz"
DOWNLOAD_URL="https://dl-cdn.alpinelinux.org/alpine/${ALPINE_BRANCH}/releases/${ARCH}/${TARBALL_NAME}"

echo "========================================================"
echo " 🔱 Trishanku — Alpine Rootfs Setup"
echo "========================================================"

if [ -f "$ROOTFS_DIR/bin/sh" ]; then
    echo "✓ Alpine rootfs is already extracted in: $ROOTFS_DIR"
    exit 0
fi

echo "Creating rootfs directory: $ROOTFS_DIR"
mkdir -p "$ROOTFS_DIR"

TMP_TARBALL=$(mktemp /tmp/alpine-minirootfs.XXXXXX.tar.gz)
trap 'rm -f "$TMP_TARBALL"' EXIT

echo "Downloading official Alpine mini-rootfs (${ALPINE_VERSION}-${ARCH})..."
curl -fsSL --progress-bar "$DOWNLOAD_URL" -o "$TMP_TARBALL"

echo "Extracting rootfs into $ROOTFS_DIR..."
tar -xzf "$TMP_TARBALL" -C "$ROOTFS_DIR"

# Ensure essential mount point placeholders exist inside rootfs
mkdir -p "$ROOTFS_DIR/proc" "$ROOTFS_DIR/sys" "$ROOTFS_DIR/dev" "$ROOTFS_DIR/tmp"

echo "✓ Alpine rootfs successfully installed at: $ROOTFS_DIR"
echo "  Filesystem footprint: $(du -sh "$ROOTFS_DIR" | cut -f1)"
echo "========================================================"
