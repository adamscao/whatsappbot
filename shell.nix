{ pkgs ? import <nixpkgs> { } }:

pkgs.mkShell {
  packages = [ pkgs.nodejs_24 ];

  # The simulator needs no browser; app.js uses CHROMIUM_PATH.
  PUPPETEER_SKIP_DOWNLOAD = "1";
}
