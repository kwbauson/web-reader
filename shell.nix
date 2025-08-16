{ mk-dev ? (import (fetchTarball "https://github.com/kwbauson/cfg/archive/4c534c92492658a661f715134595d204e221598b.tar.gz") { }).mk-dev
, pkgs ? mk-dev.pkgs
}: with pkgs.scope; mk-dev {
  packages = [
    (bun.overrideAttrs rec {
      version = (fromJSON (readFile ./package.json)).devDependencies."@types/bun";
      src = builtins.fetchurl "https://github.com/oven-sh/bun/releases/download/bun-v${version}/bun-linux-x64.zip";
    })
    biome
    dbmate
    sqlite-interactive
    (writeBashBin "prepare" ''
      set -euo pipefail
      bun install
      dbmate up
      bun --bun run kysely-codegen
    '')
  ];
  shellHook = ''
    export SQLITE_DB="$HOME/web-reader.sqlite3"
    export DATABASE_URL="sqlite:$SQLITE_DB"
  '';
}
