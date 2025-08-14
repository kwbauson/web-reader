{ mk-dev ? (import (fetchTarball "https://github.com/kwbauson/cfg/archive/4c534c92492658a661f715134595d204e221598b.tar.gz") { }).mk-dev
, pkgs ? mk-dev.pkgs
}: with pkgs; mk-dev {
  packages = [
    bun
    biome
    dbmate
    sqlite-interactive
    (writers.writeBashBin "prepare" ''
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
